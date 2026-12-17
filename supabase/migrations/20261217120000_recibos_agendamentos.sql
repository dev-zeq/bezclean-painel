-- Recibos de serviço. Reversão: supabase/recibos_agendamentos_rollback.sql.
begin;

alter table public.agendamentos
  add column forma_pagamento text
  check (forma_pagamento in ('pix', 'cartao', 'dinheiro'));

create table public.recibos_agendamentos (
  agendamento_id uuid primary key references public.agendamentos(id) on delete cascade,
  recibo_ano integer not null,
  recibo_numero bigint not null check (recibo_numero > 0),
  unique (recibo_ano, recibo_numero)
);

create table public.recibos_sequencias (
  ano integer primary key,
  ultimo_numero bigint not null check (ultimo_numero > 0)
);

alter table public.recibos_agendamentos enable row level security;
alter table public.recibos_sequencias enable row level security;

revoke all on public.recibos_agendamentos, public.recibos_sequencias from public, anon, authenticated;
grant select, insert (agendamento_id) on public.recibos_agendamentos to authenticated;

create policy recibos_consultar on public.recibos_agendamentos for select to authenticated
  using (exists (
    select 1 from public.agendamentos a
    where a.id = agendamento_id and a.excluido_em is null
  ));

create policy recibos_emitir on public.recibos_agendamentos for insert to authenticated
  with check (exists (
    select 1 from public.agendamentos a
    where a.id = agendamento_id and a.excluido_em is null
      and a.status_pagamento = 'pago' and a.forma_pagamento is not null
  ));

-- Apenas este gatilho acessa o contador global. O UPSERT serializa emissões no mesmo ano.
create function public.recibos_numerar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.recibo_ano := extract(year from statement_timestamp() at time zone 'America/Sao_Paulo');
  insert into public.recibos_sequencias as s (ano, ultimo_numero)
    values (new.recibo_ano, 1)
    on conflict (ano) do update set ultimo_numero = s.ultimo_numero + 1
    returning ultimo_numero into new.recibo_numero;
  return new;
end;
$$;

revoke all on function public.recibos_numerar() from public, anon, authenticated;

create trigger recibos_numerar
before insert on public.recibos_agendamentos
for each row execute function public.recibos_numerar();

-- O bloqueio do atendimento torna a primeira emissão idempotente, inclusive entre abas.
create function public.emitir_recibo(p_agendamento_id uuid, p_forma_pagamento text default null)
returns table (recibo_ano integer, recibo_numero bigint, forma_pagamento text, pago_em timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  atendimento public.agendamentos%rowtype;
  recibo public.recibos_agendamentos%rowtype;
begin
  select a.* into atendimento
    from public.agendamentos a
    where a.id = p_agendamento_id and a.excluido_em is null and a.status_pagamento = 'pago'
    for no key update;
  if not found then
    raise exception 'O atendimento precisa estar pago para emitir o recibo.';
  end if;

  if atendimento.forma_pagamento is null then
    if p_forma_pagamento is null or p_forma_pagamento not in ('pix', 'cartao', 'dinheiro') then
      raise exception 'Selecione a forma de pagamento.';
    end if;
    update public.agendamentos a set forma_pagamento = p_forma_pagamento
      where a.id = atendimento.id returning a.* into atendimento;
  end if;

  select r.* into recibo from public.recibos_agendamentos r where r.agendamento_id = atendimento.id;
  if not found then
    insert into public.recibos_agendamentos (agendamento_id)
      values (atendimento.id) returning * into recibo;
  end if;

  return query select recibo.recibo_ano, recibo.recibo_numero, atendimento.forma_pagamento, atendimento.pago_em;
end;
$$;

revoke all on function public.emitir_recibo(uuid, text) from public, anon, authenticated;
grant execute on function public.emitir_recibo(uuid, text) to authenticated;

commit;

-- Distribuição financeira automática das metas (35% despesas / 65% meta, configurável).
-- Parte do que foi RECEBIDO: um pagamento só conta quando o painel o marca como pago, uma única vez.
--
-- Mudança na tabela existente agendamentos (única): uma coluna nova, pago_em, e um gatilho que a preenche
-- no momento em que status_pagamento passa a 'pago' (e limpa se deixar de ser). Nenhuma coluna, regra ou
-- gatilho atual é alterado. Registros pagos ANTES desta migração ficam com pago_em vazio e nunca entram na
-- distribuição (o histórico antigo não tem a data em que o dinheiro entrou). Reversão: metas_distribuicao_rollback.sql.
begin;

alter table public.agendamentos add column pago_em timestamptz;

create function public.agendamentos_registrar_pago_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status_pagamento = 'pago' then
    if tg_op = 'INSERT' then
      new.pago_em := coalesce(new.pago_em, now());
    elsif old.status_pagamento is distinct from 'pago' then
      new.pago_em := now();
    end if;
  else
    new.pago_em := null;
  end if;
  return new;
end;
$$;
revoke all on function public.agendamentos_registrar_pago_em() from public, anon, authenticated;

-- Nome depois de agendamentos_estofados_concluido_pago (ordem alfabética): vê o status_pagamento já ajustado.
create trigger agendamentos_registrar_pago_em
before insert or update of status, status_pagamento on public.agendamentos
for each row execute function public.agendamentos_registrar_pago_em();

/* ---------- Configuração por meta ---------- */

create table public.metas_financeiras_distribuicao (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id uuid not null,
  ativa boolean not null default true,
  pct_despesas numeric(5,2) not null default 35 check (pct_despesas between 0 and 100),
  pct_meta numeric(5,2) not null default 65 check (pct_meta between 0 and 100),
  -- Primeiro dia em que recebimentos entram na distribuição.
  inicio date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint metas_dist_soma check (pct_despesas + pct_meta = 100),
  constraint metas_dist_meta_dono foreign key (meta_id, owner_id)
    references public.metas_financeiras (id, owner_id) on delete cascade,
  constraint metas_dist_unica unique (meta_id)
);

/* ---------- Fechamentos, recebimentos contabilizados e reserva de despesas ---------- */

create table public.metas_financeiras_fechamentos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id uuid not null,
  data date not null,
  total_recebido numeric(12,2) not null check (total_recebido > 0),
  pct_despesas numeric(5,2) not null,
  pct_meta numeric(5,2) not null,
  valor_despesas numeric(12,2) not null check (valor_despesas >= 0),
  valor_meta numeric(12,2) not null check (valor_meta >= 0),
  qtd_recebimentos integer not null check (qtd_recebimentos > 0),
  created_at timestamptz not null default now(),
  constraint metas_fech_soma check (valor_despesas + valor_meta = total_recebido),
  constraint metas_fech_meta_dono foreign key (meta_id, owner_id)
    references public.metas_financeiras (id, owner_id) on delete cascade,
  constraint metas_fech_id_dono unique (id, owner_id)
);
create index metas_fech_meta_data_idx on public.metas_financeiras_fechamentos (meta_id, data);

-- Cada pagamento só pode ser contabilizado uma vez (unique em agendamento_id). Sem chave estrangeira para
-- agendamentos de propósito: apagar um atendimento nunca deve ser bloqueado por este módulo.
create table public.metas_financeiras_recebimentos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fechamento_id uuid not null,
  agendamento_id uuid not null,
  valor numeric(12,2) not null check (valor > 0),
  recebido_em timestamptz not null,
  dia date not null,
  descricao text,
  nome text,
  created_at timestamptz not null default now(),
  constraint metas_receb_fech foreign key (fechamento_id, owner_id)
    references public.metas_financeiras_fechamentos (id, owner_id) on delete cascade,
  constraint metas_receb_unico unique (owner_id, agendamento_id)
);
create index metas_receb_fech_idx on public.metas_financeiras_recebimentos (fechamento_id);

-- Reserva de despesas: crédito automático a cada fechamento; ajustes manuais (crédito ou débito) à vontade.
create table public.metas_financeiras_reserva (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id uuid not null,
  tipo text not null check (tipo in ('credito','debito')),
  origem text not null default 'manual' check (origem in ('fechamento','manual')),
  valor numeric(12,2) not null check (valor > 0 and valor < 100000000),
  data date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  observacao text check (length(observacao) <= 300),
  fechamento_id uuid,
  chave_idempotencia uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint metas_reserva_meta_dono foreign key (meta_id, owner_id)
    references public.metas_financeiras (id, owner_id) on delete cascade,
  constraint metas_reserva_fech foreign key (fechamento_id, owner_id)
    references public.metas_financeiras_fechamentos (id, owner_id) on delete cascade,
  constraint metas_reserva_chave unique (owner_id, chave_idempotencia)
);
create index metas_reserva_meta_idx on public.metas_financeiras_reserva (meta_id, data);

-- Depósito feito a partir de um fechamento (a transferência para a reserva da meta).
alter table public.metas_financeiras_movimentacoes add column fechamento_id uuid;
alter table public.metas_financeiras_movimentacoes add constraint metas_mov_fech
  foreign key (fechamento_id, owner_id) references public.metas_financeiras_fechamentos (id, owner_id);

/* ---------- Proteções: o que veio do fechamento só muda pelo desfazer ---------- */

create function public.metas_distribuicao_proteger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Exclusão em cascata (apagar a meta ou a conta) passa; o "Desfazer fechamento" avisa por metas.desfazendo.
  if pg_trigger_depth() > 1 or coalesce(current_setting('metas.desfazendo', true), '') = '1' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_table_name = 'metas_financeiras_reserva' then
    if old.origem = 'manual' then
      return case when tg_op = 'DELETE' then old else new end;
    end if;
  end if;
  raise exception 'Este registro vem de um fechamento. Use "Desfazer fechamento" para corrigir.' using errcode = '42501';
end;
$$;
revoke all on function public.metas_distribuicao_proteger() from public, anon, authenticated;

create trigger metas_receb_proteger before update or delete on public.metas_financeiras_recebimentos
  for each row execute function public.metas_distribuicao_proteger();
create trigger metas_fech_proteger before update or delete on public.metas_financeiras_fechamentos
  for each row execute function public.metas_distribuicao_proteger();
create trigger metas_reserva_proteger before update or delete on public.metas_financeiras_reserva
  for each row execute function public.metas_distribuicao_proteger();

create function public.metas_reserva_tocar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Não é possível trocar o dono do registro.' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.metas_reserva_tocar() from public, anon, authenticated;
create trigger metas_reserva_tocar before update on public.metas_financeiras_reserva
  for each row execute function public.metas_reserva_tocar();
create trigger metas_dist_tocar before update on public.metas_financeiras_distribuicao
  for each row execute function public.metas_financeiras_tocar();

/* ---------- Funções (SECURITY INVOKER: valem o RLS de quem chama) ---------- */

-- Recebimentos confirmados e ainda NÃO contabilizados. Só conta pagamento 'pago', com data de recebimento,
-- de atendimento não cancelado nem excluído, a partir do início da distribuição.
create function public.metas_recebimentos_abertos(p_meta_id uuid)
returns table (agendamento_id uuid, valor numeric, recebido_em timestamptz, dia date, descricao text, nome text, tipo text)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.id, a.valor, a.pago_em, (a.pago_em at time zone 'America/Sao_Paulo')::date,
         a.descricao_servico, coalesce(c.nome, ap.nome), a.tipo
    from public.agendamentos a
    join public.metas_financeiras_distribuicao d on d.meta_id = p_meta_id and d.ativa
    left join public.clientes c on c.id = a.cliente_id
    left join public.apartamentos ap on ap.id = a.apartamento_id
   where a.status_pagamento = 'pago'
     and a.status <> 'cancelado'
     and a.excluido_em is null
     and a.valor > 0
     and a.pago_em is not null
     and (a.pago_em at time zone 'America/Sao_Paulo')::date >= d.inicio
     and not exists (select 1 from public.metas_financeiras_recebimentos r
                      where r.agendamento_id = a.id and r.owner_id = a.owner_id)
   order by a.pago_em;
$$;

-- Fecha o dia: junta os recebimentos novos da data, divide pelos percentuais da configuração, credita a
-- reserva de despesas e, se pedido, já registra a transferência para a reserva da meta.
create function public.metas_fechar_dia(p_meta_id uuid, p_data date, p_transferir boolean default false, p_chave uuid default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cfg record;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  total numeric(12,2);
  qtd integer;
  desp numeric(12,2);
  cam numeric(12,2);
  fid uuid;
  transferido numeric(12,2) := 0;
begin
  select * into cfg from public.metas_financeiras_distribuicao where meta_id = p_meta_id and ativa;
  if not found then
    raise exception 'A distribuição automática não está ativa nesta meta.' using errcode = 'P0001';
  end if;
  if p_data is null or p_data > hoje then
    raise exception 'Não dá para fechar um dia futuro.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtextextended(cfg.owner_id::text || p_meta_id::text || p_data::text, 0));

  select coalesce(sum(a.valor), 0), count(*) into total, qtd
    from public.metas_recebimentos_abertos(p_meta_id) a where a.dia = p_data;
  if qtd = 0 then
    raise exception 'Nenhum recebimento novo para fechar neste dia.' using errcode = 'P0002';
  end if;

  desp := round(total * cfg.pct_despesas / 100, 2);
  cam := total - desp;

  insert into public.metas_financeiras_fechamentos (meta_id, data, total_recebido, pct_despesas, pct_meta, valor_despesas, valor_meta, qtd_recebimentos)
  values (p_meta_id, p_data, total, cfg.pct_despesas, cfg.pct_meta, desp, cam, qtd)
  returning id into fid;

  insert into public.metas_financeiras_recebimentos (fechamento_id, agendamento_id, valor, recebido_em, dia, descricao, nome)
  select fid, a.agendamento_id, a.valor, a.recebido_em, a.dia, a.descricao, a.nome
    from public.metas_recebimentos_abertos(p_meta_id) a where a.dia = p_data;

  if desp > 0 then
    insert into public.metas_financeiras_reserva (meta_id, tipo, origem, valor, data, observacao, fechamento_id)
    values (p_meta_id, 'credito', 'fechamento', desp, p_data, 'Fechamento de ' || to_char(p_data, 'DD/MM'), fid);
  end if;

  if p_transferir and cam > 0 then
    insert into public.metas_financeiras_movimentacoes (meta_id, tipo, valor, data, observacao, chave_idempotencia, fechamento_id)
    values (p_meta_id, 'deposito', cam, hoje, 'Fechamento de ' || to_char(p_data, 'DD/MM'), p_chave, fid);
    transferido := cam;
  end if;

  return jsonb_build_object('fechamento_id', fid, 'total', total, 'despesas', desp, 'meta', cam, 'transferido', transferido, 'recebimentos', qtd);
end;
$$;

-- Confirma (total ou em partes) a transferência do que foi destinado à meta num fechamento.
create function public.metas_confirmar_transferencia(p_fechamento_id uuid, p_valor numeric default null, p_chave uuid default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  f record;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ja numeric(12,2);
  pendente numeric(12,2);
  v numeric(12,2);
begin
  select * into f from public.metas_financeiras_fechamentos where id = p_fechamento_id for update;
  if not found then
    raise exception 'Fechamento não encontrado.' using errcode = 'P0002';
  end if;
  select coalesce(sum(case when tipo = 'deposito' then valor else -valor end), 0) into ja
    from public.metas_financeiras_movimentacoes where fechamento_id = f.id;
  pendente := f.valor_meta - ja;
  if pendente <= 0 then
    raise exception 'A transferência deste fechamento já foi confirmada.' using errcode = '22023';
  end if;
  v := coalesce(round(p_valor, 2), pendente);
  if v <= 0 or v > pendente then
    raise exception 'Informe um valor entre R$ 0,01 e o pendente deste fechamento.' using errcode = '22023';
  end if;
  insert into public.metas_financeiras_movimentacoes (meta_id, tipo, valor, data, observacao, chave_idempotencia, fechamento_id)
  values (f.meta_id, 'deposito', v, hoje, 'Fechamento de ' || to_char(f.data, 'DD/MM'), p_chave, f.id);
  return jsonb_build_object('fechamento_id', f.id, 'transferido', v, 'pendente', pendente - v);
end;
$$;

-- Desfaz um fechamento: devolve os recebimentos à fila e remove o crédito de despesas. Só se não houver
-- transferência vinculada (exclua o depósito antes), para nunca apagar dinheiro que de fato foi guardado.
create function public.metas_desfazer_fechamento(p_fechamento_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.metas_financeiras_fechamentos where id = p_fechamento_id) then
    raise exception 'Fechamento não encontrado.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.metas_financeiras_movimentacoes where fechamento_id = p_fechamento_id) then
    raise exception 'Este fechamento tem transferência registrada. Exclua o depósito dele no histórico e tente de novo.' using errcode = '22023';
  end if;
  perform set_config('metas.desfazendo', '1', true);
  delete from public.metas_financeiras_reserva where fechamento_id = p_fechamento_id;
  delete from public.metas_financeiras_recebimentos where fechamento_id = p_fechamento_id;
  delete from public.metas_financeiras_fechamentos where id = p_fechamento_id;
  perform set_config('metas.desfazendo', '', true);
end;
$$;

/* ---------- Segurança ---------- */

alter table public.metas_financeiras_distribuicao enable row level security;
alter table public.metas_financeiras_fechamentos enable row level security;
alter table public.metas_financeiras_recebimentos enable row level security;
alter table public.metas_financeiras_reserva enable row level security;

create policy metas_dist_por_conta on public.metas_financeiras_distribuicao for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy metas_fech_por_conta on public.metas_financeiras_fechamentos for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy metas_receb_por_conta on public.metas_financeiras_recebimentos for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy metas_reserva_por_conta on public.metas_financeiras_reserva for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

revoke all on public.metas_financeiras_distribuicao, public.metas_financeiras_fechamentos,
  public.metas_financeiras_recebimentos, public.metas_financeiras_reserva from anon, public;
grant select, insert, update, delete on public.metas_financeiras_distribuicao, public.metas_financeiras_fechamentos,
  public.metas_financeiras_recebimentos, public.metas_financeiras_reserva to authenticated;

revoke all on function public.metas_recebimentos_abertos(uuid), public.metas_fechar_dia(uuid, date, boolean, uuid),
  public.metas_confirmar_transferencia(uuid, numeric, uuid), public.metas_desfazer_fechamento(uuid) from public, anon;
grant execute on function public.metas_recebimentos_abertos(uuid), public.metas_fechar_dia(uuid, date, boolean, uuid),
  public.metas_confirmar_transferencia(uuid, numeric, uuid), public.metas_desfazer_fechamento(uuid) to authenticated;

-- Projeto Câmera 2027 já nasce com a regra padrão (35% despesas / 65% meta), contando a partir do início da meta.
insert into public.metas_financeiras_distribuicao (owner_id, meta_id, inicio)
select m.owner_id, m.id, m.data_inicio
  from public.metas_financeiras m
 where lower(btrim(m.nome)) = 'projeto câmera 2027'
on conflict (meta_id) do nothing;

commit;

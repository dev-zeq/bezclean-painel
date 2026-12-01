-- Metas Financeiras: dinheiro efetivamente separado pela equipe para objetivos como o Projeto Câmera 2027.
-- Não tem ligação com faturamento, orçamentos ou agenda: só vale o que for registrado aqui como depósito ou retirada.
-- Migração aditiva: cria 4 tabelas novas e uma função; não altera nenhuma tabela existente.
-- Reversão: supabase/metas_financeiras_rollback.sql.
begin;

create table public.metas_financeiras (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  descricao text check (length(descricao) <= 500),
  valor_total numeric(12,2) not null check (valor_total > 0),
  meta_diaria numeric(12,2) not null check (meta_diaria > 0),
  saldo_inicial numeric(12,2) not null default 0 check (saldo_inicial >= 0),
  data_inicio date not null,
  data_fim date not null,
  -- 0 = domingo … 6 = sábado. Padrão: todos os dias (inclui fins de semana e feriados).
  dias_semana smallint[] not null default '{0,1,2,3,4,5,6}'
    check (cardinality(dias_semana) between 1 and 7 and dias_semana <@ '{0,1,2,3,4,5,6}'::smallint[]),
  status text not null default 'ativa' check (status in ('ativa','pausada','concluida','arquivada')),
  concluida_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint metas_financeiras_prazo check (data_fim >= data_inicio),
  -- Permite que as tabelas filhas exijam o mesmo dono da meta.
  constraint metas_financeiras_id_dono unique (id, owner_id)
);
-- Evita duas metas ativas com o mesmo nome (a arquivada libera o nome).
create unique index metas_financeiras_nome_unico on public.metas_financeiras (owner_id, lower(btrim(nome)))
  where status <> 'arquivada';

create table public.metas_financeiras_movimentacoes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id uuid not null,
  tipo text not null check (tipo in ('deposito','retirada')),
  valor numeric(12,2) not null check (valor > 0 and valor < 100000000),
  -- Dia (America/Sao_Paulo) a que o dinheiro pertence. O horário do registro fica em created_at.
  data date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  observacao text check (length(observacao) <= 300),
  -- Gerada pelo painel a cada confirmação: um toque repetido ou reenvio não duplica o depósito.
  chave_idempotencia uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint metas_mov_meta_dono foreign key (meta_id, owner_id)
    references public.metas_financeiras (id, owner_id) on delete cascade,
  constraint metas_mov_chave_unica unique (owner_id, chave_idempotencia)
);
create index metas_mov_meta_data_idx on public.metas_financeiras_movimentacoes (meta_id, data);

create table public.metas_financeiras_itens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id uuid not null,
  nome text not null check (length(btrim(nome)) between 1 and 160),
  preco_estimado numeric(12,2) not null default 0 check (preco_estimado >= 0),
  preco_efetivo numeric(12,2) check (preco_efetivo >= 0),
  link text check (link is null or (length(link) <= 500 and link ~* '^https?://')),
  status text not null default 'pendente' check (status in ('pendente','comprado','cancelado')),
  ordem integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint metas_itens_meta_dono foreign key (meta_id, owner_id)
    references public.metas_financeiras (id, owner_id) on delete cascade
);
create index metas_itens_meta_idx on public.metas_financeiras_itens (meta_id, ordem);

create table public.metas_financeiras_lembretes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meta_id uuid not null,
  tipo text not null check (tipo in ('manha','noite','resumo_semanal')),
  hora time not null,
  dia_semana smallint check (dia_semana between 0 and 6),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint metas_lembretes_meta_dono foreign key (meta_id, owner_id)
    references public.metas_financeiras (id, owner_id) on delete cascade,
  constraint metas_lembretes_unico unique (meta_id, tipo)
);

-- Atualiza updated_at e impede trocar o dono de um registro.
create function public.metas_financeiras_tocar()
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

-- Marca concluida_em quando a meta passa para concluída (e limpa se voltar).
create function public.metas_financeiras_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'concluida' and old.status is distinct from 'concluida' then
    new.concluida_em := now();
  elsif new.status <> 'concluida' then
    new.concluida_em := null;
  end if;
  return new;
end;
$$;

-- Movimentações: sem data futura e sem lançar em meta arquivada.
create function public.metas_financeiras_validar_movimentacao()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  situacao text;
begin
  if new.data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Não dá para registrar em data futura.' using errcode = '22023';
  end if;
  select m.status into situacao from public.metas_financeiras m where m.id = new.meta_id;
  if situacao = 'arquivada' then
    raise exception 'Esta meta está arquivada. Restaure-a para registrar movimentações.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger metas_financeiras_tocar before update on public.metas_financeiras
  for each row execute function public.metas_financeiras_tocar();
create trigger metas_financeiras_status before update of status on public.metas_financeiras
  for each row execute function public.metas_financeiras_status();
create trigger metas_mov_tocar before update on public.metas_financeiras_movimentacoes
  for each row execute function public.metas_financeiras_tocar();
create trigger metas_mov_validar before insert or update of data, meta_id on public.metas_financeiras_movimentacoes
  for each row execute function public.metas_financeiras_validar_movimentacao();
create trigger metas_itens_tocar before update on public.metas_financeiras_itens
  for each row execute function public.metas_financeiras_tocar();
create trigger metas_lembretes_tocar before update on public.metas_financeiras_lembretes
  for each row execute function public.metas_financeiras_tocar();

-- Cria a meta, os lembretes padrão e os itens numa transação só (SECURITY INVOKER: vale o RLS de quem chama).
create function public.metas_financeiras_criar(p_dados jsonb, p_itens jsonb default '[]'::jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  nova uuid;
  item jsonb;
  posicao integer := 0;
begin
  insert into public.metas_financeiras (nome, descricao, valor_total, meta_diaria, saldo_inicial, data_inicio, data_fim, dias_semana)
  values (
    p_dados->>'nome',
    nullif(p_dados->>'descricao', ''),
    (p_dados->>'valor_total')::numeric,
    (p_dados->>'meta_diaria')::numeric,
    coalesce((p_dados->>'saldo_inicial')::numeric, 0),
    (p_dados->>'data_inicio')::date,
    (p_dados->>'data_fim')::date,
    coalesce((select array_agg(v::smallint order by v) from jsonb_array_elements_text(p_dados->'dias_semana') v), '{0,1,2,3,4,5,6}')
  ) returning id into nova;

  insert into public.metas_financeiras_lembretes (meta_id, tipo, hora, dia_semana) values
    (nova, 'manha', '07:00', null),
    (nova, 'noite', '19:00', null),
    (nova, 'resumo_semanal', '19:30', 0);

  for item in select * from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) loop
    insert into public.metas_financeiras_itens (meta_id, nome, preco_estimado, link, ordem)
    values (nova, item->>'nome', coalesce((item->>'preco_estimado')::numeric, 0), nullif(item->>'link', ''), posicao);
    posicao := posicao + 1;
  end loop;
  return nova;
end;
$$;

-- Segurança: cada conta enxerga e altera somente o que é seu. Visitante (anon) não acessa nada.
alter table public.metas_financeiras enable row level security;
alter table public.metas_financeiras_movimentacoes enable row level security;
alter table public.metas_financeiras_itens enable row level security;
alter table public.metas_financeiras_lembretes enable row level security;

create policy metas_financeiras_por_conta on public.metas_financeiras for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy metas_movimentacoes_por_conta on public.metas_financeiras_movimentacoes for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy metas_itens_por_conta on public.metas_financeiras_itens for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy metas_lembretes_por_conta on public.metas_financeiras_lembretes for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

revoke all on public.metas_financeiras, public.metas_financeiras_movimentacoes,
  public.metas_financeiras_itens, public.metas_financeiras_lembretes from anon, public;
grant select, insert, update, delete on public.metas_financeiras, public.metas_financeiras_movimentacoes,
  public.metas_financeiras_itens, public.metas_financeiras_lembretes to authenticated;

revoke all on function public.metas_financeiras_tocar(), public.metas_financeiras_status(),
  public.metas_financeiras_validar_movimentacao() from public, anon, authenticated;
revoke all on function public.metas_financeiras_criar(jsonb, jsonb) from public, anon;
grant execute on function public.metas_financeiras_criar(jsonb, jsonb) to authenticated;

commit;

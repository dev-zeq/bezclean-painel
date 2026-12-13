-- Metas Financeiras: "Dinheiro extra".
-- Depósito avulso que vem de fora do trabalho (ex.: prêmio de uma corrida). Soma no total guardado da meta,
-- mas NÃO conta como caixinha do dia: não abate o pendente de transferência do fechamento.
-- Só depósito solto pode ser extra (nunca retirada, pulo ou depósito ligado a um fechamento).

alter table public.metas_financeiras_movimentacoes
  add column if not exists extra boolean not null default false;

alter table public.metas_financeiras_movimentacoes
  drop constraint if exists metas_mov_extra;
alter table public.metas_financeiras_movimentacoes
  add constraint metas_mov_extra check (not extra or (tipo = 'deposito' and fechamento_id is null));

comment on column public.metas_financeiras_movimentacoes.extra is
  'Dinheiro extra: soma no total da meta, mas não conta como caixinha do dia (não abate o pendente do fechamento).';

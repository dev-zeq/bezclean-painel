-- Reverte 20261213120000_metas_dinheiro_extra.sql.
-- Os depósitos marcados como extra continuam existindo e somando; só perdem a marca
-- (voltam a abater o pendente do dia em que foram feitos).
alter table public.metas_financeiras_movimentacoes drop constraint if exists metas_mov_extra;
alter table public.metas_financeiras_movimentacoes drop column if exists extra;

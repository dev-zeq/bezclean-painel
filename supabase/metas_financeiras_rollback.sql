-- Reverte supabase/migrations/20261201120000_metas_financeiras.sql.
-- ATENÇÃO: apaga todas as metas, movimentações, itens e lembretes. Exporte antes se houver dados reais.
begin;
drop function if exists public.metas_financeiras_criar(jsonb, jsonb);
drop table if exists public.metas_financeiras_lembretes;
drop table if exists public.metas_financeiras_itens;
drop table if exists public.metas_financeiras_movimentacoes;
drop table if exists public.metas_financeiras;
drop function if exists public.metas_financeiras_validar_movimentacao();
drop function if exists public.metas_financeiras_status();
drop function if exists public.metas_financeiras_tocar();
commit;

-- Reverte supabase/migrations/20261201200000_metas_distribuicao.sql.
-- ATENÇÃO: apaga fechamentos, recebimentos contabilizados e a reserva de despesas. Os depósitos já feitos
-- na meta permanecem (apenas perdem o vínculo com o fechamento). Exporte antes se houver dados reais.
begin;
drop function if exists public.metas_desfazer_fechamento(uuid);
drop function if exists public.metas_confirmar_transferencia(uuid, numeric, uuid);
drop function if exists public.metas_fechar_dia(uuid, date, boolean, uuid);
drop function if exists public.metas_recebimentos_abertos(uuid);
alter table public.metas_financeiras_movimentacoes drop constraint if exists metas_mov_fech;
alter table public.metas_financeiras_movimentacoes drop column if exists fechamento_id;
drop table if exists public.metas_financeiras_reserva;
drop table if exists public.metas_financeiras_recebimentos;
drop table if exists public.metas_financeiras_fechamentos;
drop table if exists public.metas_financeiras_distribuicao;
drop function if exists public.metas_reserva_tocar();
drop function if exists public.metas_distribuicao_proteger();
drop trigger if exists agendamentos_registrar_pago_em on public.agendamentos;
drop function if exists public.agendamentos_registrar_pago_em();
alter table public.agendamentos drop column if exists pago_em;
commit;

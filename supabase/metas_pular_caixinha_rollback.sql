-- Reverte 20261209120000_metas_pular_caixinha.sql.
-- ATENÇÃO: apaga os registros de dias pulados (tipo 'pulo', valor 0). Depósitos e retiradas não são tocados.
begin;
drop function public.metas_pular_caixinha(uuid, date, text, uuid);
drop function public.metas_caixinha_referencia(date);
delete from public.metas_financeiras_movimentacoes where tipo = 'pulo';
drop index public.metas_mov_pulo_unico;
alter table public.metas_financeiras_movimentacoes
  drop constraint metas_mov_pulo_sem_fechamento,
  drop constraint metas_mov_pulo_motivo,
  drop constraint metas_mov_valor,
  drop constraint metas_mov_tipo;
alter table public.metas_financeiras_movimentacoes
  add constraint metas_financeiras_movimentacoes_tipo_check check (tipo in ('deposito','retirada')),
  add constraint metas_financeiras_movimentacoes_valor_check check (valor > 0 and valor < 100000000);
commit;

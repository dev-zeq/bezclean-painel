-- "Pular caixinha": no fechamento diário, registrar que num dia específico NÃO houve depósito na meta, com motivo.
-- O dia pulado vira uma linha em metas_financeiras_movimentacoes com tipo 'pulo', valor 0 e o motivo em observacao:
-- não soma nada ao guardado, aparece no histórico e no calendário, e zera o "pendente de transferência" daquele dia.
-- Também cria metas_caixinha_referencia(data): o que seria depositado no dia (50% dos serviços da agenda), só para mostrar.
-- Reversão: supabase/metas_pular_caixinha_rollback.sql.
begin;

-- Tipo novo e regra de valor: depósito/retirada continuam > 0; pulo é sempre 0, com motivo e sem fechamento.
alter table public.metas_financeiras_movimentacoes drop constraint metas_financeiras_movimentacoes_tipo_check;
alter table public.metas_financeiras_movimentacoes drop constraint metas_financeiras_movimentacoes_valor_check;
alter table public.metas_financeiras_movimentacoes
  add constraint metas_mov_tipo check (tipo in ('deposito','retirada','pulo')),
  add constraint metas_mov_valor check (
    case when tipo = 'pulo' then valor = 0 else valor > 0 and valor < 100000000 end),
  add constraint metas_mov_pulo_motivo check (
    tipo <> 'pulo' or (observacao is not null and length(btrim(observacao)) between 3 and 300)),
  add constraint metas_mov_pulo_sem_fechamento check (tipo <> 'pulo' or fechamento_id is null);

-- Um pulo por dia em cada meta.
create unique index metas_mov_pulo_unico on public.metas_financeiras_movimentacoes (meta_id, data) where tipo = 'pulo';

-- Referência: 50% do valor dos serviços da agenda naquele dia (dia do serviço em America/Sao_Paulo).
-- Conta atendimentos agendados, confirmados e concluídos, com valor, não excluídos; ignora provisórios e cancelados
-- e não olha a situação do pagamento. Só informa: nada é gravado.
create function public.metas_caixinha_referencia(p_data date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'data', p_data,
    'servicos', coalesce(sum(a.valor), 0),
    'qtd', count(*),
    'referencia', round(coalesce(sum(a.valor), 0) * 0.5, 2))
    from public.agendamentos a
   where (a.inicio_em at time zone 'America/Sao_Paulo')::date = p_data
     and a.status in ('agendado','confirmado','concluido')
     and a.excluido_em is null
     and a.valor > 0;
$$;

-- Registra o pulo. Valida meta, prazo, data e motivo; devolve também a referência do dia.
create function public.metas_pular_caixinha(p_meta_id uuid, p_data date, p_motivo text, p_chave uuid default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  m record;
  motivo text := btrim(coalesce(p_motivo, ''));
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  novo uuid;
begin
  select * into m from public.metas_financeiras where id = p_meta_id;
  if not found then
    raise exception 'Meta não encontrada.' using errcode = 'P0002';
  end if;
  if length(motivo) < 3 then
    raise exception 'Escreva o motivo para pular a caixinha.' using errcode = '22023';
  end if;
  if length(motivo) > 300 then
    raise exception 'O motivo pode ter no máximo 300 caracteres.' using errcode = '22023';
  end if;
  if p_data is null or p_data > hoje then
    raise exception 'Não dá para pular um dia futuro.' using errcode = '22023';
  end if;
  if p_data < m.data_inicio or p_data > m.data_fim then
    raise exception 'Este dia está fora do prazo da meta (% a %).', to_char(m.data_inicio, 'DD/MM/YYYY'), to_char(m.data_fim, 'DD/MM/YYYY')
      using errcode = '22023';
  end if;
  if exists (select 1 from public.metas_financeiras_movimentacoes
              where meta_id = p_meta_id and data = p_data and tipo = 'pulo') then
    raise exception 'A caixinha de % já foi pulada.', to_char(p_data, 'DD/MM') using errcode = '22023';
  end if;

  insert into public.metas_financeiras_movimentacoes (meta_id, tipo, valor, data, observacao, chave_idempotencia)
  values (p_meta_id, 'pulo', 0, p_data, motivo, p_chave)
  returning id into novo;

  return jsonb_build_object('id', novo, 'data', p_data, 'motivo', motivo)
      || jsonb_build_object('referencia', public.metas_caixinha_referencia(p_data));
end;
$$;

revoke all on function public.metas_caixinha_referencia(date), public.metas_pular_caixinha(uuid, date, text, uuid) from public, anon;
grant execute on function public.metas_caixinha_referencia(date), public.metas_pular_caixinha(uuid, date, text, uuid) to authenticated;

commit;

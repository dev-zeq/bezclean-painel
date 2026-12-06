-- Dia a que um recebimento pertence no fechamento.
-- Regra anterior: sempre o dia em que o pagamento foi marcado como pago.
-- Problema real: serviços de estofados feitos num dia e marcados como pagos na manhã seguinte caíam no dia seguinte,
-- e o fechamento do dia do serviço mostrava só uma parte do que foi feito.
-- Regra nova: ESTOFADOS marcados como pagos até 3 dias depois do serviço contam no DIA DO SERVIÇO (estofados só são
-- concluídos depois de pagos, então o dinheiro entrou no atendimento; a marcação só atrasou). Faxina e apartamento
-- continuam no dia em que o pagamento foi marcado (podem mesmo ser pagos depois). Pagamento antecipado (marcado antes
-- do serviço) também fica no dia em que foi marcado. O valor, a data real (recebido_em) e o "contar uma única vez"
-- não mudam. Reversão: metas_recebimentos_dia_rollback.sql.
begin;

drop function public.metas_recebimentos_abertos(uuid);

create function public.metas_recebimentos_abertos(p_meta_id uuid)
returns table (agendamento_id uuid, valor numeric, recebido_em timestamptz, dia date, descricao text, nome text, tipo text, servico_dia date)
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select a.id, a.valor, a.pago_em, a.descricao_servico, coalesce(c.nome, ap.nome) as nome, a.tipo, d.inicio,
           (a.inicio_em at time zone 'America/Sao_Paulo')::date as servico_dia,
           (a.pago_em at time zone 'America/Sao_Paulo')::date as pago_dia
      from public.agendamentos a
      join public.metas_financeiras_distribuicao d on d.meta_id = p_meta_id and d.ativa
      left join public.clientes c on c.id = a.cliente_id
      left join public.apartamentos ap on ap.id = a.apartamento_id
     where a.status_pagamento = 'pago'
       and a.status <> 'cancelado'
       and a.excluido_em is null
       and a.valor > 0
       and a.pago_em is not null
       and not exists (select 1 from public.metas_financeiras_recebimentos r
                        where r.agendamento_id = a.id and r.owner_id = a.owner_id)
  )
  select b.id, b.valor, b.pago_em,
         case when b.tipo = 'estofados' and b.pago_dia > b.servico_dia and b.pago_dia - b.servico_dia <= 3
              then b.servico_dia else b.pago_dia end,
         b.descricao_servico, b.nome, b.tipo, b.servico_dia
    from base b
   where b.pago_dia >= b.inicio      -- antes do início da distribuição, nada conta (como antes)
   order by b.pago_em;
$$;

revoke all on function public.metas_recebimentos_abertos(uuid) from public, anon;
grant execute on function public.metas_recebimentos_abertos(uuid) to authenticated;

commit;

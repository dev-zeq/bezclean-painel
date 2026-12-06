-- Reverte 20261206100000_metas_recebimentos_dia_do_servico.sql: volta a contar sempre no dia em que o pagamento foi marcado.
begin;
drop function public.metas_recebimentos_abertos(uuid);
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
revoke all on function public.metas_recebimentos_abertos(uuid) from public, anon;
grant execute on function public.metas_recebimentos_abertos(uuid) to authenticated;
commit;

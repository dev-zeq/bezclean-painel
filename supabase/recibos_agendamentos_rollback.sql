begin;

drop function public.emitir_recibo(uuid, text);
drop table public.recibos_agendamentos;
drop function public.recibos_numerar();
drop table public.recibos_sequencias;
alter table public.agendamentos drop column forma_pagamento;

commit;

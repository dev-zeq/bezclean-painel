-- Reversão da sincronização com o Google Agenda. Não apaga os eventos já criados no Google
-- nem os segredos do Vault (apague-os em Project Settings > Vault se quiser).
begin;
select cron.unschedule('agenda-google-sync-diario')
where exists (select 1 from cron.job where jobname = 'agenda-google-sync-diario');
drop trigger if exists agendamentos_avisar_google on public.agendamentos;
drop trigger if exists agendamento_itens_avisar_google on public.agendamento_itens;
drop function if exists public.agendamentos_avisar_google();
drop function if exists public.agendamento_itens_avisar_google();
drop function if exists public.agenda_google_sync_avisar(jsonb);
drop function if exists public.agenda_google_sync_segredo();
commit;
-- As extensões pg_net e pg_cron ficam instaladas; remova com "drop extension" só se nada mais usar.

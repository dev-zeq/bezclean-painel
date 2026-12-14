-- Sincronização painel -> Google Agenda (mão única).
-- Cada mudança relevante em agendamentos ou nos itens avisa a Edge Function agenda-google-sync
-- (pg_net, assíncrono, só depois do commit). Uma conferência diária às 06:00 (horário de Brasília)
-- corrige o que tiver falhado. A URL e o segredo ficam no Vault, nunca neste arquivo:
-- veja supabase/agenda-google-sync.md.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.agenda_google_sync_avisar(p_corpo jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_segredo text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'agenda_sync_url';
  select decrypted_secret into v_segredo from vault.decrypted_secrets where name = 'agenda_sync_secret';
  if v_url is null or v_segredo is null then
    return; -- ainda não configurado: o painel segue funcionando normalmente
  end if;
  perform net.http_post(
    url := v_url,
    body := p_corpo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', v_segredo),
    timeout_milliseconds := 10000
  );
exception when others then
  -- Nunca impedir que o painel salve um atendimento por causa do Google.
  raise warning 'agenda_google_sync_avisar: %', sqlerrm;
end;
$$;
revoke all on function public.agenda_google_sync_avisar(jsonb) from public, anon, authenticated;

-- A Edge Function lê o mesmo segredo para conferir o header. Só service_role pode chamar.
create or replace function public.agenda_google_sync_segredo()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'agenda_sync_secret';
$$;
revoke all on function public.agenda_google_sync_segredo() from public, anon, authenticated;
grant execute on function public.agenda_google_sync_segredo() to service_role;

create or replace function public.agendamentos_avisar_google()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.agenda_google_sync_avisar(jsonb_build_object('agendamento_id', old.id));
    return old;
  end if;
  if tg_op = 'UPDATE' and (
       new.inicio_em, new.fim_em, new.endereco, new.bairro, new.cidade, new.descricao_servico,
       new.tipo, new.valor, new.status, new.status_pagamento, new.observacoes, new.excluido_em,
       new.cliente_id, new.apartamento_id
     ) is not distinct from (
       old.inicio_em, old.fim_em, old.endereco, old.bairro, old.cidade, old.descricao_servico,
       old.tipo, old.valor, old.status, old.status_pagamento, old.observacoes, old.excluido_em,
       old.cliente_id, old.apartamento_id
     ) then
    return new; -- nada que apareça no Google mudou
  end if;
  perform public.agenda_google_sync_avisar(jsonb_build_object('agendamento_id', new.id));
  return new;
end;
$$;
revoke all on function public.agendamentos_avisar_google() from public, anon, authenticated;

create trigger agendamentos_avisar_google
after insert or update or delete on public.agendamentos
for each row execute function public.agendamentos_avisar_google();

create or replace function public.agendamento_itens_avisar_google()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.agenda_google_sync_avisar(
    jsonb_build_object('agendamento_id', coalesce(new.agendamento_id, old.agendamento_id)));
  return coalesce(new, old);
end;
$$;
revoke all on function public.agendamento_itens_avisar_google() from public, anon, authenticated;

create trigger agendamento_itens_avisar_google
after insert or update or delete on public.agendamento_itens
for each row execute function public.agendamento_itens_avisar_google();

-- 09:00 UTC = 06:00 em Brasília.
select cron.schedule(
  'agenda-google-sync-diario',
  '0 9 * * *',
  $$select public.agenda_google_sync_avisar('{"modo":"completo"}'::jsonb)$$
);

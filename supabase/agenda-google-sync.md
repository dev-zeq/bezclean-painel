# Sincronização com o Google Agenda

Os atendimentos do painel aparecem sozinhos na agenda **Agenda Bez Clean** do Google. A sincronização é de mão única: o painel manda e o Google só mostra. Uma mudança feita direto no Google não volta para o painel, e a próxima mudança no painel sobrescreve o evento.

## Como funciona

- **A cada mudança:** um gatilho em `agendamentos` e outro em `agendamento_itens` chamam a Edge Function `agenda-google-sync` com `{"agendamento_id": "..."}`, pelo `pg_net` (assíncrono, depois do commit). Um erro no Google nunca impede o painel de salvar.
- **Conferência diária:** às 06:00 de Brasília o `pg_cron` chama `{"modo":"completo"}`. Ela regrava todo atendimento ativo de ontem até 90 dias à frente e apaga os eventos criados pela sincronização que não têm mais atendimento ativo.
- **Quem aparece:** todo atendimento que não está na lixeira nem cancelado. Cancelado, na lixeira ou apagado sai do Google.
- **Id do evento:** o uuid do atendimento sem hífens, e o evento guarda `bezclean_id`. Eventos feitos à mão na agenda nunca são apagados.
- **Evento:** título "Nome (serviço)", com ⏳ para provisório e ✅ para concluído. Local, serviço, itens, valor, status, pagamento, telefone e observações vão na descrição. O lembrete é o padrão da agenda.

Quem tem acesso à Agenda Bez Clean vê nome, endereço e telefone dos clientes.

## Configuração (uma vez)

1. Google Cloud, projeto `bez-clean-agenda`: API do Google Agenda ligada e conta de serviço `agenda-sync@bez-clean-agenda.iam.gserviceaccount.com` com chave JSON.
2. Google Agenda: compartilhar a Agenda Bez Clean com esse e-mail, permissão "Fazer alterações nos eventos".
3. Segredos da Edge Function (Project Settings > Edge Functions > Secrets):
   - `GOOGLE_CALENDAR_ID` (opcional): sem ele a função usa a Agenda Bez Clean (`45ba5ab9ff341501ef88322042e19f26dd675232b55ba7cd5bc97d675ff60d84@group.calendar.google.com`)
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: o conteúdo inteiro do arquivo JSON da chave
4. Publicar a função `agenda-google-sync` e aplicar a migração `20261214120000_agenda_google_sync.sql`.
5. Segredos do Vault, no SQL Editor. O segredo do gatilho é gerado no próprio banco e a função o lê pela `agenda_google_sync_segredo` (só `service_role`), então ninguém precisa digitá-lo:

```sql
select vault.create_secret('https://qunaqtxadifmwbmycqum.supabase.co/functions/v1/agenda-google-sync', 'agenda_sync_url');
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'agenda_sync_secret');
```

6. Primeira carga: `select public.agenda_google_sync_avisar('{"modo":"completo"}'::jsonb);` e conferir em `net._http_response` e nos logs da função.

Sem os segredos do Vault o gatilho não faz nada, então aplicar a migração antes do passo 5 é seguro.

## Desligar

Rodar `supabase/agenda_google_sync_rollback.sql`. Os eventos já criados ficam no Google.

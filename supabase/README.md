Campanhas: migração aditiva, sem apagar registros existentes.
Aplicar campanhas_mvp.sql no projeto bezclean-painel antes de publicar o frontend.
Todas as funções de operação usam SECURITY INVOKER e RLS do usuário autenticado.
Cadastros existentes com telefones repetidos são preservados; novos cadastros ou alterações que criem repetição são rejeitados.
Os totais são derivados dos agendamentos e orçamentos, sem tabela de faturamento paralelo.

## Recibos da Agenda

- [Migração](migrations/20261217120000_recibos_agendamentos.sql) para revisar antes de aplicar no Supabase. A aplicação deve anteceder a publicação do painel.
- A primeira emissão usa o ano corrente em `America/Sao_Paulo`. O contador é global por ano e o vínculo com o atendimento preserva o número nas próximas emissões.
- [Rollback](recibos_agendamentos_rollback.sql) para executar após restaurar o frontend anterior. Ele remove as formas de pagamento registradas e a numeração dos recibos.

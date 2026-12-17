Execute `node tests/campanhas-core.test.cjs` e `node tests/campanhas-controller.test.cjs`.

Core: 7 cenários com valores conhecidos, normalização de telefone, último serviço concluído, cancelamento, contagem cumulativa e fuso brasileiro.
Controller: fixture em memória testa cadastro/reuso de telefone, vínculo único na campanha, abertura do WhatsApp sem confirmar envio, confirmação explícita, interesse, atualização dos valores após concluir atendimento, falha de conexão, novo cadastro e edição de modelo sem alterar histórico.

Os testes do controlador usam DOM mínimo; não validam layout ou o banco real. A fixture não envia WhatsApp e não acessa o Supabase.

Antes da publicação:
1. Aplicar `supabase/campanhas_mvp.sql` no projeto bezclean-painel.
2. Conferir políticas atuais de Clientes/Orçamentos/Agenda; as novas operações são SECURITY INVOKER e dependem delas.
3. Testar com usuário autenticado: iniciar, adicionar número existente em formatos distintos, adicionar cliente novo, abrir WhatsApp, confirmar envio, responder, marcar potencial R$ 600, criar orçamento, converter para agenda, concluir e cancelar, conferindo valores.
4. Conferir rejeição de vínculos pertencentes a outro usuário e execução sem autenticação; testar duplo clique e conflito de horário.
5. Validar visualmente em Safari/iPhone (320–390 px), teclado, fechar diálogos, retorno do WhatsApp e preservação da mensagem.
6. Publicar a branch somente após banco e fluxo real aprovados. O service worker foi atualizado para 20261005a.

Atualização de 05/10/2026: o usuário executou a migração com sucesso no Supabase. O conector confirmou as três novas tabelas, RLS habilitado e todos os campos adicionais nas tabelas existentes. O advisor não apontou problemas nas tabelas da campanha.

Consultas SQL continuam bloqueadas porque o ambiente exige aprovação e a política é `never`. O acesso ao painel pelo navegador também foi recusado. Os cenários autenticados e a inspeção visual de Safari/iPhone ainda não foram executados nesta sessão. O usuário autorizou publicar para teste no celular e computador com essas limitações informadas.

`node tests/orcamento-acrescimo.test.cjs`: cálculo do "+40% riscado" (preço riscado = preço final + 40%) e reconhecimento de itens salvos com essa opção.

`node tests/orcamento-seletor.test.cjs`: seletor rápido de itens (atalhos sem preço, soma de quantidade ao repetir o atalho, regra da Oferta 40% só para sofás, ligada/desligada e preferência salva no perfil).

`node tests/orcamento-datas.test.cjs`: datas de criação dos orçamentos no horário de Brasília ("Hoje, 14:30", "Ontem, 09:10", "18/11, 16:45") e o que conta como "feito hoje".

## Agenda e Assistente Bez

Com Node.js 22.18 ou mais recente, rode `node --test tests/*.test.cjs tests/*.test.mjs`. Para validar os tipos da Edge Function, rode `deno check supabase/functions/assistente-bez/index.ts`.

A prévia local abre com `node tests/agenda-preview.mjs` em [127.0.0.1:8126](http://127.0.0.1:8126/). Entre com `teste@example.test` e a senha `agenda-teste`. Os dados são fictícios e as alterações duram até reiniciar o servidor. O teste de navegador usa os componentes reais e uma API local. A IA e a persistência das cotas são simuladas: a prévia responde a "agenda de hoje", "horários livres", "Itapema", "mensagem/lembrete" (botão de WhatsApp) e pedidos de agendamento usando as ferramentas reais do servidor. Sem acesso ao CDN, rode com `BEZ_PREVIEW_SDK=<caminho do supabase.js UMD>`.

1. Alterne Dia, Semana e Mês e abra o atendimento de teste.
2. Edite o valor, agende uma faxina num horário ocupado e confira a opção de continuar após o aviso de conflito.
3. Adicione um bloqueio, abra Apartamentos e restaure o atendimento presente na Lixeira.
4. Abra o Assistente Bez pelo botão flutuante e pergunte “Quais são os atendimentos de hoje?” e “Tem atendimento em Itapema hoje?”. Clique num atendimento para abrir os detalhes. Feche os detalhes e reabra a conversa para conferir se as mensagens continuam disponíveis. Bloqueios e horários livres aparecem como texto.
5. Alterne o tema e confira a navegação em largura de celular.
6. No celular, toque no campo da conversa para abrir o teclado. Envie uma pergunta, role as mensagens e confira que o campo e o botão de envio continuam visíveis. Feche para voltar à Agenda.

Com `@electric-sql/pglite` disponível, rode também `node --test supabase/testes/*.test.mjs`. O teste de isolamento usa duas identidades fictícias, aplica a migração de cotas num Postgres local, confirma que cada identidade só recebe seus próprios agendamentos e bloqueios e verifica a reversão. A autenticação e o DeepSeek são simulados nesse teste.

No formulário de agendamento direto, adicione um sofá e uma poltrona. Com a Oferta 40% ligada, digite R$ 199,00 no sofá e confira o riscado de R$ 331,67. Salve e reabra o atendimento. Em Orçamentos, abra o Assistente Bez e escolha um atendimento da resposta para abrir os detalhes na Agenda.

`node --test tests/metas-core.test.cjs tests/metas-assistente.test.mjs`: cálculos das Metas Financeiras e ferramentas do Assistente. `node --test supabase/testes/metas-financeiras.test.mjs`: migração, RLS e regras em Postgres local (PGlite).

`node --test tests/metas-distribuicao.test.cjs`: divisão 35/65, fechamento, pendente, resumos e previsão por média. `node --test supabase/testes/metas-distribuicao.test.mjs`: migração, gatilho de pagamento, fechamento sem contar em dobro, proteções e RLS em Postgres local.

`node --test tests/agenda-google-sync.test.mjs`: evento do Google Agenda montado a partir do atendimento, segredo do gatilho, criar/atualizar/apagar e conferência diária, com banco e Google simulados.

## Recibos da Agenda

Rode `node --test tests/recibos*.test.cjs`. Com `@electric-sql/pglite` disponível, o teste de banco executa a migração e o rollback em um Postgres em memória e verifica permissões, sequência anual e reemissão.

Na prévia da Agenda, abra um atendimento de teste, marque como pago e escolha a forma de pagamento. Abra o recibo, confira a impressão e reabra para verificar que o número foi mantido.

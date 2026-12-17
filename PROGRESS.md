# Progresso — Painel Bezclean

## Agenda do painel no Google Agenda — 14/12/2026

- Os atendimentos ativos passam a aparecer sozinhos na **Agenda Bez Clean** do Google, em mão única (painel → Google). Cada mudança em `agendamentos` ou nos itens avisa a nova Edge Function `agenda-google-sync` pelo `pg_net`; uma conferência diária às 06:00 corrige falhas. Cancelado ou na lixeira sai do Google; eventos feitos à mão na agenda nunca são apagados. Detalhes e configuração em [Sincronização com o Google Agenda](supabase/agenda-google-sync.md).
- Migração `20261214120000` instala `pg_net` e `pg_cron`, cria dois gatilhos e uma tarefa diária. Sem os segredos do Vault o gatilho não faz nada. Reversão em `supabase/agenda_google_sync_rollback.sql`. **Aplicada em produção em 14/12/2026** (projeto `bezclean-painel`), com a função `agenda-google-sync` publicada e os segredos do Vault criados. Primeira carga: 13 atendimentos de 13/12 a 26/01 na Agenda Bez Clean, sem erros.
- Testes: 9 em `tests/agenda-google-sync.test.mjs` (evento, segredo, criar/atualizar/apagar, conferência). Migração e reversão conferidas em Postgres local com `pg_net`, Vault e `pg_cron` simulados.

## Fechamento: recebimento conta no dia do serviço — 06/12/2026

- Caso real: em 05/12 só 1 serviço estava marcado como pago no dia; os outros 3 (R$ 903) foram marcados na manhã de 06/12 e caíam em 06/12, mas a equipe recebe sempre na hora do serviço. Agora qualquer serviço marcado como pago até 7 dias depois conta no dia do serviço (pagamento antecipado e atraso maior seguem a data da marcação). Diálogo de fechamento indica "Marcado como pago em dd/mm". Detalhes em [Metas Financeiras](supabase/metas-financeiras.md).
- Migração `20261206100000` troca a função `metas_recebimentos_abertos`. **Aguardando aprovação para aplicar em produção.**

## Metas: dados sempre atualizados — 04/12/2026

- Problema: a página Metas lia o banco só ao abrir e ficava mostrando valores antigos (ex.: R$ 616 em vez de R$ 864 recebidos no dia, porque o 4º pagamento foi marcado como pago depois). O banco estava correto.
- Correção: a página Metas se atualiza ao voltar para a aba, ao ganhar foco, ao voltar a conexão e a cada 60 s; só redesenha se algo mudou. Botão ↻ e "Atualizado às HH:MM". O cartão da Agenda também atualiza a cada 60 s. O diálogo "Realizar fechamento do dia" sempre relê o banco antes de mostrar os valores. Sem mudança de banco.

## Valor previsto por dia na visão Semana — 01/12/2026

- Na Agenda, visão **Semana**, cada coluna mostra no rodapé o **Previsto** do dia (soma do valor dos atendimentos ativos, sem bloqueios nem cancelados; "—" nos dias livres). A soma dos sete dias bate com o card "Previsão da semana". Só interface, sem mudança de banco.

## Cartão de fechamento recolhível na Agenda — 01/12/2026

- O cartão "Fechamento de hoje" da Agenda começa **recolhido** (uma linha com o resumo: pendente, fechado ou dias para fechar, mais o percentual da meta) e abre com um toque, mostrando todos os indicadores e o botão de fechamento. A escolha fica guardada no aparelho. Sem mudança de banco.

## Distribuição financeira automática das metas — 01/12/2026

- Verificação: o painel só tinha `status_pagamento`; **não havia data de recebimento nem controle de recebimentos**. Criada estrutura nova (4 tabelas, 4 funções) e uma coluna `agendamentos.pago_em` com gatilho; detalhes em [Metas Financeiras](supabase/metas-financeiras.md).
- Regra: 35% despesas / 65% meta (configurável) sobre pagamentos efetivamente **pagos**, contados uma única vez; fechamento diário com transferência total ou parcial, reserva de despesas separada, resumo diário/semanal/mensal e previsão pela média real de 7/15/30 dias. Meta de R$ 350/dia e data de 10/03/2027 mantidas. Cartão de fechamento na página inicial.
- Testes: cálculo (16), banco em Postgres local (11) e fluxo completo no navegador (prévia local). **Ainda não aplicado em produção**: a migração acrescenta uma coluna e um gatilho em `agendamentos`, então aguarda aprovação.

## Assistente Bez mexe em clientes — 01/12/2026

- Duas ferramentas novas no nível **Agir**: `propor_cliente` (cadastrar ou alterar dados) e `propor_arquivar_cliente` (arquivar ou restaurar). Sempre por cartão de confirmação; o navegador grava pelos mesmos caminhos da tela Clientes. O Assistente **nunca exclui** cliente.
- Regras: nome e WhatsApp com DDD para cadastrar; WhatsApp repetido é recusado (inclusive de cliente arquivado, como no banco); alteração mostra "antes → depois" e só leva o que mudou; arquivar avisa de agendamentos futuros e orçamentos em aberto. A busca de clientes agora devolve o `id` e aceita incluir arquivados.
- Testes: 8 novos (`tests/clientes-assistente.test.mjs`); fluxos conferidos na prévia local. Sem mudança de banco.

## Metas Financeiras — 01/12/2026

- Nova seção **Metas Financeiras** (menu, ícone de alvo): várias metas, dashboard, gráfico planejado × real, calendário de hábito, "Guardar dinheiro" com atalhos, histórico editável, equipamentos e lembretes. Cartão compacto com ocultar valores na página inicial e consulta/cartão de depósito no Assistente Bez. Detalhes e regras em [Metas Financeiras](supabase/metas-financeiras.md).
- Banco novo e aditivo (4 tabelas, RLS por conta, função de criação). **Migração aplicada em produção em 01/12/2026** (projeto `bezclean-painel`): RLS ligado nas 4 tabelas, uma política por conta, visitante sem acesso. A Edge Function `assistente-bez` foi reimplantada (versão 10); antes dela, a versão 9 era idêntica à `main`. O frontend só vai ao ar com o merge do PR.
- Testes: cálculo (24), Assistente (8) e migração/RLS em Postgres local (7) passaram; fluxos no navegador (celular, 320 px, tema escuro) conferidos na prévia local com dados fictícios. O teste `supabase/testes/assistente-isolamento.test.mjs` já falhava antes desta mudança.
- Lembretes só aparecem com o painel aberto; envio com o painel fechado precisa de Web Push e agendador (documentado, não ativado).

## Assistente Bez com ferramentas — 27/11/2026

- O Assistente Bez passou a funcionar como a assistente do painel da Elis: o DeepSeek escolhe entre 10 ferramentas (agenda, horários livres, clientes, clientes para retorno, orçamentos pendentes, faturamento, tabela de preços, modelos de mensagem, link de WhatsApp e rascunho de agendamento). Detalhes em [Assistente Bez](supabase/assistente-bez.md).
- Decisão de privacidade: os dados consultados (inclusive nome, telefone e endereço de clientes) agora vão ao DeepSeek para ele responder. Antes só ia o texto falado/digitado.
- Nada é gravado nem enviado pela IA: agendamento continua no cartão "Confirmar e agendar" e mensagens viram botão que abre o WhatsApp.
- A conversa lembra as últimas 8 mensagens, só na aba aberta.
- Testes Node (41) e checagem de tipos da function com Deno passaram; fluxo conferido no navegador pela prévia local. **Ainda não testado com o DeepSeek real nem publicado.**
- Fase 2 (mesmo dia): cartões de ação com confirmação para criar orçamento, agendar orçamento, bloquear horário e concluir atendimento (com pedido de avaliação opcional), além das chaves Consultar / Redigir / Agir em Configurações. O navegador grava pelos mesmos caminhos do painel, só depois do toque em confirmar. Testes Node (48) e checagem Deno passaram; os quatro cartões foram confirmados na prévia local e gravaram como esperado.

## Oferta na Agenda e Assistente no painel — 20/11/2026

- O Assistente Bez aparece nas sete páginas com sessão ativa. Em outras páginas, o resultado abre os detalhes na Agenda pelo vínculo do atendimento.
- A Oferta 40% no agendamento direto usa a preferência de Orçamentos como padrão. O botão do formulário vale para aquele atendimento. O preço digitado é o valor final, e apenas os sofás elegíveis exibem preço riscado.
- A [migração da Oferta 40%](supabase/migrations/20261120222653_agenda_oferta_40.sql) foi aplicada em produção. Ela acrescenta o preço original aos itens da Agenda e uma função que grava o atendimento e seus itens na mesma transação. A verificação confirmou a regra de preço, o acesso autenticado à função e o RLS das tabelas da Agenda.

## Agenda e Assistente Bez — 20/11/2026

- As listas de agendamentos na conversa abrem os detalhes da Agenda pelo identificador retornado pelo Supabase. Os testes locais passaram em Chromium e WebKit, e o teste com duas contas no Postgres local confirmou o isolamento dos resultados e a proteção das cotas.
- O Assistente Bez abre pelo botão flutuante no canto direito do computador e no esquerdo do celular. No celular, a conversa ocupa até 86% da tela, com mensagens roláveis e o campo de texto acima do teclado. As mensagens da sessão continuam visíveis ao reabrir.
- A branch `feat/proposta-agenda-visual` integra as visões de dia, semana e mês da proposta ao Supabase. A Agenda reutiliza as operações do painel para cadastro, edição, conflitos, status, bloqueios, apartamentos e lixeira.
- O Assistente Bez por texto usa o DeepSeek para interpretar a pergunta. A Edge Function lê a Agenda com o token da sessão e monta a resposta localmente. A revisão por SQL somente leitura confirmou as colunas e o RLS por `owner_id` nas tabelas envolvidas.
- Na consulta de cobertura, 8 dos 16 atendimentos fora da lixeira e sem cancelamento tinham cidade, e 8 tinham bairro, no próprio agendamento ou no cliente vinculado. A busca informa quando há registros que ficaram de fora por localidade incompleta.
- Cada consulta aceita até 31 dias e reserva cota antes de chamar o provedor. Limites de desenvolvimento de 5 por minuto e 30 por dia por conta e 200 por dia para o projeto. A migração cria somente a estrutura de cota.
- A suíte Node, a validação da Edge Function com Deno, a migração e a reversão em Postgres isolado e os fluxos no navegador com dados fictícios passaram. A decisão foi seguir sem projeto de homologação.
- Após a autorização, a presença do segredo foi confirmada no projeto. A migração registrada como `20261120220241` foi aplicada e a Edge Function `assistente-bez` foi ativada. A função rejeitou chamadas sem sessão, com sessão inválida ou de origem fora do painel. O teste autenticado com o DeepSeek real retornou oito agendamentos no período consultado, antes da publicação do frontend.
- A prévia e o roteiro de ativação e reversão estão em [teste da Agenda](tests/README.md) e [implantação do Assistente Bez](supabase/assistente-bez.md). Voz fica para uma etapa posterior.

Última revisão geral do painel em 06/10/2026.

Este arquivo registra o estado técnico do projeto. O acompanhamento geral também está no Notion, na página [Bezclean — Desenvolvimento do Painel](https://app.notion.com/p/3d9e5b50c622810298a5fb55c659affd).

## Resumo atual

- Em produção: login, agenda, clientes, orçamentos, mensagens, campanhas e PWA.
- Hospedagem: GitHub Pages com domínio configurado.
- Banco: Supabase com RLS para isolamento dos dados por usuário.
- Branch principal: `main`.
- Validação pendente: fluxo autenticado completo no banco real e revisão visual final em celular e computador.

## Concluído

### Base do projeto

- [x] Estrutura e arquitetura inicial do painel
- [x] Repositório no GitHub
- [x] GitHub Pages e domínio
- [x] Banco de dados no Supabase
- [x] Tabelas e políticas RLS por usuário
- [x] Manifesto, service worker e instalação como PWA

### Agenda

- [x] Criação e edição de agendamentos
- [x] Conclusão e cancelamento de atendimentos
- [x] Visualizações diária e mensal
- [x] Bloqueios de horário e indisponibilidades
- [x] Catálogo de serviços
- [x] Busca e cadastro rápido de clientes
- [x] Layout responsivo para uso móvel

### Clientes

- [x] Cadastro e edição
- [x] Busca por nome, WhatsApp, bairro ou cidade
- [x] Endereço, contato e observações
- [x] Histórico de agendamentos e orçamentos
- [x] Atalho para WhatsApp
- [x] Indicadores de agendados e recorrentes

### Orçamentos

- [x] Criação e edição de orçamentos
- [x] Itens, quantidades, observações e valores ajustáveis
- [x] Preço original e preço promocional
- [x] Status e validade padrão de sete dias
- [x] Conversão de orçamento aprovado em agendamento
- [x] Envio do texto pelo WhatsApp
- [x] Geração de PDF
- [x] Exibição de opção de parcelamento

### Mensagens

- [x] Modelos editáveis
- [x] Modelo de orçamento
- [x] Modelo de confirmação de agendamento
- [x] Modelo de lembrete
- [x] Modelo de pós-atendimento
- [x] Modelo de cobrança

Os modelos existem, mas confirmação, lembrete, pós-atendimento e cobrança ainda não estão integrados automaticamente aos respectivos fluxos.

### Campanhas

- [x] Campanha para reativação de clientes antigos
- [x] Cadastro rápido com reaproveitamento de telefone existente
- [x] Modelos e variações de mensagens
- [x] Abertura do WhatsApp sem confirmação automática de envio
- [x] Confirmação explícita de mensagem enviada
- [x] Registro de resposta, interesse e não interesse
- [x] Vínculo com orçamentos e agendamentos
- [x] Indicadores de potencial, agendado, realizado e meta
- [x] Migração aplicada no Supabase
- [x] RLS habilitado nas tabelas da campanha
- [x] Testes automatizados da lógica principal e do controlador

## Pendente

### Validação e acabamento

- [ ] Testar Agenda, Clientes, Orçamentos e Campanhas com usuário autenticado no Supabase real
- [ ] Validar conflito de horário e duplo clique
- [ ] Confirmar isolamento e rejeição de registros pertencentes a outro usuário
- [ ] Revisar visualmente em Safari/iPhone, entre 320 e 390 px
- [ ] Revisar visualmente em computador
- [ ] Testar teclado, abertura e fechamento de diálogos e retorno do WhatsApp
- [ ] Confirmar preservação das mensagens ao retornar do WhatsApp

### Financeiro

- [ ] Registrar pagamentos
- [x] Registrar formas de pagamento
- [ ] Controlar valores a receber
- [ ] Criar resumo de faturamento
- [ ] Adicionar filtros por período
- [x] Gerar recibo em PDF a partir do atendimento ou pagamento
- [x] Preencher o recibo com cliente, serviços, valores e forma de pagamento
- [x] Usar logo e dados cadastrais da Bezclean no recibo
- [x] Abrir o WhatsApp do cliente com a mensagem do recibo pronta

### WhatsApp e automações

- [ ] Integrar modelos de confirmação, lembrete e pós-atendimento aos fluxos operacionais
- [ ] Planejar integração com a API oficial do WhatsApp

## Próximos passos recomendados

1. Executar a validação manual completa com usuário autenticado.
2. Fazer a revisão visual final no celular e no computador.
3. Corrigir os problemas encontrados na validação.
4. Criar o módulo Financeiro e o recibo em PDF.
5. Integrar os modelos de mensagens aos fluxos operacionais.

## Testes

Execute:

```bash
node tests/campanhas-core.test.cjs
node tests/campanhas-controller.test.cjs
```

Na revisão de 06/10/2026, os 7 testes do núcleo e todos os cenários do controlador de Campanhas passaram.

Os testes atuais usam uma fixture em memória. Eles não validam o layout, o navegador real nem as permissões do projeto Supabase em produção.

## Referências técnicas

- Migração de Campanhas: `supabase/campanhas_mvp.sql`
- Notas de validação: `tests/README.md`
- Aplicação principal da Agenda: `assets/js/app.js`
- Lógica de Campanhas: `assets/js/campanhas-core.js` e `assets/js/campanhas.js`

## Ideias futuras

- [ ] Dashboard geral com indicadores
- [ ] Relatórios
- [ ] Automação de pós-venda
- [ ] Novos recursos de marketing

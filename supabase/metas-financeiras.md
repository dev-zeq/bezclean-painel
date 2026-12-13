# Metas Financeiras

Espaço para acompanhar dinheiro **efetivamente separado** para objetivos (primeira meta: Projeto Câmera 2027).
Não usa faturamento, orçamentos ou agenda: só vale o que for registrado como depósito ou retirada. Os módulos de orçamento, agenda e clientes não foram alterados.

## Arquivos

| O quê | Onde |
| --- | --- |
| Banco (4 tabelas, função, RLS) | `supabase/migrations/20261201120000_metas_financeiras.sql` |
| Reversão (apaga os dados das metas) | `supabase/metas_financeiras_rollback.sql` |
| Regras de cálculo (única fonte) | `assets/js/metas-core.js` |
| Cópia usada pelo Assistente Bez | `supabase/functions/assistente-bez/metas-core.mjs` (idêntica; um teste confere) |
| Dados, privacidade, celebração | `assets/js/metas-dados.js` |
| "Guardar dinheiro" | `assets/js/metas-deposito.js` |
| Página / cartão da inicial | `metas.html`, `assets/js/metas.js`, `assets/js/metas-card.js`, `assets/css/metas.css` |
| Assistente | `supabase/functions/assistente-bez/metas.mjs` (+ `ferramentas.mjs`, `index.ts`, `agenda-assistant.js`) |

Ao mudar `assets/js/metas-core.js`, copie para `supabase/functions/assistente-bez/metas-core.mjs` e reimplante a Edge Function `assistente-bez`.

## Regras de cálculo

- Dinheiro em centavos inteiros. Datas `AAAA-MM-DD` em America/Sao_Paulo; o dia da semana vem do calendário, não do aparelho.
- **Dias contados**: dentro do prazo e nos dias da semana escolhidos (padrão: todos, com fins de semana e feriados). Câmera: 01/12/2026 a 10/03/2027 = 100 dias × R$ 350 = R$ 35.000.
- **Acumulado** = saldo inicial + depósitos − retiradas. **Planejado até o dia** = saldo inicial + meta diária × dias contados até o dia (limitado ao valor total). **Diferença** = acumulado − planejado: depósito grande adianta e compensa dias anteriores; dia sem depósito não muda o prazo, só aumenta o valor diário necessário.
- **Necessário por dia** = restante ÷ dias contados restantes (hoje incluso). **Previsão** = média real por dia contado projetada a partir de amanhã.
- **Calendário** (por dia, líquido do dia): verde = igual à meta; azul = acima; amarelo = parcial; vermelho = dia encerrado sem depósito; cinza = futuro/não contado. Hoje sem depósito fica em aberto (borda azul), não vermelho.
- **Meta do dia atingida** (para o aviso do cartão e para lembretes) = líquido de hoje ≥ meta diária **ou** estar em dia/adiantado no acumulado.
- Marcos de 25/50/75/100% comemoram uma vez por aparelho (`localStorage`); o primeiro carregamento só registra o ponto de partida.

## Dinheiro extra

Para dinheiro que vem de fora do trabalho (ex.: prêmio de uma corrida). Fica no "⋯" do cartão de fechamento na Agenda e em **＋ Dinheiro extra** na página da meta.

- Grava um depósito com `extra = true` (migração `20261213120000_metas_dinheiro_extra.sql`; reversão `supabase/metas_dinheiro_extra_rollback.sql`).
- Soma no total guardado, no calendário e no "Guardado hoje", mas **não abate o pendente de transferência** do fechamento do dia (`MetasDistribuicao.guardadoAtribuido` ignora extras).
- O banco só aceita extra em depósito solto: nunca em retirada, pulo ou depósito ligado a um fechamento (`metas_mov_extra`).

## Banco e segurança

- `metas_financeiras`, `metas_financeiras_movimentacoes`, `metas_financeiras_itens`, `metas_financeiras_lembretes`; valores `numeric(12,2)`.
- RLS por `owner_id = auth.uid()` em todas; `anon` sem acesso. Chave estrangeira composta `(meta_id, owner_id)` impede ligar registros a meta de outra conta. Dono não pode ser trocado.
- Sem duplicidade: nome único entre metas não arquivadas; `chave_idempotencia` única por conta (cada confirmação no painel/Assistente gera a sua, então toque repetido não duplica; vários depósitos iguais no mesmo dia continuam permitidos).
- Gatilhos: sem data futura, sem lançar em meta arquivada, `updated_at`, `concluida_em`.
- `metas_financeiras_criar` (SECURITY INVOKER) cria meta + 3 lembretes padrão + itens numa transação.

## Assistente Bez

- `metas_financeiras` (nível *Consultar*): números calculados no servidor pelo mesmo `MetasCore`. `propor_deposito` (nível *Agir*): só monta o cartão; grava no navegador depois do toque em confirmar.
- Privacidade: como as demais consultas, os dados consultados vão ao provedor do modelo para ele responder.

## Lembretes

Configuráveis por meta (07:00 meta do dia, 19:00 conferência, domingo 19:30 resumo semanal). **Hoje funcionam com o painel aberto ou instalado**: banner na página, aviso do sistema se o aparelho permitir, uma vez por dia. A cobrança das 19h não aparece se a meta do dia já foi atingida.

**Não há envio com o painel fechado.** O projeto não tem Web Push nem agendador. Para ter, é preciso (1) gerar chaves VAPID e guardá-las como segredos da Edge Function, (2) salvar a inscrição push de cada aparelho numa tabela nova, (3) criar uma Edge Function que lê `metas_financeiras_lembretes`, usa `MetasCore.lembretesPendentes` e envia o push, e (4) agendá-la com pg_cron a cada 15 min. Isso exige segredos e aprovação, por isso não foi ativado.

## Ativação (passos 1 e 2 feitos em 01/12/2026; falta o 3)

1. Aplicar `20261201120000_metas_financeiras.sql` no projeto do painel (`qunaqtxadifmwbmycqum`).
2. Reimplantar a Edge Function `assistente-bez`.
3. Publicar o frontend (GitHub Pages). Sem a migração, o cartão da inicial some sozinho e a página mostra um aviso.
4. Em `metas.html`, tocar em **Criar Projeto Câmera 2027** (preços dos equipamentos ficam em branco para você preencher).

## Testes

`node --test tests/metas-core.test.cjs tests/metas-assistente.test.mjs supabase/testes/metas-financeiras.test.mjs` (este último precisa de `npm i @electric-sql/pglite`). A prévia local (`tests/agenda-preview.mjs`) traz duas metas de teste.

## Distribuição financeira automática (35% despesas / 65% meta)

Em vez de depositar R$ 350 fixos por dia, a meta passa a ser alimentada pelo que a Bez Clean **recebeu**. Os percentuais são configuráveis por meta (padrão 35/65; a meta é sempre 100% − despesas).

### O que o painel já tinha e o que faltava
Havia `status_pagamento` (`pendente`/`parcial`/`pago`) nos atendimentos, mas **nenhuma data de recebimento, valor recebido por pagamento nem proteção contra contar duas vezes**; em `parcial` o painel não guarda quanto entrou. Foi criada a estrutura abaixo, sem alterar regras existentes.

### Estrutura (migração `20261201200000_metas_distribuicao.sql`, reversão `metas_distribuicao_rollback.sql`)
- **Única mudança em tabela existente:** `agendamentos.pago_em` (coluna nula) + gatilho `agendamentos_registrar_pago_em`, que grava a data quando `status_pagamento` **passa a** `pago` e limpa se deixar de ser. Roda depois do gatilho de estofados (ordem alfabética) e não altera nenhuma coluna, regra ou gatilho atual. Pagamentos de **antes** da migração ficam sem `pago_em` e nunca entram (não existe a data em que o dinheiro entrou); reeditar um atendimento já pago não recria a data.
- Tabelas novas: `metas_financeiras_distribuicao` (percentuais, ativa, início), `..._fechamentos` (foto do que valia no dia), `..._recebimentos` (cada pagamento contabilizado; `unique(owner_id, agendamento_id)` impede contar duas vezes, sem chave estrangeira para não bloquear a exclusão de atendimentos) e `..._reserva` (reserva de despesas: crédito automático por fechamento + ajustes manuais). `metas_financeiras_movimentacoes` ganha `fechamento_id` (a transferência para a reserva da meta).
- Funções (SECURITY INVOKER, valem o RLS): `metas_recebimentos_abertos`, `metas_fechar_dia`, `metas_confirmar_transferencia`, `metas_desfazer_fechamento`. Fechamento, recebimentos e crédito automático só mudam pelo "Desfazer" (gatilho de proteção); exclusão em cascata da meta continua funcionando.
- O Projeto Câmera 2027 existente recebe a regra padrão na própria migração, contando a partir do início da meta.

### Regras
- **Conta como recebido:** `status_pagamento = 'pago'`, atendimento não cancelado nem excluído, valor > 0, com `pago_em`, a partir do início da distribuição, ainda não contabilizado. **Não conta:** orçamentos, agendamentos pendentes, pagamentos **parciais** (valor recebido desconhecido) e cancelados. Dia = data de `pago_em` em America/Sao_Paulo.
- **Divisão:** despesas = total × % (arredondado ao centavo); meta = o resto (a soma sempre fecha). O fechamento guarda os percentuais da hora; mudar a configuração vale só para os próximos.
- **Fechar o dia** soma os recebimentos novos da data, credita a reserva de despesas e, se pedido, já transfere para a meta; também dá para fechar sem transferir e confirmar depois (total ou em partes). Fechar duas vezes não conta em dobro; pagamento que chega depois do fechamento entra num novo fechamento do mesmo dia.
- **Pendente de transferência** = destinado à meta − guardado atribuído ao dia (depósitos manuais da data + transferências dos fechamentos daquele dia). O cartão mostra também o pendente de dias anteriores e avisa dias com recebimento sem fechar.
- **Meta média de R$ 350/dia e data de 10/03/2027 permanecem.** A compensação entre dias fracos e fortes continua no acumulado (adiantado/atrasado). A previsão dinâmica usa a média do que foi **efetivamente guardado** nos últimos 7, 15 e 30 dias (só dias que contam, dentro do prazo), projetada a partir de amanhã.
- **Reservas separadas:** reserva da câmera = acumulado da meta; reserva de despesas = créditos dos fechamentos ± ajustes manuais. Resumo diário, semanal (seg–dom) e mensal na página Metas.

### Código
`assets/js/metas-distribuicao.js` (cálculo puro, testado), `metas-fechamento.js` (diálogo), `metas-card.js` (cartão da inicial: fechamento quando a distribuição está ativa; compacto caso contrário), `metas.js` (seção na página). O Assistente Bez ainda **não** conhece a distribuição (continua consultando o acumulado da meta).

### Testes
`node --test tests/metas-distribuicao.test.cjs supabase/testes/metas-distribuicao.test.mjs` (o segundo precisa de `npm i @electric-sql/pglite`).

### Dia a que o recebimento pertence (migração `20261206100000_metas_recebimentos_dia_do_servico.sql`)
A equipe **sempre recebe na hora do serviço**, mas às vezes só marca como pago/concluído no dia seguinte. Antes, o dia era o da marcação, então o fechamento do dia do serviço ficava incompleto (caso real de 05/12: 1 serviço marcado no dia e 3, R$ 903, marcados na manhã seguinte, que caíam em 06/12). Regra atual:
- **Qualquer serviço** (estofados, faxina, apartamento) marcado como pago **até 7 dias depois** do serviço conta no **dia do serviço**.
- **Pagamento antecipado** (marcado antes do serviço) e marcação com **mais de 7 dias** de atraso ficam no dia da marcação.
- A data real da marcação (`recebido_em`) continua guardada; o diálogo de fechamento mostra "Marcado como pago em dd/mm" nos itens alocados a outro dia. O corte do início da distribuição continua sendo a data da marcação. Reversão: `metas_recebimentos_dia_rollback.sql`.

## Pular caixinha (migração `20261209120000_metas_pular_caixinha.sql`, reversão `metas_pular_caixinha_rollback.sql`)

**Ativação:** migração aplicada no projeto do painel (`qunaqtxadifmwbmycqum`) em 09/12/2026 pelo SQL Editor; `metas_caixinha_referencia` conferida. Falta publicar o frontend.

No diálogo de fechamento diário há o botão **Pular caixinha** (também no detalhe de um dia do calendário, quando a distribuição está ativa). Serve para registrar que, num dia específico, **não** vai ter depósito na meta, e por quê.

- **Registro:** uma linha em `metas_financeiras_movimentacoes` com `tipo = 'pulo'`, `valor = 0`, a data do dia pulado e o **motivo (obrigatório, 3 a 300 caracteres)** em `observacao`. Restrições no banco: pulo sempre com valor 0, com motivo, sem `fechamento_id` e no máximo **um por dia** em cada meta; depósito e retirada continuam exigindo valor > 0.
- **Função** `metas_pular_caixinha(meta, data, motivo, chave)` (SECURITY INVOKER): valida motivo, dia não futuro, dentro do prazo da meta e ainda não pulado. A chave de idempotência evita duplicar num toque repetido.
- **Efeito no cálculo:** não soma nada ao guardado. O dia sai do "pendente de transferência" (não cobra mais) e o lembrete das 19h não aparece se hoje foi pulado. No calendário o dia aparece tracejado, como "Caixinha pulada", em vez de vermelho; se houver depósito no mesmo dia, vale o depósito. O plano (meta média, data final, atraso/adiantamento) não muda: pular não perdoa o valor, só registra o motivo.
- **Referência** `metas_caixinha_referencia(data)`: quanto seria depositado no dia = **50% do valor dos serviços da agenda** naquele dia (atendimentos agendados, confirmados ou concluídos, com valor e não excluídos; ignora provisórios e cancelados e não olha o pagamento). Só aparece na tela, nada é gravado.
- **Histórico da meta:** bloco "Dias pulados" com todos os dias e motivos. Para corrigir, exclua o pulo ali e pule de novo.
- Testes: `node --test tests/metas-core.test.cjs tests/metas-distribuicao.test.cjs supabase/testes/metas-pular-caixinha.test.mjs` (o último precisa de `npm i @electric-sql/pglite`).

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

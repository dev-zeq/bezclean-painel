import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AcaoInvalida } from "../supabase/functions/assistente-bez/acoes.mjs";
import { FERRAMENTAS, NIVEIS, ferramentasPermitidas, permissoes, promptSistema } from "../supabase/functions/assistente-bez/ferramentas.mjs";
import { filtrarMetas, montarDeposito, resumoMetas } from "../supabase/functions/assistente-bez/metas.mjs";

const agora = Date.parse("2026-12-03T15:00:00-03:00"); // quinta, dia 3 da meta
const camera = { id: "m1", nome: "Projeto Câmera 2027", status: "ativa", valor_total: 35000, meta_diaria: 350, saldo_inicial: 0, data_inicio: "2026-12-01", data_fim: "2027-03-10", dias_semana: [0, 1, 2, 3, 4, 5, 6] };
const mov = (data, valor, tipo = "deposito") => ({ meta_id: "m1", tipo, data, valor });

test("a cópia do cálculo usada pelo Assistente é idêntica à do painel", () => {
  const painel = readFileSync(new URL("../assets/js/metas-core.js", import.meta.url), "utf8");
  const funcao = readFileSync(new URL("../supabase/functions/assistente-bez/metas-core.mjs", import.meta.url), "utf8");
  assert.equal(funcao, painel, "copie assets/js/metas-core.js para supabase/functions/assistente-bez/metas-core.mjs");
});

test("resumo para o modelo traz números reais em reais, sem inventar", () => {
  const r = resumoMetas([camera], [mov("2026-12-01", 350), mov("2026-12-02", 500), mov("2026-12-03", 100)], agora);
  const m = r.metas[0];
  assert.equal(m.guardado, 950);
  assert.equal(m.falta, 34050);
  assert.equal(m.guardado_hoje, 100);
  assert.equal(m.falta_para_meta_de_hoje, 250);
  assert.equal(m.previsto_ate_hoje, 1050);
  assert.equal(m.diferenca_para_o_planejado, -100);
  assert.equal(m.situacao_no_plano, "atrasado");
  assert.equal(m.guardado_nesta_semana_seg_a_dom, 950);
  assert.equal(m.dias_restantes, 98);
  assert.equal(m.valor_por_dia_para_fechar_no_prazo, 347.45); // 34.050 / 98, arredondado para cima
  assert.equal(m.ultimas_movimentacoes[0].data, "03/12/2026");
  assert.equal(r.hoje, "03/12/2026");
});

test("sem metas devolve aviso claro; arquivadas ficam de fora", () => {
  assert.equal(resumoMetas([], [], agora).metas.length, 0);
  assert.equal(resumoMetas([{ ...camera, status: "arquivada" }], [], agora).metas.length, 0);
});

test("filtrarMetas acha pelo nome parcial e sem acento", () => {
  assert.equal(filtrarMetas([camera], "camera").length, 1);
  assert.equal(filtrarMetas([camera], "câmera 2027").length, 1);
  assert.equal(filtrarMetas([camera], "viagem").length, 0);
  assert.equal(filtrarMetas([camera], "").length, 1);
});

test("depósito: monta cartão sem gravar, com chave própria", () => {
  const a = montarDeposito([camera], { valor: 350 }, agora);
  assert.equal(a.tipo, "meta_deposito");
  assert.equal(a.payload.valor, 350);
  assert.equal(a.payload.data, "2026-12-03");
  assert.equal(a.payload.tipo, "deposito");
  assert.equal(a.payload.meta_id, "m1");
  assert.match(a.confirmar, /Guardar/);
  assert.match(a.payload.chave_idempotencia, /^[0-9a-f-]{36}$/);
  const b = montarDeposito([camera], { valor: 350 }, agora);
  assert.notEqual(a.payload.chave_idempotencia, b.payload.chave_idempotencia);
});

test("depósito: retirada, data passada e observação", () => {
  const c = montarDeposito([camera], { valor: 100, tipo: "retirada", data: "2026-12-02", observacao: "  emergência  " }, agora);
  assert.equal(c.payload.tipo, "retirada");
  assert.equal(c.payload.observacao, "emergência");
  assert.ok(c.avisos.some(x => /Retirada/.test(x)) && c.avisos.some(x => /não é hoje/.test(x)));
});

test("depósito: valor, data e meta inválidos viram pergunta ao usuário", () => {
  const erro = args => assert.throws(() => montarDeposito([camera], args, agora), AcaoInvalida);
  erro({ valor: 0 }); erro({ valor: -5 }); erro({ valor: "abc" }); erro({});
  erro({ valor: 10, data: "2026-12-04" });      // futuro
  erro({ valor: 10, data: "2026-11-30" });      // antes do início
  erro({ valor: 10, data: "31/12/2026" });
  erro({ valor: 10, meta: "viagem" });
  assert.throws(() => montarDeposito([], { valor: 10 }, agora), /não há meta/i);
  assert.throws(() => montarDeposito([{ ...camera, status: "pausada" }], { valor: 10 }, agora), /não está ativa/);
  assert.throws(() => montarDeposito([camera, { ...camera, id: "m2", nome: "Viagem" }], { valor: 10 }, agora), /Qual meta/);
  assert.equal(montarDeposito([camera, { ...camera, id: "m2", nome: "Viagem" }], { valor: 10, meta: "viagem" }, agora).payload.meta_id, "m2");
});

test("permissões: consultar libera a consulta e agir libera o depósito", () => {
  const nomes = perm => ferramentasPermitidas(permissoes({ assistente: perm })).map(f => f.function.name);
  assert.ok(nomes({}).includes("metas_financeiras") && nomes({}).includes("propor_deposito"));
  assert.ok(!nomes({ consultar: false }).includes("metas_financeiras"));
  assert.ok(!nomes({ agir: false }).includes("propor_deposito"));
  assert.ok(NIVEIS.consultar.includes("metas_financeiras") && NIVEIS.agir.includes("propor_deposito"));
  assert.ok(FERRAMENTAS.every(f => f.function.parameters.additionalProperties === false));
  assert.match(promptSistema(new Date(agora)), /Metas financeiras/);
});

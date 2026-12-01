// Metas Financeiras no Assistente Bez (lógica pura, testada em Node).
// Os números vêm do MetasCore, o mesmo módulo do painel (metas-core.mjs é uma cópia idêntica de
// assets/js/metas-core.js; um teste confere). Nada aqui grava: o cartão só grava no navegador, após confirmar.

import "./metas-core.mjs";
import { AcaoInvalida } from "./acoes.mjs";

const M = globalThis.MetasCore;
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const reais = c => Math.round(c) / 100;
const falha = msg => { throw new AcaoInvalida(msg); };
const semAcento = v => String(v || "").normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
const texto = (v, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "") || null;

/** Metas que casam com o nome dito ("câmera" acha "Projeto Câmera 2027"). Sem nome, todas. */
export function filtrarMetas(metas, nome) {
  const lista = (metas || []).filter(m => m.status !== "arquivada");
  const quer = semAcento(nome);
  if (!quer) return lista;
  return lista.filter(m => semAcento(m.nome).includes(quer) || quer.includes(semAcento(m.nome)));
}

const SITUACAO = d => (d === 0 ? "em dia" : d > 0 ? "adiantado" : "atrasado");

/** Resumo em reais para o modelo responder sem inventar nada. */
export function resumoMetas(metas, movimentacoes, agoraMs = Date.now()) {
  const dia = M.hoje(new Date(agoraMs));
  const lista = (metas || []).filter(m => m.status !== "arquivada").map(m => {
    const movs = (movimentacoes || []).filter(x => x.meta_id === m.id);
    const r = M.resumo(m, movs, dia);
    return {
      id: m.id, nome: m.nome, situacao_meta: m.status,
      valor_total: reais(r.valorTotal), guardado: reais(r.acumulado), falta: reais(r.restante),
      percentual_concluido: Math.round(r.percentual * 10) / 10,
      meta_diaria: reais(r.metaDiaria), meta_semanal: reais(r.metaSemanal), meta_mensal: reais(r.metaMensal),
      guardado_hoje: reais(r.guardadoHoje), falta_para_meta_de_hoje: reais(r.faltaHoje),
      meta_de_hoje_atingida: r.metaDeHojeAtingida, guardado_nesta_semana_seg_a_dom: reais(r.guardadoNaSemana),
      previsto_ate_hoje: reais(r.planejado),
      diferenca_para_o_planejado: reais(r.diferenca), situacao_no_plano: SITUACAO(r.diferenca),
      media_diaria_guardada: reais(r.mediaDiaria),
      valor_por_dia_para_fechar_no_prazo: reais(r.necessarioPorDia),
      dias_restantes: r.diasRestantes, prazo_final: M.mostrarData(m.data_fim), inicio: M.mostrarData(m.data_inicio),
      previsao_de_conclusao_no_ritmo_atual: r.concluida ? "meta atingida" : r.previsaoConclusao ? M.mostrarData(r.previsaoConclusao) : "sem previsão (nada guardado ainda)",
      dias_de_atraso_previstos: r.atrasoPrevisto || 0,
      ultimas_movimentacoes: movs.slice().sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0)).slice(0, 5)
        .map(x => ({ tipo: x.tipo, valor: Number(x.valor), data: M.mostrarData(x.data), observacao: x.observacao || null }))
    };
  });
  if (!lista.length) return { metas: [], observacao: "Nenhuma meta financeira encontrada." };
  return { metas: lista, hoje: M.mostrarData(dia) };
}

/** Cartão para registrar depósito/retirada. Exige uma meta ativa e, havendo mais de uma, que o nome a identifique. */
export function montarDeposito(metas, args, agoraMs = Date.now()) {
  const dia = M.hoje(new Date(agoraMs));
  const valor = Number(args?.valor);
  if (!Number.isFinite(valor) || valor <= 0) falha("Qual o valor? Informe um valor maior que zero.");
  if (valor > 9999999) falha("Valor alto demais para registrar.");
  const tipo = args?.tipo === "retirada" ? "retirada" : "deposito";
  const data = args?.data == null || args.data === "" ? dia : args.data;
  if (!M.dataValida(data)) falha("Data inválida (use AAAA-MM-DD).");
  if (data > dia) falha("Não dá para registrar em data futura.");

  const candidatas = filtrarMetas(metas, args?.meta);
  const ativas = candidatas.filter(m => m.status === "ativa");
  if (!candidatas.length) falha(args?.meta ? "Não encontrei meta com esse nome." : "Não há meta financeira cadastrada.");
  if (!ativas.length) falha("A meta " + candidatas[0].nome + " não está ativa (" + candidatas[0].status + "). Reative no painel para registrar.");
  if (ativas.length > 1) falha("Qual meta? " + ativas.map(m => m.nome).join(" ou "));
  const meta = ativas[0];
  if (data < meta.data_inicio) falha("Esta data é anterior ao início da meta (" + M.mostrarData(meta.data_inicio) + ").");

  const centavos = M.centavos(valor);
  const avisos = [];
  if (tipo === "retirada") avisos.push("Retirada reduz o valor guardado na meta.");
  if (data !== dia) avisos.push("A data não é hoje: " + M.mostrarData(data) + ".");
  return {
    tipo: "meta_deposito",
    titulo: tipo === "retirada" ? "Retirar da meta" : "Guardar na meta",
    linhas: [
      ["Meta", meta.nome],
      ["Operação", tipo === "retirada" ? "Retirada" : "Depósito (dinheiro separado)"],
      ["Valor", moeda.format(reais(centavos))],
      ["Data", M.mostrarData(data)],
      ...(texto(args?.observacao) ? [["Observação", texto(args.observacao)]] : [])
    ],
    avisos,
    confirmar: (tipo === "retirada" ? "Retirar " : "Guardar ") + moeda.format(reais(centavos)),
    payload: {
      meta_id: meta.id, meta_nome: meta.nome, tipo, valor: reais(centavos), data, observacao: texto(args?.observacao),
      chave_idempotencia: globalThis.crypto.randomUUID()
    }
  };
}

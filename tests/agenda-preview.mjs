import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { createAssistantHandler } from "../supabase/functions/assistente-bez/index.ts";

const repo = resolve(import.meta.dirname, "..");
const host = "127.0.0.1";
const port = Number(process.env.BEZ_PREVIEW_PORT || 8126);
const origin = "http://" + host + ":" + port;
const owner = "00000000-0000-4000-8000-000000000001";
const dateKey = date => new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(date);
const today = dateKey(new Date());
const tomorrow = dateKey(new Date(Date.now() + 86400000));
const slot = (day, time) => new Date(day + "T" + time + ":00-03:00").toISOString();
const client = { id: "30000000-0000-4000-8000-0000000000a1", nome: "Cliente de teste", telefone: "47999990000", cidade: "Itapema", bairro: "Centro" };
const apartment = { id: "apartamento-teste", nome: "Apartamento de teste", edificio: "Edifício de teste", ativo: true, airbnb: true };
const created = (id, day, start, end, extra = {}) => ({
  id, inicio_em: slot(day, start), fim_em: slot(day, end), descricao_servico: "Limpeza de teste",
  status: "confirmado", status_pagamento: "pendente", valor: 180, tipo: "faxina", cliente_id: client.id, ...extra
});
const shift = days => dateKey(new Date(Date.now() + days * 86400000));
const metaCamera = {
  id: "10000000-0000-4000-8000-0000000000c1", owner_id: owner, nome: "Projeto Câmera 2027", descricao: "Equipamento de vídeo para 2027.",
  valor_total: 35000, meta_diaria: 350, saldo_inicial: 0, data_inicio: "2026-12-01", data_fim: "2027-03-10",
  dias_semana: [0, 1, 2, 3, 4, 5, 6], status: "ativa", concluida_em: null, created_at: "2026-11-30T12:00:00Z", updated_at: "2026-11-30T12:00:00Z"
};
const metaViagem = {
  id: "10000000-0000-4000-8000-0000000000c2", owner_id: owner, nome: "Viagem (teste)", descricao: null,
  valor_total: 8000, meta_diaria: 100, saldo_inicial: 200, data_inicio: shift(-20), data_fim: shift(60),
  dias_semana: [0, 1, 2, 3, 4, 5, 6], status: "ativa", concluida_em: null, created_at: "2026-11-30T12:30:00Z", updated_at: "2026-11-30T12:30:00Z"
};
const viagemPorDia = [100, 100, 60, 0, 250, 100, 100, 0, 0, 100, 100, 100, 150, 100, 40, 100, 100, 0, 100, 100, 60];
const lembretesPadrao = id => [["manha", "07:00:00", null], ["noite", "19:00:00", null], ["resumo_semanal", "19:30:00", 0]]
  .map(([tipo, hora, dia]) => ({ id: randomUUID(), owner_id: owner, meta_id: id, tipo, hora, dia_semana: dia, ativo: true }));
const metasSeed = {
  metas_financeiras: [metaCamera, metaViagem],
  metas_financeiras_movimentacoes: [
    ...viagemPorDia.flatMap((valor, i) => valor ? [{ id: randomUUID(), owner_id: owner, meta_id: metaViagem.id, tipo: "deposito", valor, data: shift(i - 20), observacao: i === 4 ? "Serviço grande" : null, created_at: shift(i - 20) + "T20:00:00Z" }] : []),
    { id: randomUUID(), owner_id: owner, meta_id: metaViagem.id, tipo: "retirada", valor: 30, data: shift(-5), observacao: "Gasolina", created_at: shift(-5) + "T21:00:00Z" }
  ],
  metas_financeiras_itens: [
    { id: randomUUID(), owner_id: owner, meta_id: metaCamera.id, nome: "Sony A7S III", preco_estimado: 0, preco_efetivo: null, link: null, status: "pendente", ordem: 0 },
    { id: randomUUID(), owner_id: owner, meta_id: metaCamera.id, nome: "Filtro ND", preco_estimado: 800, preco_efetivo: 750, link: "https://exemplo.com/nd", status: "comprado", ordem: 1 }
  ],
  metas_financeiras_lembretes: [...lembretesPadrao(metaCamera.id), ...lembretesPadrao(metaViagem.id)]
};

const pago = (valor, daysAgo, extra = {}) => ({
  id: randomUUID(), tipo: "faxina", status: "concluido", status_pagamento: "pago", valor, cliente_id: client.id,
  inicio_em: slotAt(daysAgo, "09:00"), fim_em: slotAt(daysAgo, "10:00"), descricao_servico: "Serviço pago de teste",
  pago_em: slotAt(daysAgo, "11:00"), excluido_em: null, ...extra
});
function slotAt(daysAgo, time) { return new Date(shift(-daysAgo) + "T" + time + ":00-03:00").toISOString(); }
const distSeed = {
  metas_financeiras_distribuicao: [{ id: randomUUID(), owner_id: owner, meta_id: metaCamera.id, ativa: true, pct_despesas: 35, pct_meta: 65, inicio: shift(-3), created_at: "2026-11-30T12:00:00Z", updated_at: "2026-11-30T12:00:00Z" }],
  metas_financeiras_fechamentos: [], metas_financeiras_recebimentos: [], metas_financeiras_reserva: []
};
const receitasSeed = [
  pago(1000, 0), pago(400, 0, { descricao_servico: "Colchão" }),                       // hoje: contam
  pago(600, 1, { descricao_servico: "Faxina de ontem" }),                              // ontem: dia anterior em aberto
  pago(300, 0, { status_pagamento: "parcial", pago_em: null, descricao_servico: "Parcial" }),   // não conta
  pago(250, 0, { status_pagamento: "pendente", pago_em: null, status: "agendado" }),   // não conta
  pago(90, 0, { status: "cancelado" })                                                 // não conta
];
const records = {
  agendamentos: [
    created("atendimento-teste", today, "09:00", "10:30"),
    created("apartamento-reserva", tomorrow, "11:30", "13:00", { tipo: "apartamento", apartamento_id: apartment.id, cliente_id: null }),
    created("cancelado-teste", today, "16:00", "17:00", { status: "cancelado" }),
    created("lixeira-teste", today, "17:00", "18:00", { excluido_em: slot(today, "18:00") }),
    created("1b4e28ba-2fa1-41d2-883f-0016d3cca427", today, "07:00", "08:00", { tipo: "estofados", descricao_servico: "Sofá de teste" }),
    // Cidades variadas na semana, para ver as etiquetas de rota
    created("rota-bc", shift(1), "08:00", "10:00", { tipo: "estofados", descricao_servico: "Sofá 3 lugares", endereco: "Av. Atlântica, 100 - Centro, Balneário Camboriú", valor: 320 }),
    created("rota-bc-2", shift(1), "14:00", "16:00", { tipo: "estofados", descricao_servico: "Colchão casal", endereco: "Rua 2500, 80, BC", valor: 250 }),
    created("rota-itajai", shift(2), "09:00", "11:00", { tipo: "faxina", endereco: "Rua Hercílio Luz, 50 - Itajaí", valor: 280 }),
    created("rota-sem", shift(2), "14:00", "15:30", { tipo: "estofados", descricao_servico: "Poltrona", endereco: "Rua das Flores, 12", cliente_id: null, valor: 150 }),
    created("rota-camboriu", shift(3), "10:00", "12:00", { tipo: "estofados", descricao_servico: "Sofá retrátil", cidade: "Camboriú", valor: 380 })
  ],
  bloqueios_agenda: [{ id: "bloqueio-teste", inicio_em: slot(today, "14:00"), fim_em: slot(today, "15:00"), motivo: "Compromisso de teste" }],
  clientes: [client], apartamentos: [apartment], agendamento_itens: [],
  catalogo_precos: [
    { id: "servico-teste", nome: "Sofá de teste", valor: 120, categoria: "sofa", tipo: "base", ativo: true },
    { id: "sofa-3-lugares", nome: "Sofá 3 lugares", valor: 199, categoria: "sofa", tipo: "base", ativo: true },
    { id: "cadeira-teste", nome: "Cadeira", valor: 30, categoria: "cadeiras", tipo: "base", ativo: true },
    { id: "colchao-casal", nome: "Colchão casal", valor: 160, categoria: "colchao", tipo: "base", ativo: true },
    { id: "poltrona-teste", nome: "Poltrona de teste", valor: 80, categoria: "poltrona", tipo: "base", ativo: true }
  ],
  orcamentos: [{ id: "6f1c2a8e-3b4d-4e5f-9a0b-1c2d3e4f5a6b", cliente_id: client.id, status: "enviado", valor_total: 180, endereco: "Rua de teste, 1", observacoes: null, agendamento_id: null, campanha_cliente_id: null, excluido_em: null, created_at: new Date(Date.now() - 5 * 86400000).toISOString() }],
  orcamento_itens: [{ id: "item-orcamento-teste", orcamento_id: "6f1c2a8e-3b4d-4e5f-9a0b-1c2d3e4f5a6b", catalogo_preco_id: "servico-teste", nome: "Sofá de teste", quantidade: 1, valor_unitario: 120, valor_total: 120, valor_original: null }, { id: "item-orcamento-teste-2", orcamento_id: "6f1c2a8e-3b4d-4e5f-9a0b-1c2d3e4f5a6b", catalogo_preco_id: "cadeira-teste", nome: "Cadeira", quantidade: 2, valor_unitario: 30, valor_total: 60, valor_original: null }],
  modelos_mensagem: [], campanhas: [], campanha_clientes: [], campanha_contatos: [],
  promocao_precos: [], catalogo_regras: [],
  ...metasSeed, ...distSeed
};
records.agendamentos.push(...receitasSeed);
const receipts = new Map();

const to64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "teste@example.test", app_metadata: {}, user_metadata: {} };
const expires = Math.floor(Date.now() / 1000) + 86400;
const token = [to64({ alg: "HS256", typ: "JWT" }), to64({ sub: owner, role: "authenticated", exp: expires }), "c2ltdWxhZG8"].join(".");
const session = { access_token: token, refresh_token: "preview-refresh", expires_at: expires, expires_in: 86400, token_type: "bearer", user };
let quotaDay = today, quotaMinute = 0, dayUses = 0, minuteUses = 0;

const likeMatch = (actual, pattern) => new RegExp("^" + pattern.split("*").map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i").test(String(actual ?? ""));
// Grupos simples do PostgREST: or=(a.op.v,b.op.v) e and=(a.op.v,b.op.v).
const group = value => value.slice(1, -1).split(",").map(part => { const [key, ...rest] = part.split("."); return [key, rest.join(".")]; });

function matches(row, query) {
  return [...query].every(([key, term]) => {
    if (key === "or") return group(term).some(pair => matches(row, [pair]));
    if (key === "and") return group(term).every(pair => matches(row, [pair]));
    const [op, value] = term.split(/\.(.*)/s);
    if (op === "ilike") return likeMatch(row[key], value);
    if (op === "gte") return Date.parse(row[key]) >= Date.parse(value);
    if (op === "eq") return String(row[key]) === value;
    if (op === "neq") return String(row[key]) !== value;
    if (op === "lt") return Date.parse(row[key]) < Date.parse(value);
    if (op === "gt") return Date.parse(row[key]) > Date.parse(value);
    if (op === "is") return row[key] == null;
    if (op === "not") return row[key] != null;
    if (op === "in") return value.slice(1, -1).split(",").includes(String(row[key]));
    return true;
  });
}

function enrich(table, row) {
  if (table === "orcamentos") return { ...row,
    clientes: records.clientes.find(c => c.id === row.cliente_id) || null,
    orcamento_itens: records.orcamento_itens.filter(item => item.orcamento_id === row.id)
  };
  if (table !== "agendamentos") return row;
  return { ...row,
    clientes: records.clientes.find(c => c.id === row.cliente_id) || null,
    apartamentos: records.apartamentos.find(a => a.id === row.apartamento_id) || null,
    agendamento_itens: records.agendamento_itens.filter(item => item.agendamento_id === row.id)
  };
}

const reserved = createAssistantHandler(
  { base: origin, publishable: "sb_publishable_preview", quotaKey: "sb_secret_preview", deepseekKey: "preview-only", origins: [origin] },
  (url, options) => {
    if (url.startsWith(origin + "/")) return fetch(url, options);
    if (url.startsWith("https://api.deepseek.com/v1/tools/asr")) {
      return Response.json({
        request_id: "preview-asr",
        text: "Agenda amanhã às 14 horas sofá 3 lugares e 2 cadeiras para Maria Souza na Rua 230, 120, Meia Praia",
        duration_ms: 4200
      });
    }
    const messages = JSON.parse(options.body).messages;
    const last = messages.at(-1);
    const say = content => Response.json({ choices: [{ message: { role: "assistant", content } }] });
    const use = (name, args) => Response.json({ choices: [{ message: { role: "assistant", content: "", tool_calls: [{ id: "preview-" + name, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] });
    if (last.role === "tool") {
      const result = JSON.parse(last.content);
      if (result.erro) return say("Não consegui: " + result.erro);
      if (last.tool_call_id === "preview-propor_agendamento") return say("Montei o cartão do agendamento. Confira e toque em Confirmar e agendar.");
      if (last.tool_call_id === "preview-horarios_livres") {
        return say(Object.entries(result.livres_por_dia).map(([day, slots]) => day.split("-").reverse().join("/") + ": " + (slots.join(", ") || "sem janelas")).join("\n"));
      }
      if (last.tool_call_id === "preview-ver_agenda") return say("Encontrei " + result.atendimentos.length + " atendimento(s) e " + result.bloqueios.length + " bloqueio(s). Toque para abrir.");
      const asked = [...messages].reverse().find(m => m.role === "user")?.content?.toLowerCase() || "";
      if (last.tool_call_id === "preview-buscar_clientes" && /altere|mude|arquive|restaure/.test(asked)) {
        const found = result.clientes[0];
        if (!found) return say("Não encontrei esse cliente.");
        const next = /arquive|restaure/.test(asked)
          ? ["propor_arquivar_cliente", { cliente_id: found.id, arquivar: !/restaure/.test(asked) }]
          : ["propor_cliente", { cliente_id: found.id, telefone: "47 98888-7777", bairro: "Meia Praia" }];
        return use(...next);
      }
      if (last.tool_call_id === "preview-buscar_clientes") {
        const found = result.clientes[0];
        if (!found) return say("Não encontrei esse cliente.");
        return Response.json({ choices: [{ message: { role: "assistant", content: "", tool_calls: [{ id: "preview-link_whatsapp", type: "function", function: { name: "link_whatsapp", arguments: JSON.stringify({ telefone: found.telefone, nome: found.nome, mensagem: "Olá, " + found.nome + "! Tudo bem? Passando para lembrar do seu atendimento." }) } }] } }] });
      }
      if (last.tool_call_id === "preview-link_whatsapp") return say("Escrevi a mensagem. Toque no botão para abrir o WhatsApp e enviar.");
      if (last.tool_call_id === "preview-metas_financeiras") return say(result.metas.map(m => m.nome + ": guardado R$ " + m.guardado + " de R$ " + m.valor_total + " (" + m.percentual_concluido + "%). Você está " + m.situacao_no_plano + ". Para fechar no prazo: R$ " + m.valor_por_dia_para_fechar_no_prazo + " por dia.").join("\n") || "Nenhuma meta.");
      if (last.tool_call_id.startsWith("preview-propor_")) return say("Montei o cartão. Confira e toque em confirmar.");
      return say("Pronto.");
    }
    const rawQuestion = last.content;
    const question = rawQuestion.toLowerCase();
    const date = question.includes("amanhã") || question.includes("amanha") ? tomorrow : today;

    if (/cadastr/.test(question) && /cliente/.test(question)) return use("propor_cliente", { nome: "Joana Prado", telefone: "47 91234-5678", cidade: "Itapema", bairro: "Centro" });
    if (/altere|mude|arquive|restaure/.test(question)) return use("buscar_clientes", { termo: "Cliente de teste", incluir_arquivados: /restaure/.test(question) });
    if (/guardei|registre|guardar/.test(question)) return use("propor_deposito", { valor: Number((question.match(/r\$\s*(\d+(?:[.,]\d+)?)/) || [])[1]?.replace(",", ".")) || 350, meta: /c[aâ]mera/.test(question) ? "câmera" : "" });
    if (/meta|falta|atrasad|guardar por dia|nesta semana/.test(question)) return use("metas_financeiras", { meta: /c[aâ]mera/.test(question) ? "câmera" : "" });
    if (/bloque/.test(question)) return use("propor_bloqueio", { data: date, hora_inicio: "10:00", hora_fim: "12:00", motivo: "Compromisso" });
    if (/conclu/.test(question)) return use("propor_concluir", { agendamento_id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", pedir_avaliacao: /avalia/.test(question) });
    if (/agendar o or[cç]amento/.test(question)) return use("propor_agendar_orcamento", { orcamento_id: "6f1c2a8e-3b4d-4e5f-9a0b-1c2d3e4f5a6b", data: tomorrow, hora_inicio: "15:00" });
    if (/or[cç]amento para/.test(question)) return use("propor_orcamento", { cliente_nome: "Cliente de teste", itens: [{ nome: "Sofá de teste", quantidade: 1 }, { nome: "Cadeira", quantidade: 2 }] });
    const isBooking = /\b(agendar|marcar|agenda)\b/.test(question) && (
      /\bpara\b/.test(question) ||
      /(sof[aá]|cadeira|colch[aã]o|poltrona|faxina|tapete|apartamento|apto)/i.test(question)
    );
    if (isBooking) {
      const timeMatch = rawQuestion.match(/(?:às|as)\s*(\d{1,2})(?::(\d{2})|\s*h(?:oras?)?(?:\s*(\d{2}))?)?/i);
      const hora_inicio = timeMatch
        ? String(Number(timeMatch[1])).padStart(2, "0") + ":" + String(Number(timeMatch[2] || timeMatch[3] || 0)).padStart(2, "0")
        : "14:00";
      const clientMatch = rawQuestion.match(/\bpara\s+([A-Za-zÀ-ÿ]+(?:\s+(?!\b(?:na|no|em|rua|av|às|as)\b)[A-Za-zÀ-ÿ]+){0,3})(?=\s+(?:na|no|em|rua|av|às|as|,)|$)/i);
      const addrMatch = rawQuestion.match(/\b(?:na|no)\s+(.+)$/i);
      const itens = [];
      if (/sof[aá]\s*(?:de\s*)?(2|dois)\s*(?:m[oó]dulos?|modos?|lugares?)?/i.test(question)) itens.push({ nome: "Sofá 2 módulos", quantidade: 1, valor_unitario: null });
      else if (/sof[aá]\s*(?:de\s*)?3/i.test(question)) itens.push({ nome: "Sofá 3 módulos", quantidade: 1, valor_unitario: null });
      else if (/sof[aá]/i.test(question)) itens.push({ nome: "Sofá de teste", quantidade: 1, valor_unitario: null });
      const chairsMatch = question.match(/(\d+)\s+cadeiras?/i);
      if (chairsMatch) itens.push({ nome: "Cadeira", quantidade: Number(chairsMatch[1]), valor_unitario: null });
      else if (/cadeira/i.test(question)) itens.push({ nome: "Cadeira", quantidade: 1, valor_unitario: null });
      if (/colch[aã]o/i.test(question)) itens.push({ nome: "Colchão casal", quantidade: 1, valor_unitario: null });
      if (/tapete/i.test(question)) itens.push({ nome: "Tapete persa grande", quantidade: 1, valor_unitario: null });
      return use("propor_agendamento", {
        tipo: question.includes("faxina") ? "faxina" : "estofados",
        data: date,
        hora_inicio,
        cliente_nome: clientMatch ? clientMatch[1].trim() : "Maria Souza",
        endereco: addrMatch ? addrMatch[1].trim() : null,
        itens,
        status: /provis[oó]rio/.test(question) ? "provisorio" : "confirmado"
      });
    }

    if (/mensagem|whats|lembr/.test(question)) return use("buscar_clientes", { termo: "Cliente de teste" });
    const place = question.includes("itapema") || question.includes("centro");
    if (place) return use("ver_agenda", { inicio: date, fim: date, cidade: question.includes("itapema") ? "Itapema" : null, bairro: question.includes("centro") ? "Centro" : null });
    if (/livre|dispon/.test(question)) return use("horarios_livres", { inicio: date, fim: date });
    if (/hoje|amanhã/.test(question)) return use("ver_agenda", { inicio: date, fim: date });
    return say("Posso consultar agenda, horários livres, clientes, orçamentos e faturamento, escrever mensagens de WhatsApp e montar agendamentos.");
  }
);


// Simulação das funções SQL da distribuição (a versão real está na migração e é testada em Postgres local).
const erroSql = (code, message) => Response.json({ code, message }, { status: 400 });
const diaSP = iso => dateKey(new Date(iso));
function abertosDaMeta(metaId) {
  const cfg = records.metas_financeiras_distribuicao.find(d => d.meta_id === metaId && d.ativa);
  if (!cfg) return [];
  const usados = new Set(records.metas_financeiras_recebimentos.map(r => r.agendamento_id));
  return records.agendamentos
    .filter(a => a.status_pagamento === "pago" && a.status !== "cancelado" && !a.excluido_em && a.valor > 0 && a.pago_em && !usados.has(a.id) && diaSP(a.pago_em) >= cfg.inicio)
    .map(a => {   // mesma regra da migração: serviço marcado como pago até 7 dias depois conta no dia do serviço
      const pagoDia = diaSP(a.pago_em), servicoDia = diaSP(a.inicio_em), atraso = Math.round((Date.parse(pagoDia) - Date.parse(servicoDia)) / 86400000);
      const dia = atraso > 0 && atraso <= 7 ? servicoDia : pagoDia;
      return { agendamento_id: a.id, valor: a.valor, recebido_em: a.pago_em, dia, servico_dia: servicoDia, descricao: a.descricao_servico, nome: records.clientes.find(c => c.id === a.cliente_id)?.nome || null, tipo: a.tipo };
    })
    .sort((x, y) => x.recebido_em.localeCompare(y.recebido_em));
}
const cent = n => Math.round(Number(n) * 100) / 100;
// Mesma regra de metas_caixinha_referencia: 50% dos serviços do dia (agendados, confirmados, concluídos).
function referenciaCaixinha(dia) {
  const lista = records.agendamentos.filter(x => diaSP(x.inicio_em) === dia && ["agendado", "confirmado", "concluido"].includes(x.status) && !x.excluido_em && x.valor > 0);
  const servicos = cent(lista.reduce((t, x) => t + Number(x.valor), 0));
  return { data: dia, servicos, qtd: lista.length, referencia: cent(Math.round(servicos * 50) / 100) };
}
function metasRpc(nome, a) {
  const hoje = dateKey(new Date());
  if (nome === "metas_recebimentos_abertos") return Response.json(abertosDaMeta(a.p_meta_id));
  if (nome === "metas_fechar_dia") {
    const cfg = records.metas_financeiras_distribuicao.find(d => d.meta_id === a.p_meta_id && d.ativa);
    if (!cfg) return erroSql("P0001", "A distribuição automática não está ativa nesta meta.");
    if (a.p_data > hoje) return erroSql("22023", "Não dá para fechar um dia futuro.");
    const lista = abertosDaMeta(a.p_meta_id).filter(x => x.dia === a.p_data);
    if (!lista.length) return erroSql("P0002", "Nenhum recebimento novo para fechar neste dia.");
    const total = cent(lista.reduce((s, x) => s + x.valor, 0)), desp = cent(Math.round(total * cfg.pct_despesas) / 100), cam = cent(total - desp);
    const f = { id: randomUUID(), owner_id: owner, meta_id: a.p_meta_id, data: a.p_data, total_recebido: total, pct_despesas: cfg.pct_despesas, pct_meta: cfg.pct_meta, valor_despesas: desp, valor_meta: cam, qtd_recebimentos: lista.length, created_at: new Date().toISOString() };
    records.metas_financeiras_fechamentos.push(f);
    lista.forEach(x => records.metas_financeiras_recebimentos.push({ id: randomUUID(), owner_id: owner, fechamento_id: f.id, agendamento_id: x.agendamento_id, valor: x.valor, recebido_em: x.recebido_em, dia: x.dia, descricao: x.descricao, nome: x.nome }));
    if (desp > 0) records.metas_financeiras_reserva.push({ id: randomUUID(), owner_id: owner, meta_id: a.p_meta_id, tipo: "credito", origem: "fechamento", valor: desp, data: a.p_data, observacao: "Fechamento", fechamento_id: f.id, created_at: new Date().toISOString() });
    let transferido = 0;
    if (a.p_transferir && cam > 0) { records.metas_financeiras_movimentacoes.push({ id: randomUUID(), owner_id: owner, meta_id: a.p_meta_id, tipo: "deposito", valor: cam, data: hoje, observacao: "Fechamento", chave_idempotencia: a.p_chave, fechamento_id: f.id, created_at: new Date().toISOString() }); transferido = cam; }
    return Response.json({ fechamento_id: f.id, total, despesas: desp, meta: cam, transferido, recebimentos: lista.length });
  }
  if (nome === "metas_confirmar_transferencia") {
    const f = records.metas_financeiras_fechamentos.find(x => x.id === a.p_fechamento_id);
    if (!f) return erroSql("P0002", "Fechamento não encontrado.");
    const ja = records.metas_financeiras_movimentacoes.filter(m => m.fechamento_id === f.id).reduce((s, m) => s + (m.tipo === "deposito" ? m.valor : -m.valor), 0);
    const pend = cent(f.valor_meta - ja);
    if (pend <= 0) return erroSql("22023", "A transferência deste fechamento já foi confirmada.");
    const v = a.p_valor == null ? pend : cent(a.p_valor);
    if (v <= 0 || v > pend) return erroSql("22023", "Informe um valor entre R$ 0,01 e o pendente deste fechamento.");
    if (a.p_chave && records.metas_financeiras_movimentacoes.some(m => m.chave_idempotencia === a.p_chave)) return erroSql("23505", "duplicate key value violates unique constraint");
    records.metas_financeiras_movimentacoes.push({ id: randomUUID(), owner_id: owner, meta_id: f.meta_id, tipo: "deposito", valor: v, data: hoje, observacao: "Fechamento", chave_idempotencia: a.p_chave, fechamento_id: f.id, created_at: new Date().toISOString() });
    return Response.json({ fechamento_id: f.id, transferido: v, pendente: cent(pend - v) });
  }
  if (nome === "metas_caixinha_referencia") return Response.json(referenciaCaixinha(a.p_data));
  if (nome === "metas_pular_caixinha") {
    const meta = records.metas_financeiras.find(m => m.id === a.p_meta_id);
    const motivo = String(a.p_motivo || "").trim();
    if (!meta) return erroSql("P0002", "Meta não encontrada.");
    if (motivo.length < 3) return erroSql("22023", "Escreva o motivo para pular a caixinha.");
    if (!a.p_data || a.p_data > hoje) return erroSql("22023", "Não dá para pular um dia futuro.");
    if (a.p_data < meta.data_inicio || a.p_data > meta.data_fim) return erroSql("22023", "Este dia está fora do prazo da meta.");
    if (records.metas_financeiras_movimentacoes.some(m => m.meta_id === meta.id && m.tipo === "pulo" && m.data === a.p_data)) return erroSql("22023", "A caixinha deste dia já foi pulada.");
    if (a.p_chave && records.metas_financeiras_movimentacoes.some(m => m.chave_idempotencia === a.p_chave)) return erroSql("23505", "duplicate key value violates unique constraint");
    const id = randomUUID();
    records.metas_financeiras_movimentacoes.push({ id, owner_id: owner, meta_id: meta.id, tipo: "pulo", valor: 0, data: a.p_data, observacao: motivo, chave_idempotencia: a.p_chave, fechamento_id: null, created_at: new Date().toISOString() });
    return Response.json({ id, data: a.p_data, motivo, referencia: referenciaCaixinha(a.p_data) });
  }
  if (nome === "metas_desfazer_fechamento") {
    const id = a.p_fechamento_id;
    if (!records.metas_financeiras_fechamentos.some(x => x.id === id)) return erroSql("P0002", "Fechamento não encontrado.");
    if (records.metas_financeiras_movimentacoes.some(m => m.fechamento_id === id)) return erroSql("22023", "Este fechamento tem transferência registrada. Exclua o depósito dele no histórico e tente de novo.");
    records.metas_financeiras_reserva = records.metas_financeiras_reserva.filter(r => r.fechamento_id !== id);
    records.metas_financeiras_recebimentos = records.metas_financeiras_recebimentos.filter(r => r.fechamento_id !== id);
    records.metas_financeiras_fechamentos = records.metas_financeiras_fechamentos.filter(x => x.id !== id);
    return new Response(null, { status: 204 });
  }
  return new Response(null, { status: 404 });
}

async function api(request, url) {
  const path = url.pathname;
  if (path === "/functions/v1/assistente-bez") return reserved(request);
  if (path === "/auth/v1/token" && request.method === "POST") return Response.json(session);
  if (path === "/auth/v1/logout") return new Response(null, { status: 204 });
  if (path === "/auth/v1/user" && request.method === "PUT") {
    const { data } = await request.json();
    Object.assign(user.user_metadata, data || {});
    return Response.json(user);
  }
  if (path === "/auth/v1/user") return request.headers.get("authorization") === "Bearer " + token
    ? Response.json(user) : Response.json({ message: "Sessão simulada inválida" }, { status: 401 });
  if (path === "/rest/v1/rpc/assistente_bez_reservar_consulta") {
    if (request.headers.get("apikey") !== "sb_secret_preview") return new Response(null, { status: 403 });
    const now = new Date(), currentDay = dateKey(now), currentMinute = Math.floor(now.getTime() / 60000);
    if (currentDay !== quotaDay) { quotaDay = currentDay; dayUses = 0; }
    if (currentMinute !== quotaMinute) { quotaMinute = currentMinute; minuteUses = 0; }
    if (dayUses >= 30) return Response.json("dia");
    if (minuteUses >= 5) return Response.json("minuto");
    dayUses++;
    minuteUses++;
    return Response.json("ok");
  }
  if (request.headers.get("authorization") !== "Bearer " + token) return new Response(null, { status: 401 });
  if (path === "/rest/v1/rpc/emitir_recibo") {
    const { p_agendamento_id, p_forma_pagamento } = await request.json();
    const appointment = records.agendamentos.find(item => item.id === p_agendamento_id && !item.excluido_em);
    if (appointment?.status_pagamento !== "pago") {
      return Response.json({ message: "O atendimento precisa estar pago." }, { status: 400 });
    }
    appointment.forma_pagamento ||= p_forma_pagamento;
    if (!receipts.has(appointment.id)) {
      receipts.set(appointment.id, { recibo_ano: +dateKey(new Date()).slice(0, 4), recibo_numero: receipts.size + 1 });
    }
    return Response.json({ ...receipts.get(appointment.id), forma_pagamento: appointment.forma_pagamento, pago_em: appointment.pago_em });
  }
  if (path === "/rest/v1/rpc/agendamento_salvar_direto") {
    const { p_id, p_edicao, p_agendamento, p_itens, p_novo_cliente } = await request.json();
    const old = records.agendamentos.find(item => item.id === p_id && !item.excluido_em);
    if (!p_edicao && old) return Response.json(p_id);
    if (p_edicao && !old) return Response.json({ message: "Atendimento não encontrado." }, { status: 400 });
    if (p_novo_cliente && !p_agendamento.cliente_id) {
      const newClient = { id: randomUUID(), ...p_novo_cliente, endereco: p_agendamento.endereco };
      records.clientes.push(newClient);
      p_agendamento.cliente_id = newClient.id;
    }
    if (old) Object.assign(old, p_agendamento);
    else records.agendamentos.push({ id: p_id, ...p_agendamento });
    records.agendamento_itens = records.agendamento_itens.filter(item => item.agendamento_id !== p_id);
    records.agendamento_itens.push(...p_itens.map(item => ({ id: randomUUID(), agendamento_id: p_id, ...item })));
    return Response.json(p_id);
  }
  if (path === "/rest/v1/rpc/agendamento_excluir" || path === "/rest/v1/rpc/agendamento_restaurar") {
    const { p_id } = await request.json();
    const record = records.agendamentos.find(item => item.id === p_id);
    if (!record) return new Response(null, { status: 404 });
    record.excluido_em = path.endsWith("excluir") ? new Date().toISOString() : null;
    return new Response(null, { status: 204 });
  }
  if (path === "/rest/v1/rpc/metas_financeiras_criar") {
    const { p_dados, p_itens } = await request.json();
    if (records.metas_financeiras.some(m => m.status !== "arquivada" && m.nome.toLowerCase() === String(p_dados.nome).toLowerCase())) {
      return Response.json({ code: "23505", message: "duplicate key value violates unique constraint" }, { status: 409 });
    }
    const id = randomUUID();
    records.metas_financeiras.push({ id, owner_id: owner, status: "ativa", descricao: null, saldo_inicial: 0, created_at: new Date().toISOString(), ...p_dados });
    records.metas_financeiras_lembretes.push(...lembretesPadrao(id));
    (p_itens || []).forEach((item, ordem) => records.metas_financeiras_itens.push({ id: randomUUID(), owner_id: owner, meta_id: id, preco_estimado: 0, preco_efetivo: null, link: null, status: "pendente", ordem, ...item }));
    return Response.json(id);
  }
  if (path.startsWith("/rest/v1/rpc/metas_")) return metasRpc(path.split("/").pop(), await request.json());
  const table = path.split("/").pop();
  if (!Object.hasOwn(records, table)) return new Response(null, { status: 404 });
  let rows = records[table].filter(row => matches(row, url.searchParams));
  if (request.method === "POST") {
    const payload = await request.json();
    const conflito = url.searchParams.get("on_conflict");
    if (conflito) {   // upsert (distribuição por meta)
      const igual = records[table].find(old => String(old[conflito]) === String([payload].flat()[0][conflito]));
      if (igual) { Object.assign(igual, [payload].flat()[0]); return new Response(null, { status: 204 }); }
    }
    rows = [payload].flat().map(row => ({ id: randomUUID(), owner_id: owner, created_at: new Date().toISOString(), ...row }));
    if (table === "metas_financeiras_movimentacoes" && rows.some(row => row.chave_idempotencia && records[table].some(old => old.chave_idempotencia === row.chave_idempotencia))) {
      return Response.json({ code: "23505", message: "duplicate key value violates unique constraint \"metas_mov_chave_unica\"" }, { status: 409 });
    }
    records[table].push(...rows);
  }
  if (request.method === "PATCH") {
    const payload = await request.json();
    rows.forEach(row => {
      const previous = row.status_pagamento;
      Object.assign(row, payload);
      if (table !== "agendamentos") return;
      if (payload.status === "concluido" && row.tipo === "estofados" && previous === "pendente") row.status_pagamento = "pago";
      if (previous !== row.status_pagamento) row.pago_em = row.status_pagamento === "pago" ? new Date().toISOString() : null;
    });
  }
  if (request.method === "DELETE") records[table] = records[table].filter(row => !rows.includes(row));
  if (!url.searchParams.has("select")) return new Response(null, { status: 204 });
  const offset = Number(url.searchParams.get("offset") || 0);
  rows = rows.map(row => enrich(table, row)).slice(offset, offset + Number(url.searchParams.get("limit") || rows.length));
  return Response.json(request.headers.get("accept")?.includes("vnd.pgrst.object") ? rows[0] || null : rows);
}

async function staticFile(path) {
  const name = path === "/" ? "/index.html" : path;
  const file = resolve(repo, "." + name);
  if (!file.startsWith(repo + sep) || !/^\/((index|clientes|orcamentos|configuracoes|campanhas|mensagens|tabela-precos|metas)\.html$|pwa\.js$|(assets|proposta-agenda)\/)/.test(name)) {
    return new Response("Prévia local da Agenda", { status: 404 });
  }
  const content = await readFile(file, "utf8");
  const html = name.endsWith(".html");
  let body = content;
  if (html) {
    body = body.replace('<h1>Entrar no painel</h1>', '<h1>Entrar na prévia</h1><p>Use teste@example.test e a senha agenda-teste.</p>')
      .replace('<div class="page" id="agenda">', '<div class="page" id="agenda"><p role="note">Prévia local com dados fictícios. Alterações são descartadas ao reiniciar.</p>');
    if (process.env.BEZ_PREVIEW_SDK) body = body.replace("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2", "/preview-supabase.js");
  }
  if (name === "/assets/js/panel-session.js") {
    const rewritten = body.replace(/window\.supabase\.createClient\("[^"]+","[^"]+"\)/, 'window.supabase.createClient(location.origin,"sb_publishable_preview")');
    if (rewritten === body) throw new Error("Configuração da prévia não aplicada");
    body = rewritten;
  }
  return new Response(body, { headers: { "Content-Type": (html ? "text/html" : name.endsWith(".css") ? "text/css" : "text/javascript") + "; charset=utf-8" } });
}

createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, origin);
    let response;
    if (url.pathname === "/preview-supabase.js" && process.env.BEZ_PREVIEW_SDK) {
      response = new Response(await readFile(process.env.BEZ_PREVIEW_SDK), { headers: { "Content-Type": "text/javascript" } });
    } else if (/^\/(auth|rest|functions)\/v1\//.test(url.pathname)) {
      const body = ["GET", "HEAD"].includes(incoming.method) ? null : incoming;
      response = await api(new Request(url, { method: incoming.method, headers: incoming.headers, body, duplex: "half" }), url);
    } else {
      response = await staticFile(url.pathname);
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    outgoing.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    if (error.code !== "ENOENT") process.stderr.write(error.message + "\n");
  }
}).listen(port, host, () => process.stdout.write("Prévia da Agenda disponível em " + origin + "\n"));

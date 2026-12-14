// Regras puras da sincronização painel -> Google Agenda (sem rede, testáveis no Node).
export const FUSO = "America/Sao_Paulo";
export const PAINEL_URL = "https://painel.bezclean.com.br";

const STATUS = {
  provisorio: "Provisório", agendado: "Agendado", confirmado: "Confirmado",
  em_andamento: "Em andamento", concluido: "Concluído", cancelado: "Cancelado"
};
const PAGAMENTO = { pendente: "Pendente", parcial: "Parcial", pago: "Pago" };

export function idValido(id) {
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

// O Google aceita ids de evento com letras a-v e dígitos 0-9: o uuid sem hífens serve.
export function eventoId(agendamentoId) {
  if (!idValido(agendamentoId)) throw new Error("Id de atendimento inválido.");
  return agendamentoId.toLowerCase().replace(/-/g, "");
}

// Atendimento ativo aparece no Google; lixeira, cancelado ou apagado sai de lá.
export function deveExistir(a) {
  return Boolean(a) && !a.excluido_em && a.status !== "cancelado";
}

const limpo = (v) => (v == null ? "" : String(v).trim());

export function nomeAtendimento(a) {
  return limpo(a.clientes?.nome) || limpo(a.apartamentos?.nome) || "Atendimento";
}

export function titulo(a) {
  const prefixo = a.status === "provisorio" ? "⏳ " : a.status === "concluido" ? "✅ " : "";
  const servico = limpo(a.descricao_servico);
  return prefixo + nomeAtendimento(a) + (servico ? ` (${servico})` : "");
}

export function local(a) {
  const partes = [];
  for (const p of [a.endereco, a.bairro, a.cidade].map(limpo).filter(Boolean)) {
    // Endereço que já traz o bairro ou a cidade não os repete.
    if (!partes.some(q => q.toLowerCase().includes(p.toLowerCase()))) partes.push(p);
  }
  if (partes.length) return partes.join(", ");
  return [a.apartamentos?.edificio, a.apartamentos?.endereco].map(limpo).filter(Boolean).join(", ");
}

export function dinheiro(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  return "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function descricao(a) {
  const linhas = [];
  const servico = limpo(a.descricao_servico);
  if (servico) linhas.push("Serviço: " + servico);
  const itens = (a.agendamento_itens || [])
    .filter(i => limpo(i.nome))
    .map(i => `${Number(i.quantidade) || 1}× ${limpo(i.nome)}`);
  if (itens.length) linhas.push("Itens: " + itens.join(" + "));
  if (a.valor != null) linhas.push("Valor: " + dinheiro(a.valor));
  if (a.status) linhas.push("Status: " + (STATUS[a.status] || a.status));
  if (a.status_pagamento) linhas.push("Pagamento: " + (PAGAMENTO[a.status_pagamento] || a.status_pagamento));
  const telefone = limpo(a.clientes?.telefone);
  if (telefone) linhas.push("Telefone: " + telefone);
  const obs = limpo(a.observacoes);
  if (obs) linhas.push("Observações: " + obs);
  linhas.push("", "Painel: " + PAINEL_URL);
  return linhas.join("\n");
}

export function montarEvento(a) {
  return {
    id: eventoId(a.id),
    summary: titulo(a),
    location: local(a),
    description: descricao(a),
    start: { dateTime: new Date(a.inicio_em).toISOString(), timeZone: FUSO },
    end: { dateTime: new Date(a.fim_em).toISOString(), timeZone: FUSO },
    status: "confirmed",
    reminders: { useDefault: true },
    extendedProperties: { private: { bezclean_id: a.id } }
  };
}

// Eventos criados pela sincronização que não têm mais atendimento ativo no painel.
// Eventos sem bezclean_id (feitos à mão) nunca entram na lista.
export function eventosParaApagar(eventosGoogle, idsAtivos) {
  const ativos = new Set(idsAtivos);
  return (eventosGoogle || [])
    .filter(e => e.status !== "cancelled")
    .filter(e => {
      const id = e.extendedProperties?.private?.bezclean_id;
      return id && !ativos.has(id);
    })
    .map(e => e.id);
}

// Janela da conferência diária: de ontem até 90 dias à frente.
export function janela(agora = new Date(), dias = 90) {
  const inicio = new Date(agora.getTime() - 24 * 3600 * 1000);
  const fim = new Date(agora.getTime() + dias * 24 * 3600 * 1000);
  return { inicio: inicio.toISOString(), fim: fim.toISOString() };
}

// Clientes no Assistente Bez (lógica pura, testada em Node).
// O servidor valida e monta o cartão; quem grava é o navegador, com a sessão da equipe,
// pelo mesmo caminho da tela Clientes e só depois do toque em confirmar. Nunca exclui: só arquiva.

import { AcaoInvalida, idValido } from "./acoes.mjs";

const falha = msg => { throw new AcaoInvalida(msg); };
const texto = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "") || null;
const semAcento = v => String(v || "").normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();

/** Mesma regra do banco (campanha_normalizar_telefone): 10/11 dígitos viram 55+número; senão, nulo. */
export function telefoneNormalizado(value) {
  const n = String(value || "").trim().replace(/^00/, "").replace(/\D/g, "");
  if (n.length === 10 || n.length === 11) return "55" + n;
  if ((n.length === 12 || n.length === 13) && n.startsWith("55")) return n;
  return null;
}

const CAMPOS = [
  ["nome", "Nome", 120], ["telefone", "WhatsApp", 40], ["email", "E-mail", 120],
  ["endereco", "Endereço", 240], ["bairro", "Bairro", 80], ["cidade", "Cidade", 80], ["observacoes", "Observações", 500]
];
const emailValido = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

function lerCampos(args) {
  const campos = {};
  for (const [chave, , max] of CAMPOS) {
    const v = texto(args?.[chave], max);
    if (v !== null) campos[chave] = v;
  }
  if (campos.email && !emailValido(campos.email)) falha("E-mail inválido: " + campos.email + ".");
  if (campos.telefone && !telefoneNormalizado(campos.telefone)) {
    falha("WhatsApp inválido: informe com DDD (ex.: 47 99999-9999).");
  }
  return campos;
}

function donoDoTelefone(clientes, telefone, ignorarId) {
  const alvo = telefoneNormalizado(telefone);
  return alvo ? (clientes || []).find(c => c.id !== ignorarId && telefoneNormalizado(c.telefone) === alvo) : null;
}

const rotulo = c => c.nome + (c.arquivado_em ? " (arquivado)" : "");

/** Cadastro novo (sem cliente_id) ou alteração de dados (com cliente_id). Só muda o que foi dito. */
export function montarCliente(args, { cliente = null, clientes = [] } = {}) {
  const campos = lerCampos(args);

  if (!args?.cliente_id) {
    if (!campos.nome) falha("Informe o nome do cliente.");
    if (!campos.telefone) falha("Informe o WhatsApp (com DDD) para cadastrar " + campos.nome + ".");
    const dono = donoDoTelefone(clientes, campos.telefone);
    if (dono) falha("Este WhatsApp já está cadastrado em " + rotulo(dono) + ". Para mudar dados use o cliente existente" + (dono.arquivado_em ? " (restaure-o antes)." : "."));
    const avisos = [];
    const parecido = (clientes || []).filter(c => !c.arquivado_em && semAcento(c.nome) === semAcento(campos.nome));
    if (parecido.length) avisos.push("Já existe cliente com este nome: " + parecido.map(c => c.nome + " · " + (c.telefone || "sem WhatsApp")).join("; ") + ".");
    return {
      tipo: "cliente_novo",
      titulo: "Novo cliente",
      linhas: CAMPOS.filter(([k]) => campos[k]).map(([k, nome]) => [nome, campos[k]]),
      avisos,
      confirmar: "Cadastrar cliente",
      payload: { cliente: campos }
    };
  }

  if (!idValido(args.cliente_id)) falha("cliente_id inválido: pegue em buscar_clientes.");
  if (!cliente || cliente.id !== args.cliente_id) falha("Cliente não encontrado. Use o id de buscar_clientes.");
  if (cliente.arquivado_em) falha(cliente.nome + " está arquivado. Restaure o cadastro antes de editar.");
  if (campos.telefone) {
    const dono = donoDoTelefone(clientes, campos.telefone, cliente.id);
    if (dono) falha("Este WhatsApp já está cadastrado em " + rotulo(dono) + ".");
  }
  const mudancas = {}, anteriores = {}, linhas = [["Cliente", cliente.nome]];
  for (const [chave, nome] of CAMPOS) {
    if (campos[chave] === undefined) continue;
    const antes = cliente[chave] ?? "";
    const igual = chave === "telefone"
      ? telefoneNormalizado(antes) === telefoneNormalizado(campos[chave]) && antes === campos[chave]
      : semAcento(antes) === semAcento(campos[chave]) && String(antes) === campos[chave];
    if (igual) continue;
    mudancas[chave] = campos[chave];
    anteriores[chave] = cliente[chave] ?? null;
    linhas.push([nome, (antes || "vazio") + " → " + campos[chave]]);
  }
  if (!Object.keys(mudancas).length) falha("Nada a alterar: os dados informados já são os do cadastro.");
  return {
    tipo: "cliente_editar",
    titulo: "Alterar cliente",
    linhas,
    avisos: [],
    confirmar: "Salvar alterações",
    payload: { cliente_id: cliente.id, campos: mudancas, anteriores }
  };
}

/** Arquivar (some das listas, histórico fica) ou restaurar. Avisa de agendamentos futuros e orçamentos em aberto. */
export function montarArquivarCliente(cliente, arquivar, { agendamentos = [], orcamentos = [] } = {}, agoraMs = Date.now()) {
  if (!cliente) falha("Cliente não encontrado. Use o id de buscar_clientes.");
  const quer = arquivar !== false;
  if (quer && cliente.arquivado_em) falha(cliente.nome + " já está arquivado.");
  if (!quer && !cliente.arquivado_em) falha(cliente.nome + " não está arquivado.");
  const avisos = [];
  if (quer) {
    const futuros = (agendamentos || []).filter(a => a.cliente_id === cliente.id && !a.excluido_em &&
      a.status !== "cancelado" && a.status !== "concluido" && Date.parse(a.inicio_em) > agoraMs).length;
    const abertos = (orcamentos || []).filter(o => o.cliente_id === cliente.id && !o.excluido_em && ["rascunho", "enviado"].includes(o.status)).length;
    if (futuros) avisos.push(futuros + " atendimento(s) futuro(s) continuam na Agenda.");
    if (abertos) avisos.push(abertos + " orçamento(s) em aberto continuam em Orçamentos.");
  }
  return {
    tipo: "cliente_arquivar",
    titulo: quer ? "Arquivar cliente" : "Restaurar cliente",
    linhas: [["Cliente", cliente.nome], ["WhatsApp", cliente.telefone || "não informado"],
      ["Situação", quer ? "Ativo → Arquivado (histórico fica guardado)" : "Arquivado → Ativo"]],
    avisos,
    confirmar: quer ? "Arquivar" : "Restaurar",
    payload: { cliente_id: cliente.id, arquivar: quer }
  };
}

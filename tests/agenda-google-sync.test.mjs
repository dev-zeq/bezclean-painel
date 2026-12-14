import { createHandler } from "../supabase/functions/agenda-google-sync/index.mjs";
import { descricao, eventoId, eventosParaApagar, janela, montarEvento, titulo } from "../supabase/functions/agenda-google-sync/core.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const ID = "3f2a9c1e-0b7d-4e5f-8a1b-2c3d4e5f6a7b";
const ID2 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const CAL = "agenda@group.calendar.google.com";
const BASE = "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(CAL) + "/events";

const atendimento = (extra = {}) => ({
  id: ID, inicio_em: "2026-12-15T12:00:00+00:00", fim_em: "2026-12-15T14:00:00+00:00",
  endereco: "Rua A, 10", bairro: "Centro", cidade: "Itapema", descricao_servico: "Higienização de sofá",
  tipo: "estofados", valor: 250, status: "agendado", status_pagamento: "pendente", observacoes: "Portão azul",
  excluido_em: null, clientes: { nome: "Maria Souza", telefone: "47999990000" }, apartamentos: null,
  agendamento_itens: [{ nome: "Sofá 3 lugares", quantidade: 1 }, { nome: "Almofada", quantidade: 4 }], ...extra
});

async function contaFalsa() {
  const par = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]);
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", par.privateKey)).toString("base64");
  return JSON.stringify({
    client_email: "agenda-sync@teste.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\n" + der + "\n-----END PRIVATE KEY-----\n",
    token_uri: "https://oauth2.example.test/token"
  });
}

// fetch simulado: banco em memória + Google em memória.
function simulador({ linhas = [], eventos = new Map(), falhaPut = false } = {}) {
  const chamadas = [];
  const upstream = async (url, opts = {}) => {
    const metodo = opts.method || "GET";
    chamadas.push({ url, metodo });
    if (url.startsWith("https://oauth2.example.test/")) {
      assert.match(String(opts.body), /assertion=[\w-]+\.[\w-]+\.[\w-]+/);
      return Response.json({ access_token: "tok", expires_in: 3600 });
    }
    if (url === "https://db.example.test/rest/v1/rpc/agenda_google_sync_segredo") return Response.json("do-vault");
    if (url.startsWith("https://db.example.test/rest/v1/agendamentos")) {
      assert.equal(opts.headers.apikey, "sb_secret_x");
      assert.equal(opts.headers.Authorization, undefined);
      const m = url.match(/id=eq\.([0-9a-f-]+)/);
      return Response.json(m ? linhas.filter(l => l.id === m[1]) : linhas.filter(l => !l.excluido_em && l.status !== "cancelado"));
    }
    if (url.startsWith(BASE)) {
      assert.equal(opts.headers.Authorization, "Bearer tok");
      const resto = url.slice(BASE.length);
      if (metodo === "GET") return Response.json({ items: [...eventos.values()] });
      if (metodo === "POST") { const e = JSON.parse(opts.body); eventos.set(e.id, e); return Response.json(e); }
      const id = resto.slice(1);
      if (metodo === "PUT") {
        if (falhaPut) return new Response("x", { status: 500 });
        if (!eventos.has(id)) return new Response("x", { status: 404 });
        eventos.set(id, JSON.parse(opts.body)); return Response.json({});
      }
      if (metodo === "DELETE") return new Response(null, { status: eventos.delete(id) ? 204 : 410 });
    }
    throw new Error("chamada inesperada: " + metodo + " " + url);
  };
  return { upstream, chamadas, eventos };
}

const pedido = (corpo, segredo = "s3gredo") => new Request("https://f.test", {
  method: "POST", headers: { "x-sync-secret": segredo }, body: JSON.stringify(corpo)
});

async function handlerCom(sim) {
  const env = { secret: "s3gredo", url: "https://db.example.test", key: "sb_secret_x", calendarId: CAL, serviceAccount: await contaFalsa() };
  return createHandler(env, sim.upstream, () => Date.parse("2026-12-14T12:00:00Z"));
}

test("monta título, local e descrição do evento", () => {
  const e = montarEvento(atendimento());
  assert.equal(e.id, "3f2a9c1e0b7d4e5f8a1b2c3d4e5f6a7b");
  assert.match(e.id, /^[0-9a-v]+$/);
  assert.equal(e.summary, "Maria Souza (Higienização de sofá)");
  assert.equal(e.location, "Rua A, 10, Centro, Itapema");
  assert.equal(montarEvento(atendimento({ endereco: "Rua 432, 1230, Morretes, Itapema", bairro: "Morretes", cidade: "Itapema" })).location,
    "Rua 432, 1230, Morretes, Itapema");
  assert.equal(e.start.dateTime, "2026-12-15T12:00:00.000Z");
  assert.equal(e.extendedProperties.private.bezclean_id, ID);
  assert.match(e.description, /Itens: 1× Sofá 3 lugares \+ 4× Almofada/);
  assert.match(e.description, /Valor: R\$ 250,00/);
  assert.match(e.description, /Telefone: 47999990000/);
  assert.match(e.description, /Painel: https:\/\/painel\.bezclean\.com\.br$/);
});

test("título marca provisório e concluído e usa o apartamento sem cliente", () => {
  assert.equal(titulo(atendimento({ status: "provisorio" })), "⏳ Maria Souza (Higienização de sofá)");
  assert.equal(titulo(atendimento({ status: "concluido", descricao_servico: "" })), "✅ Maria Souza");
  const apto = atendimento({ clientes: null, apartamentos: { nome: "Apto 302", edificio: "Ed. Mar", endereco: "Av. B" }, endereco: null, bairro: null, cidade: null });
  assert.equal(titulo(apto), "Apto 302 (Higienização de sofá)");
  assert.equal(montarEvento(apto).location, "Ed. Mar, Av. B");
  assert.doesNotMatch(descricao(apto), /Telefone/);
});

test("só apaga eventos da sincronização sem atendimento ativo", () => {
  const eventos = [
    { id: "a", extendedProperties: { private: { bezclean_id: ID } } },
    { id: "b", extendedProperties: { private: { bezclean_id: ID2 } } },
    { id: "c" },
    { id: "d", status: "cancelled", extendedProperties: { private: { bezclean_id: ID2 } } }
  ];
  assert.deepEqual(eventosParaApagar(eventos, [ID]), ["b"]);
  assert.throws(() => eventoId("nao-e-uuid"));
  const j = janela(new Date("2026-12-14T12:00:00Z"));
  assert.equal(j.inicio, "2026-12-13T12:00:00.000Z");
  assert.equal(j.fim, "2027-03-14T12:00:00.000Z");
});

test("recusa segredo errado, método errado e configuração incompleta", async () => {
  const sim = simulador();
  const h = await handlerCom(sim);
  assert.equal((await h(pedido({ agendamento_id: ID }, "errado"))).status, 401);
  assert.equal((await h(new Request("https://f.test"))).status, 405);
  assert.equal((await h(pedido({ agendamento_id: "x" }))).status, 400);
  assert.equal(sim.chamadas.length, 0);
  const sem = createHandler({ secret: "s", url: "", key: "", calendarId: CAL, serviceAccount: "{}" }, sim.upstream);
  assert.equal((await sem(pedido({ agendamento_id: ID }, "s"))).status, 503);
});

test("cria o evento novo e depois atualiza o mesmo id", async () => {
  const sim = simulador({ linhas: [atendimento()] });
  const h = await handlerCom(sim);
  let r = await h(pedido({ agendamento_id: ID }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { id: ID, acao: "salvo" });
  assert.deepEqual(sim.chamadas.filter(c => c.url.startsWith(BASE)).map(c => c.metodo), ["PUT", "POST"]);
  assert.equal(sim.eventos.get(eventoId(ID)).summary, "Maria Souza (Higienização de sofá)");
  sim.chamadas.length = 0;
  r = await h(pedido({ agendamento_id: ID }));
  assert.deepEqual(sim.chamadas.filter(c => c.url.startsWith(BASE)).map(c => c.metodo), ["PUT"]);
  assert.equal(sim.chamadas.filter(c => c.url.includes("oauth2")).length, 0, "token reaproveitado");
});

test("apaga do Google o que foi para a lixeira, cancelado ou excluído", async () => {
  const eventos = new Map([[eventoId(ID), { id: eventoId(ID) }]]);
  for (const linhas of [[atendimento({ excluido_em: "2026-12-14T10:00:00Z" })], [atendimento({ status: "cancelado" })], []]) {
    const sim = simulador({ linhas, eventos });
    const r = await (await handlerCom(sim))(pedido({ agendamento_id: ID }));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { id: ID, acao: "apagado" });
  }
  assert.equal(eventos.size, 0);
});

test("conferência completa grava os ativos e remove os órfãos, sem tocar nos manuais", async () => {
  const eventos = new Map([
    [eventoId(ID2), { id: eventoId(ID2), extendedProperties: { private: { bezclean_id: ID2 } } }],
    ["manual1", { id: "manual1", summary: "Dentista" }]
  ]);
  const sim = simulador({ linhas: [atendimento()], eventos });
  const r = await (await handlerCom(sim))(pedido({ modo: "completo" }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { modo: "completo", salvos: 1, apagados: 1, erros: [] });
  assert.deepEqual([...eventos.keys()].sort(), [eventoId(ID), "manual1"].sort());
});

test("conferência completa segue em frente e avisa quando o Google falha", async () => {
  const eventos = new Map([[eventoId(ID), { id: eventoId(ID) }]]);
  const sim = simulador({ linhas: [atendimento()], eventos, falhaPut: true });
  const r = await (await handlerCom(sim))(pedido({ modo: "completo" }));
  assert.equal(r.status, 207);
  const corpo = await r.json();
  assert.equal(corpo.salvos, 0);
  assert.equal(corpo.erros[0].id, ID);
});

test("sem SYNC_SECRET usa o segredo do Vault", async () => {
  const sim = simulador({ linhas: [atendimento()] });
  const env = { secret: "", url: "https://db.example.test", key: "sb_secret_x", calendarId: CAL, serviceAccount: await contaFalsa() };
  const h = createHandler(env, sim.upstream);
  assert.equal((await h(pedido({ agendamento_id: ID }, "outro"))).status, 401);
  assert.equal((await h(pedido({ agendamento_id: ID }, "do-vault"))).status, 200);
  assert.equal(sim.chamadas.filter(c => c.url.includes("/rpc/")).length, 1, "segredo lido uma vez");
});

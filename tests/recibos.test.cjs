const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function loadReceipt(userAgent = "") {
  const context = vm.createContext({
    navigator: { userAgent },
    document: { getElementById: () => null, querySelector: () => null },
    location: { pathname: "/" }
  });
  for (const file of ["pwa.js", "assets/js/recibos.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context);
  }
  return context;
}

const appointment = {
  recibo_numero: 1, recibo_ano: 2026, forma_pagamento: "cartao", valor: 100,
  inicio_em: "2026-12-12T02:00:00Z", pago_em: "2026-12-13T00:30:00Z",
  clientes: { nome: "Rita <Alves>", telefone: "(47) 99754-0000" },
  apartamentos: { nome: "Apto 302", edificio: "Edifício Azul" },
  endereco: "Rua das Flores, 120", bairro: "Centro", cidade: "Itapema",
  agendamento_itens: [{ nome: "Cadeira <especial>", quantidade: 2, valor_unitario: 50, valor_total: 100 }]
};

test("PDF inclui número, datas em São Paulo, endereço completo, serviços e dados cadastrais", () => {
  const { receiptDetails, receiptHtml } = loadReceipt();
  const receipt = receiptDetails(appointment);
  assert.equal(receipt.serviceDate, "11/12/2026");
  assert.equal(receipt.paymentDate, "12/12/2026");
  assert.equal(receipt.method, "Cartão");
  const html = receiptHtml(appointment, receipt);
  assert.match(html, /Recibo nº 0001\/2026/);
  assert.match(html, /Rua das Flores, 120 · Edifício Azul · Apto 302 · Centro · Itapema/);
  assert.match(html, /Rita &lt;Alves&gt;/);
  assert.match(html, /Cadeira &lt;especial&gt; <small>× 2<\/small>/);
  assert.match(html, /R\$\s50,00/);
  assert.match(html, /Total pago <strong>R\$\s100,00/);
  assert.match(html, /LOGO\.png/);
  assert.match(html, /Bruna Sousa de Oliveira · CNPJ 26\.077\.324\/0001-11/);
  assert.match(html, /WhatsApp \(47\) 99754-5892/);
  assert.match(html, /não substitui a nota fiscal/);
});

test("Pagamento antigo preserva a data ausente e usa a descrição se não houver itens", () => {
  const { receiptDetails, receiptHtml } = loadReceipt();
  const legacy = { ...appointment, recibo_numero: 10001, pago_em: null, valor: null,
    forma_pagamento: "dinheiro", agendamento_itens: [], descricao_servico: "Limpeza",
    clientes: null, apartamentos: { contato_nome: "João", endereco: "Rua B", nome: "Apto 2" }, endereco: null };
  const receipt = receiptDetails(legacy);
  assert.equal(receipt.name, "João");
  assert.equal(receipt.paymentDate, "Não registrada");
  assert.equal(receipt.number, "10001/2026");
  assert.equal(receipt.total, "Não informado");
  assert.match(receiptHtml(legacy, receipt), /Limpeza <small>× 1<\/small>/);
});

test("WhatsApp abre o contato com a mensagem formatada em celular e desktop", () => {
  for (const agent of ["iPhone", "Desktop"]) {
    const { receiptDetails, receiptWhatsAppUrl } = loadReceipt(agent);
    const receipt = receiptDetails(appointment);
    const url = new URL(receiptWhatsAppUrl(receipt));
    if (agent === "iPhone") assert.equal(url.href.split("?")[0], "https://wa.me/5547997540000");
    else assert.equal(url.searchParams.get("phone"), "5547997540000");
    assert.match(url.searchParams.get("text"), /\*Recibo nº 0001\/2026\*/);
    assert.match(url.searchParams.get("text"), /_Recibo de serviço\. Não substitui a nota fiscal\._/);
    assert.equal(receiptWhatsAppUrl({ ...receipt, phone: "" }), "");
  }
});

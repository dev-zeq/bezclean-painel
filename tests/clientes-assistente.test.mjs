import assert from "node:assert/strict";
import { test } from "node:test";
import { AcaoInvalida } from "../supabase/functions/assistente-bez/acoes.mjs";
import { montarArquivarCliente, montarCliente, telefoneNormalizado } from "../supabase/functions/assistente-bez/clientes.mjs";
import { FERRAMENTAS, NIVEIS, ferramentasPermitidas, permissoes, promptSistema } from "../supabase/functions/assistente-bez/ferramentas.mjs";

const ID = "20000000-0000-4000-8000-000000000001", ID2 = "20000000-0000-4000-8000-000000000002";
const maria = { id: ID, nome: "Maria Souza", telefone: "47 99999-0001", email: null, endereco: "Rua A, 10", bairro: "Centro", cidade: "Itapema", observacoes: null, arquivado_em: null };
const antiga = { id: ID2, nome: "Ana Velha", telefone: "(47) 98888-0002", arquivado_em: "2026-10-01T00:00:00Z" };
const todos = [maria, antiga];
const agora = Date.parse("2026-12-01T12:00:00-03:00");
const erro = (fn, re) => assert.throws(fn, e => e instanceof AcaoInvalida && (!re || re.test(e.message)));

test("telefone normalizado como no banco", () => {
  assert.equal(telefoneNormalizado("(47) 99999-0001"), "5547999990001");
  assert.equal(telefoneNormalizado("+55 47 99999-0001"), "5547999990001");
  assert.equal(telefoneNormalizado("4799999"), null);
});

test("cadastro: monta cartão sem gravar, com os campos ditos", () => {
  const c = montarCliente({ nome: "  João   Lima ", telefone: "47 91111-2222", bairro: "Meia Praia", cidade: "Itapema" }, { clientes: todos });
  assert.equal(c.tipo, "cliente_novo");
  assert.equal(c.payload.cliente.nome, "João Lima");
  assert.deepEqual(Object.keys(c.payload.cliente).sort(), ["bairro", "cidade", "nome", "telefone"]);
  assert.deepEqual(c.avisos, []);
  assert.equal(c.confirmar, "Cadastrar cliente");
});

test("cadastro: pergunta o que falta e barra WhatsApp repetido (até arquivado)", () => {
  erro(() => montarCliente({ telefone: "47 91111-2222" }, { clientes: todos }), /nome/i);
  erro(() => montarCliente({ nome: "Novo" }, { clientes: todos }), /WhatsApp/);
  erro(() => montarCliente({ nome: "Novo", telefone: "123" }, { clientes: todos }), /inválido/);
  erro(() => montarCliente({ nome: "Novo", telefone: "47999990001" }, { clientes: todos }), /Maria Souza/);
  erro(() => montarCliente({ nome: "Novo", telefone: "47988880002" }, { clientes: todos }), /arquivado/);
  erro(() => montarCliente({ nome: "Novo", telefone: "47 91111-2222", email: "sem-arroba" }, { clientes: todos }), /E-mail/);
});

test("cadastro: nome igual vira aviso, não bloqueio", () => {
  const c = montarCliente({ nome: "maria souza", telefone: "47 90000-1111" }, { clientes: todos });
  assert.equal(c.avisos.length, 1);
  assert.match(c.avisos[0], /Já existe cliente com este nome/);
});

test("alteração: mostra antes → depois e só leva o que mudou", () => {
  const c = montarCliente({ cliente_id: ID, telefone: "47 97777-3333", bairro: "Centro", cidade: "Porto Belo" }, { cliente: maria, clientes: todos });
  assert.equal(c.tipo, "cliente_editar");
  assert.deepEqual(c.payload.campos, { telefone: "47 97777-3333", cidade: "Porto Belo" }); // bairro igual não entra
  assert.deepEqual(c.payload.anteriores, { telefone: "47 99999-0001", cidade: "Itapema" });
  assert.ok(c.linhas.some(l => l[0] === "Cidade" && l[1] === "Itapema → Porto Belo"));
  assert.equal(c.payload.cliente_id, ID);
});

test("alteração: recusa id ruim, arquivado, nada a mudar e WhatsApp de outro cliente", () => {
  erro(() => montarCliente({ cliente_id: "abc", nome: "X" }, { cliente: maria, clientes: todos }), /inválido/);
  erro(() => montarCliente({ cliente_id: ID2, nome: "X" }, { cliente: maria, clientes: todos }), /não encontrado/i);
  erro(() => montarCliente({ cliente_id: ID2, nome: "Nova" }, { cliente: antiga, clientes: todos }), /arquivado/);
  erro(() => montarCliente({ cliente_id: ID, nome: "Maria Souza" }, { cliente: maria, clientes: todos }), /Nada a alterar/);
  erro(() => montarCliente({ cliente_id: ID }, { cliente: maria, clientes: todos }), /Nada a alterar/);
  erro(() => montarCliente({ cliente_id: ID, telefone: "47 98888-0002" }, { cliente: maria, clientes: todos }), /Ana Velha/);
  // o mesmo número do próprio cliente, escrito diferente, não conflita
  assert.equal(montarCliente({ cliente_id: ID, telefone: "(47) 99999-0001" }, { cliente: maria, clientes: todos }).payload.campos.telefone, "(47) 99999-0001");
});

test("arquivar: avisa de agendamentos futuros e orçamentos abertos; restaurar o inverso", () => {
  const ags = [
    { cliente_id: ID, inicio_em: "2026-12-10T10:00:00-03:00", status: "confirmado", excluido_em: null },
    { cliente_id: ID, inicio_em: "2026-11-10T10:00:00-03:00", status: "concluido", excluido_em: null },
    { cliente_id: ID, inicio_em: "2026-12-11T10:00:00-03:00", status: "cancelado", excluido_em: null }
  ];
  const oc = [{ cliente_id: ID, status: "enviado", excluido_em: null }, { cliente_id: ID, status: "aprovado", excluido_em: null }];
  const a = montarArquivarCliente(maria, true, { agendamentos: ags, orcamentos: oc }, agora);
  assert.equal(a.tipo, "cliente_arquivar");
  assert.deepEqual(a.payload, { cliente_id: ID, arquivar: true });
  assert.equal(a.avisos.length, 2);
  assert.match(a.avisos[0], /1 atendimento/);
  assert.match(a.avisos[1], /1 orçamento/);
  const r = montarArquivarCliente(antiga, false, {}, agora);
  assert.equal(r.payload.arquivar, false);
  assert.equal(r.confirmar, "Restaurar");
  erro(() => montarArquivarCliente(antiga, true, {}, agora), /já está arquivado/);
  erro(() => montarArquivarCliente(maria, false, {}, agora), /não está arquivado/);
  erro(() => montarArquivarCliente(undefined, true, {}, agora), /não encontrado/i);
});

test("permissões: só no nível Agir, e o assistente não tem como excluir cliente", () => {
  const nomes = perm => ferramentasPermitidas(permissoes({ assistente: perm })).map(f => f.function.name);
  assert.ok(nomes({}).includes("propor_cliente") && nomes({}).includes("propor_arquivar_cliente"));
  assert.ok(!nomes({ agir: false }).includes("propor_cliente"));
  assert.ok(NIVEIS.agir.includes("propor_cliente"));
  assert.ok(FERRAMENTAS.every(f => !/exclu|delet|apagar/i.test(f.function.name)));
  assert.match(promptSistema(new Date(agora)), /nunca exclui clientes/);
});

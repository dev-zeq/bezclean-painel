// Migração e segurança das Metas Financeiras em Postgres local (PGlite), sem tocar no Supabase.
// Uso: npm i @electric-sql/pglite && node --test supabase/testes/metas-financeiras.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const base = `
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  insert into auth.users values ('${A}'), ('${B}');
`;
const dados = {
  nome: "Projeto Câmera 2027", valor_total: 35000, meta_diaria: 350, saldo_inicial: 0,
  data_inicio: "2026-12-01", data_fim: "2027-03-10", dias_semana: [0, 1, 2, 3, 4, 5, 6]
};
const itens = [{ nome: "Sony A7S III" }, { nome: "Filtro ND", preco_estimado: 800, link: "https://exemplo.com/nd" }];
const hojeSP = "(now() at time zone 'America/Sao_Paulo')::date";

async function preparar() {
  const db = new PGlite();
  await db.exec(base);
  await db.exec(await readFile(new URL("../migrations/20261201120000_metas_financeiras.sql", import.meta.url), "utf8"));
  const como = (id, sql, params = []) => db.transaction(async tx => {
    if (id) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
    await tx.exec(id ? "set local role authenticated" : "set local role anon");
    return (await tx.query(sql, params)).rows;
  });
  const falha = async (id, sql, params, trecho) => {
    await assert.rejects(() => como(id, sql, params), error => {
      if (trecho) assert.match(String(error.message), trecho);
      return true;
    });
  };
  return { db, como, falha };
}

test("cria a meta com lembretes padrão e itens de uma vez", async t => {
  const { db, como } = await preparar();
  t.after(() => db.close());
  const [{ id }] = (await como(A, "select public.metas_financeiras_criar($1::jsonb, $2::jsonb) as id", [JSON.stringify(dados), JSON.stringify(itens)]));
  const meta = (await como(A, "select * from metas_financeiras where id=$1", [id]))[0];
  assert.equal(meta.owner_id, A);
  assert.equal(meta.valor_total, "35000.00");
  assert.equal(meta.status, "ativa");
  assert.deepEqual(meta.dias_semana, [0, 1, 2, 3, 4, 5, 6]);
  const lembretes = await como(A, "select tipo, hora::text, dia_semana, ativo from metas_financeiras_lembretes where meta_id=$1 order by tipo", [id]);
  assert.deepEqual(lembretes.map(l => [l.tipo, l.hora]), [["manha", "07:00:00"], ["noite", "19:00:00"], ["resumo_semanal", "19:30:00"]]);
  const lista = await como(A, "select nome, preco_estimado, ordem from metas_financeiras_itens where meta_id=$1 order by ordem", [id]);
  assert.deepEqual(lista.map(i => [i.nome, i.preco_estimado, i.ordem]), [["Sony A7S III", "0.00", 0], ["Filtro ND", "800.00", 1]]);
});

test("isolamento: outra conta não vê nem altera, e visitante não acessa", async t => {
  const { db, como, falha } = await preparar();
  t.after(() => db.close());
  const [{ id }] = await como(A, "select public.metas_financeiras_criar($1::jsonb) as id", [JSON.stringify(dados)]);
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data) values ($1,'deposito',350,$2)", [id, "2026-12-01"]).catch(() => {});
  assert.equal((await como(B, "select * from metas_financeiras")).length, 0);
  assert.equal((await como(B, "select * from metas_financeiras_movimentacoes")).length, 0);
  assert.equal((await como(B, "select * from metas_financeiras_lembretes")).length, 0);
  assert.deepEqual(await como(B, "update metas_financeiras set nome='x' where id=$1 returning id", [id]), []);
  assert.deepEqual(await como(B, "delete from metas_financeiras where id=$1 returning id", [id]), []);
  await falha(B, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor) values ($1,'deposito',1)", [id], /foreign key|row-level security/i);
  await falha(B, "insert into metas_financeiras (owner_id, nome, valor_total, meta_diaria, data_inicio, data_fim) values ($1,'x',1,1,'2026-12-01','2026-12-02')", [A], /row-level security/i);
  await falha(null, "select * from metas_financeiras", [], /permission denied/i);
  await falha(null, "select * from metas_financeiras_movimentacoes", [], /permission denied/i);
  assert.equal((await como(A, "select * from metas_financeiras")).length, 1);
});

test("movimentações: múltiplos no mesmo dia, retirada, edição e exclusão", async t => {
  const { db, como } = await preparar();
  t.after(() => db.close());
  const [{ id }] = await como(A, "select public.metas_financeiras_criar($1::jsonb) as id", [JSON.stringify(dados)]);
  const dia = (await como(A, `select ${hojeSP}::text as d`))[0].d;
  for (const [tipo, valor] of [["deposito", 100], ["deposito", 250], ["retirada", 50]]) {
    await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data) values ($1,$2,$3,$4)", [id, tipo, valor, dia]);
  }
  const liquido = async () => (await como(A, "select sum(case when tipo='retirada' then -valor else valor end)::text as s from metas_financeiras_movimentacoes where meta_id=$1", [id]))[0].s;
  assert.equal(await liquido(), "300.00");
  const [{ mid }] = await como(A, "select id as mid from metas_financeiras_movimentacoes where tipo='retirada' and meta_id=$1", [id]);
  await como(A, "update metas_financeiras_movimentacoes set valor=100 where id=$1", [mid]);
  assert.equal(await liquido(), "250.00");
  await como(A, "delete from metas_financeiras_movimentacoes where id=$1", [mid]);
  assert.equal(await liquido(), "350.00");
});

test("regras: valor positivo, sem data futura, chave idempotente, meta arquivada", async t => {
  const { db, como, falha } = await preparar();
  t.after(() => db.close());
  const [{ id }] = await como(A, "select public.metas_financeiras_criar($1::jsonb) as id", [JSON.stringify(dados)]);
  const ins = "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data, chave_idempotencia) values ($1,'deposito',$2,$3,$4)";
  const dia = (await como(A, `select ${hojeSP}::text as d`))[0].d;
  await falha(A, ins, [id, 0, dia, null], /check/i);
  await falha(A, ins, [id, -5, dia, null], /check/i);
  await falha(A, ins, [id, 10, "2999-01-01", null], /data futura/i);
  const chave = "11111111-1111-4111-8111-111111111111";
  await como(A, ins, [id, 350, dia, chave]);
  await falha(A, ins, [id, 350, dia, chave], /duplicate key|chave_unica/i); // toque repetido não duplica
  assert.equal((await como(A, "select count(*)::int as n from metas_financeiras_movimentacoes")).at(0).n, 1);
  // sem chave, vários depósitos iguais continuam permitidos
  await como(A, ins, [id, 350, dia, null]);
  await como(A, ins, [id, 350, dia, null]);
  await como(A, "update metas_financeiras set status='arquivada' where id=$1", [id]);
  await falha(A, ins, [id, 10, dia, null], /arquivada/i);
});

test("meta: validações, nome único entre ativas, status concluída e dono imutável", async t => {
  const { db, como, falha } = await preparar();
  t.after(() => db.close());
  const [{ id }] = await como(A, "select public.metas_financeiras_criar($1::jsonb) as id", [JSON.stringify(dados)]);
  await falha(A, "select public.metas_financeiras_criar($1::jsonb)", [JSON.stringify(dados)], /duplicate key|nome_unico/i);
  await falha(A, "select public.metas_financeiras_criar($1::jsonb)", [JSON.stringify({ ...dados, nome: "Outra", data_fim: "2026-11-01" })], /prazo/i);
  await falha(A, "select public.metas_financeiras_criar($1::jsonb)", [JSON.stringify({ ...dados, nome: "Outra", valor_total: 0 })], /check/i);
  await falha(A, "select public.metas_financeiras_criar($1::jsonb)", [JSON.stringify({ ...dados, nome: "Outra", dias_semana: [9] })], /check/i);
  // B pode usar o mesmo nome (cada conta tem o seu)
  await como(B, "select public.metas_financeiras_criar($1::jsonb)", [JSON.stringify(dados)]);
  await como(A, "update metas_financeiras set status='concluida' where id=$1", [id]);
  assert.ok((await como(A, "select concluida_em from metas_financeiras where id=$1", [id]))[0].concluida_em);
  await como(A, "update metas_financeiras set status='ativa' where id=$1", [id]);
  assert.equal((await como(A, "select concluida_em from metas_financeiras where id=$1", [id]))[0].concluida_em, null);
  await falha(A, "update metas_financeiras set owner_id=$2 where id=$1", [id, B], /dono|row-level security/i);
  // arquivada libera o nome
  await como(A, "update metas_financeiras set status='arquivada' where id=$1", [id]);
  await como(A, "select public.metas_financeiras_criar($1::jsonb)", [JSON.stringify(dados)]);
});

test("itens: preços editáveis, link válido, status; excluir a meta leva tudo junto", async t => {
  const { db, como, falha } = await preparar();
  t.after(() => db.close());
  const [{ id }] = await como(A, "select public.metas_financeiras_criar($1::jsonb, $2::jsonb) as id", [JSON.stringify(dados), JSON.stringify(itens)]);
  await como(A, "update metas_financeiras_itens set preco_estimado=22000, preco_efetivo=21500.50, status='comprado' where meta_id=$1 and nome='Sony A7S III'", [id]);
  const [item] = await como(A, "select preco_estimado::text e, preco_efetivo::text f, status from metas_financeiras_itens where nome='Sony A7S III'");
  assert.deepEqual([item.e, item.f, item.status], ["22000.00", "21500.50", "comprado"]);
  await falha(A, "update metas_financeiras_itens set link='javascript:alert(1)' where meta_id=$1", [id], /check/i);
  await falha(A, "update metas_financeiras_itens set status='perdido' where meta_id=$1", [id], /check/i);
  await falha(A, "update metas_financeiras_itens set preco_estimado=-1 where meta_id=$1", [id], /check/i);
  await como(A, "delete from metas_financeiras where id=$1", [id]);
  for (const tabela of ["metas_financeiras_itens", "metas_financeiras_lembretes", "metas_financeiras_movimentacoes"]) {
    assert.equal((await como(A, `select count(*)::int as n from ${tabela}`))[0].n, 0);
  }
});

test("lembretes: um por tipo e horário editável", async t => {
  const { db, como, falha } = await preparar();
  t.after(() => db.close());
  const [{ id }] = await como(A, "select public.metas_financeiras_criar($1::jsonb) as id", [JSON.stringify(dados)]);
  await como(A, "update metas_financeiras_lembretes set hora='08:30', ativo=false where meta_id=$1 and tipo='manha'", [id]);
  assert.equal((await como(A, "select hora::text h, ativo from metas_financeiras_lembretes where meta_id=$1 and tipo='manha'", [id]))[0].h, "08:30:00");
  await falha(A, "insert into metas_financeiras_lembretes (meta_id, tipo, hora) values ($1,'manha','09:00')", [id], /duplicate key|unico/i);
});

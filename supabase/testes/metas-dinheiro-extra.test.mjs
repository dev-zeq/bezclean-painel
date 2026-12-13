// "Dinheiro extra" em Postgres local (PGlite), sem tocar no Supabase.
// Uso: npm i @electric-sql/pglite && node --test supabase/testes/metas-dinheiro-extra.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
// Cópia mínima do que existe em produção: enums, a tabela agendamentos e o gatilho "estofados concluído = pago".
const base = `
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  insert into auth.users values ('${A}'), ('${B}');
  create type status_agendamento as enum ('agendado','confirmado','concluido','cancelado','provisorio');
  create type status_pagamento as enum ('pendente','parcial','pago');
  create table public.clientes (id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), nome text);
  create table public.apartamentos (id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), nome text);
  create table public.agendamentos (
    id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(),
    tipo text not null default 'estofados', status status_agendamento not null default 'agendado',
    status_pagamento status_pagamento not null default 'pendente', valor numeric not null default 0,
    cliente_id uuid, apartamento_id uuid, descricao_servico text, excluido_em timestamptz,
    inicio_em timestamptz not null default now(), updated_at timestamptz not null default now());
  create function public.agendamentos_estofados_concluido_pago() returns trigger language plpgsql as $$
    begin if new.tipo='estofados' and new.status='concluido' and new.status_pagamento='pendente' then new.status_pagamento:='pago'; end if; return new; end; $$;
  create trigger agendamentos_estofados_concluido_pago before insert or update of status, tipo on public.agendamentos
    for each row execute function public.agendamentos_estofados_concluido_pago();
  alter table public.clientes enable row level security; alter table public.apartamentos enable row level security; alter table public.agendamentos enable row level security;
  create policy c on public.clientes for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
  create policy ap on public.apartamentos for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
  create policy ag on public.agendamentos for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
  grant select, insert, update, delete on public.clientes, public.apartamentos, public.agendamentos to authenticated;
`;
const hojeSP = "(now() at time zone 'America/Sao_Paulo')::date";
const dados = { nome: "Projeto Câmera 2027", valor_total: 35000, meta_diaria: 350, saldo_inicial: 0, data_inicio: "2026-12-01", data_fim: "2027-03-10", dias_semana: [0, 1, 2, 3, 4, 5, 6] };

async function preparar() {
  const db = new PGlite();
  await db.exec(base);
  // dado antigo, anterior à migração: pago, mas sem data de recebimento
  await db.exec(`insert into public.agendamentos (owner_id, tipo, status, status_pagamento, valor) values ('${A}','faxina','concluido','pago',500)`);
  for (const f of ["20261201120000_metas_financeiras", "20261201200000_metas_distribuicao", "20261206100000_metas_recebimentos_dia_do_servico", "20261209120000_metas_pular_caixinha", "20261213120000_metas_dinheiro_extra"]) {
    await db.exec(await readFile(new URL(`../migrations/${f}.sql`, import.meta.url), "utf8"));
  }
  const como = (id, sql, params = []) => db.transaction(async tx => {
    if (id) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
    await tx.exec(id ? "set local role authenticated" : "set local role anon");
    return (await tx.query(sql, params)).rows;
  });
  const falha = async (id, sql, params, trecho) => {
    await assert.rejects(() => como(id, sql, params), e => { if (trecho) assert.match(String(e.message), trecho); return true; });
  };
  const [{ id: meta }] = await como(A, "select public.metas_financeiras_criar($1::jsonb) as id", [JSON.stringify(dados)]);
  await db.query("insert into public.metas_financeiras_distribuicao (owner_id, meta_id, inicio) values ($1,$2,$3)", [A, meta, "2026-12-01"]);
  // pagamento: cria um atendimento já pago hoje
  const pagar = (id, valor, extra = {}) => como(id, `insert into public.agendamentos (tipo, status, status_pagamento, valor, descricao_servico) values ($1,$2,$3,$4,$5) returning id`,
    [extra.tipo || "faxina", extra.status || "concluido", extra.pag || "pago", valor, extra.desc || "Serviço"]).then(r => r[0].id);
  return { db, como, falha, meta, pagar };
}

const ontemSP = "((now() at time zone 'America/Sao_Paulo')::date - 1)";
const guardado = (como, meta) => como(A, "select coalesce(sum(case tipo when 'deposito' then valor when 'retirada' then -valor else 0 end),0)::float g from metas_financeiras_movimentacoes where meta_id=$1", [meta]).then(r => r[0].g);

test("extra: depósito solto marcado como extra soma no total; padrão é não extra", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, observacao, extra) values ($1,'deposito',150,'Prêmio da corrida',true)", [meta]);
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor) values ($1,'deposito',100)", [meta]);
  assert.equal(await guardado(como, meta), 250);
  const linhas = await como(A, "select valor::float v, extra from metas_financeiras_movimentacoes where meta_id=$1 order by valor", [meta]);
  assert.deepEqual(linhas, [{ v: 100, extra: false }, { v: 150, extra: true }]);
});

test("extra: só depósito solto (nunca retirada, pulo ou depósito de fechamento)", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await falha(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, extra) values ($1,'retirada',10,true)", [meta], /metas_mov_extra/);
  await falha(A, `insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data, observacao, extra) values ($1,'pulo',0,${ontemSP},'Motivo',true)`, [meta], /metas_mov_extra/);
  await pagar(A, 400);
  const hoje = (await como(A, "select (now() at time zone 'America/Sao_Paulo')::date::text d"))[0].d;
  const r = (await como(A, "select metas_fechar_dia($1,$2::date,true) as r", [meta, hoje]))[0].r;
  // o depósito criado pelo fechamento não é extra e não pode virar extra
  const [dep] = await como(A, "select id, extra from metas_financeiras_movimentacoes where fechamento_id=$1", [r.fechamento_id]);
  assert.equal(dep.extra, false);
  await falha(A, "update metas_financeiras_movimentacoes set extra=true where id=$1", [dep.id], /metas_mov_extra/);
  // um extra também não pode ser ligado a um fechamento
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, extra) values ($1,'deposito',20,true)", [meta]);
  await falha(A, "update metas_financeiras_movimentacoes set fechamento_id=$1 where extra", [r.fechamento_id], /metas_mov_extra/);
});

test("extra: outra conta não enxerga nem marca o extra de quem não é dono", async t => {
  const { db, como, falha, meta } = await preparar();
  t.after(() => db.close());
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, extra) values ($1,'deposito',30,true)", [meta]);
  assert.deepEqual(await como(B, "select id from metas_financeiras_movimentacoes"), []);
  await falha(B, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, extra) values ($1,'deposito',30,true)", [meta]);
  await falha(null, "select extra from metas_financeiras_movimentacoes", []);
});

test("rollback tira a marca e mantém o dinheiro", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, extra) values ($1,'deposito',70,true)", [meta]);
  await db.exec(await readFile(new URL("../metas_dinheiro_extra_rollback.sql", import.meta.url), "utf8"));
  assert.equal(await guardado(como, meta), 70);
  await assert.rejects(() => db.query("select extra from public.metas_financeiras_movimentacoes"));
});

// "Pular caixinha" em Postgres local (PGlite), sem tocar no Supabase.
// Uso: npm i @electric-sql/pglite && node --test supabase/testes/metas-pular-caixinha.test.mjs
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
  for (const f of ["20261201120000_metas_financeiras", "20261201200000_metas_distribuicao", "20261206100000_metas_recebimentos_dia_do_servico", "20261209120000_metas_pular_caixinha"]) {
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
const pular = (como, meta, data, motivo, chave = null) =>
  como(A, `select metas_pular_caixinha($1, ${data}, $2, $3) as r`, [meta, motivo, chave]).then(r => r[0].r);

test("pular: grava tipo pulo, valor 0, data do dia e motivo; não soma ao guardado", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor) values ($1,'deposito',100)", [meta]);
  const r = await pular(como, meta, ontemSP, "  Conserto da máquina  ");
  assert.equal(r.motivo, "Conserto da máquina");
  const [mov] = await como(A, `select tipo, valor::float v, data = ${ontemSP} as ontem, observacao from metas_financeiras_movimentacoes where tipo='pulo'`);
  assert.deepEqual(mov, { tipo: "pulo", v: 0, ontem: true, observacao: "Conserto da máquina" });
  const [{ guardado }] = await como(A, "select sum(case tipo when 'deposito' then valor when 'retirada' then -valor else 0 end)::float guardado from metas_financeiras_movimentacoes where meta_id=$1", [meta]);
  assert.equal(guardado, 100);
});

test("pular: motivo obrigatório, sem dia futuro, dentro do prazo e uma vez por dia", async t => {
  const { db, como, falha, meta } = await preparar();
  t.after(() => db.close());
  await falha(A, `select metas_pular_caixinha($1, ${ontemSP}, $2)`, [meta, "  "], /motivo/);
  await falha(A, `select metas_pular_caixinha($1, ${ontemSP}, $2)`, [meta, null], /motivo/);
  await falha(A, `select metas_pular_caixinha($1, ${hojeSP} + 1, $2)`, [meta, "Feriado"], /futuro/);
  await falha(A, "select metas_pular_caixinha($1, '2026-11-20'::date, $2)", [meta, "Antes"], /fora do prazo/);
  await pular(como, meta, ontemSP, "Feriado");
  await falha(A, `select metas_pular_caixinha($1, ${ontemSP}, $2)`, [meta, "De novo"], /já foi pulada/);
  // direto na tabela também é barrado: valor diferente de 0, sem motivo, ou repetido
  await falha(A, `insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data, observacao) values ($1,'pulo',10,${hojeSP},'Motivo')`, [meta]);
  await falha(A, `insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data) values ($1,'pulo',0,${hojeSP})`, [meta]);
  await falha(A, `insert into metas_financeiras_movimentacoes (meta_id, tipo, valor, data, observacao) values ($1,'pulo',0,${ontemSP},'Outro')`, [meta]);
  // depósito e retirada continuam exigindo valor > 0
  await falha(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor) values ($1,'deposito',0)", [meta]);
  // mesma chave de idempotência não duplica
  const chave = "00000000-0000-4000-8000-0000000000cc";
  await pular(como, meta, hojeSP, "Hoje não", chave);
  await falha(A, `select metas_pular_caixinha($1, ${hojeSP} - 2, $2, $3)`, [meta, "Outro dia", chave]);
});

test("pular: só na própria meta (RLS) e anônimo não acessa", async t => {
  const { db, como, falha, meta } = await preparar();
  t.after(() => db.close());
  await falha(B, `select metas_pular_caixinha($1, ${ontemSP}, $2)`, [meta, "Não é minha"], /não encontrada/);
  await falha(null, `select metas_pular_caixinha($1, ${ontemSP}, $2)`, [meta, "Anônimo"]);
  await falha(null, `select metas_caixinha_referencia(${hojeSP})`, []);
});

test("referência: 50% dos serviços do dia na agenda, sem cancelados, provisórios ou excluídos", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  const meioDia = hoje + "T12:00:00-03:00";
  await como(A, `insert into agendamentos (tipo, status, status_pagamento, valor, inicio_em, excluido_em) values
    ('faxina','concluido','pago',300,$1,null), ('estofados','agendado','pendente',189.01,$1,null),
    ('faxina','cancelado','pendente',1000,$1,null), ('faxina','provisorio','pendente',1000,$1,null),
    ('faxina','confirmado','pendente',1000,$1,now()), ('faxina','confirmado','pendente',1000,$1::timestamptz + interval '1 day',null)`, [meioDia]);
  await como(B, "insert into agendamentos (tipo, status, valor, inicio_em) values ('faxina','confirmado',5000,$1)", [meioDia]);
  const [{ r }] = await como(A, "select metas_caixinha_referencia($1::date) r", [hoje]);
  assert.deepEqual({ servicos: Number(r.servicos), qtd: r.qtd, referencia: Number(r.referencia) }, { servicos: 989.01, qtd: 3, referencia: 494.51 });   // + o atendimento de 500 criado no preparar(); 494,505 arredonda para cima
  // o pulo devolve a mesma referência
  const p = await pular(como, meta, hojeSP, "Pagamento do aluguel");
  assert.equal(Number(p.referencia.referencia), 494.51);
});

test("rollback apaga só os pulos e volta as regras antigas", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  await como(A, "insert into metas_financeiras_movimentacoes (meta_id, tipo, valor) values ($1,'deposito',50)", [meta]);
  await pular(como, meta, ontemSP, "Feriado");
  await db.exec(await readFile(new URL("../metas_pular_caixinha_rollback.sql", import.meta.url), "utf8"));
  const linhas = await db.query("select tipo from public.metas_financeiras_movimentacoes").then(r => r.rows);
  assert.deepEqual(linhas, [{ tipo: "deposito" }]);
  await assert.rejects(() => db.query(`insert into public.metas_financeiras_movimentacoes (owner_id, meta_id, tipo, valor, observacao) values ('${A}', '${meta}', 'pulo', 0, 'x')`));
});

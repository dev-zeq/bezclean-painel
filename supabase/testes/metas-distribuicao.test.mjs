// Distribuição financeira das metas em Postgres local (PGlite), sem tocar no Supabase.
// Uso: npm i @electric-sql/pglite && node --test supabase/testes/metas-distribuicao.test.mjs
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
  for (const f of ["20261201120000_metas_financeiras", "20261201200000_metas_distribuicao", "20261206100000_metas_recebimentos_dia_do_servico"]) {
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

test("gatilho: pago_em preenchido ao pagar, limpo ao voltar, e dado antigo nunca entra", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  const [antigo] = await db.query("select pago_em from public.agendamentos").then(r => r.rows);
  assert.equal(antigo.pago_em, null);
  const [{ id }] = await como(A, "insert into public.agendamentos (tipo, valor) values ('faxina', 200) returning id");
  assert.equal((await como(A, "select pago_em from agendamentos where id=$1", [id]))[0].pago_em, null);
  await como(A, "update agendamentos set status='concluido', status_pagamento='pago' where id=$1", [id]);
  assert.ok((await como(A, "select pago_em from agendamentos where id=$1", [id]))[0].pago_em);
  const antes = (await como(A, "select pago_em from agendamentos where id=$1", [id]))[0].pago_em;
  await como(A, "update agendamentos set descricao_servico='editado' where id=$1", [id]);
  await como(A, "update agendamentos set status_pagamento='pago' where id=$1", [id]);
  assert.deepEqual((await como(A, "select pago_em from agendamentos where id=$1", [id]))[0].pago_em, antes); // reeditar não reata a data
  await como(A, "update agendamentos set status_pagamento='pendente' where id=$1", [id]);
  assert.equal((await como(A, "select pago_em from agendamentos where id=$1", [id]))[0].pago_em, null);
  // estofados: concluído vira pago pelo gatilho antigo e ganha a data
  const [{ id: est }] = await como(A, "insert into public.agendamentos (tipo, valor) values ('estofados', 300) returning id");
  await como(A, "update agendamentos set status='concluido' where id=$1", [est]);
  const r = (await como(A, "select status_pagamento::text s, pago_em from agendamentos where id=$1", [est]))[0];
  assert.equal(r.s, "pago"); assert.ok(r.pago_em);
  void meta;
});

test("recebimentos abertos: só pago, não cancelado, não excluído, não parcial e nada anterior à migração", async t => {
  const { db, como, meta, pagar } = await preparar();
  t.after(() => db.close());
  const ok = await pagar(A, 1000, { desc: "Sofá" });
  await pagar(A, 400, { pag: "pendente", status: "agendado" });         // orçamento/agendamento não recebido
  await pagar(A, 300, { pag: "parcial" });                               // parcial: valor recebido desconhecido
  await pagar(A, 250, { status: "cancelado" });
  const [{ id: lixo }] = await como(A, "insert into agendamentos (tipo, status, status_pagamento, valor) values ('faxina','concluido','pago',90) returning id");
  await como(A, "update agendamentos set excluido_em=now() where id=$1", [lixo]);
  await pagar(A, 0);                                                     // sem valor
  const abertos = await como(A, "select * from metas_recebimentos_abertos($1)", [meta]);
  assert.deepEqual(abertos.map(r => [r.agendamento_id, Number(r.valor)]), [[ok, 1000]]);
  assert.equal(abertos[0].nome, null);
});

test("fechar o dia: divide 35/65, credita despesas e não deixa contar duas vezes", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 1000); await pagar(A, 333.33);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  const r = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, hoje]))[0].r;
  assert.equal(r.total, 1333.33);
  assert.equal(r.despesas, 466.67);               // 35% arredondado
  assert.equal(r.meta, 866.66);                    // o resto: soma exata, sem centavo perdido
  assert.equal(r.despesas + r.meta, r.total);
  assert.equal(r.transferido, 0);
  assert.equal(r.recebimentos, 2);
  assert.equal((await como(A, "select count(*)::int n from metas_financeiras_recebimentos"))[0].n, 2);
  assert.equal((await como(A, "select sum(valor)::text s from metas_financeiras_reserva where tipo='credito'"))[0].s, "466.67");
  assert.equal((await como(A, "select count(*)::int n from metas_financeiras_movimentacoes"))[0].n, 0); // sem transferir, nada vai para a reserva da meta
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
  await falha(A, "select metas_fechar_dia($1,$2::date)", [meta, hoje], /Nenhum recebimento novo/);   // duas vezes não conta
  // novo pagamento no mesmo dia: fecha só o novo
  await pagar(A, 200);
  const r2 = (await como(A, "select metas_fechar_dia($1,$2::date,true,$3) as r", [meta, hoje, "11111111-1111-4111-8111-111111111111"]))[0].r;
  assert.equal(r2.total, 200); assert.equal(r2.transferido, 130);
  assert.equal((await como(A, "select count(*)::int n from metas_financeiras_fechamentos"))[0].n, 2);
});

test("transferência: parcial, total, sem passar do pendente, idempotente", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 1000);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  const { fechamento_id: fid } = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, hoje]))[0].r;
  const pend = async () => Number((await como(A, "select (f.valor_meta - coalesce(sum(m.valor),0))::text p from metas_financeiras_fechamentos f left join metas_financeiras_movimentacoes m on m.fechamento_id=f.id where f.id=$1 group by f.id", [fid]))[0].p);
  assert.equal(await pend(), 650);
  await como(A, "select metas_confirmar_transferencia($1, 200, $2)", [fid, "22222222-2222-4222-8222-222222222222"]);
  assert.equal(await pend(), 450);
  await falha(A, "select metas_confirmar_transferencia($1, 200, $2)", [fid, "22222222-2222-4222-8222-222222222222"], /duplicate key|chave/i); // repetido não duplica
  await falha(A, "select metas_confirmar_transferencia($1, 9999)", [fid], /entre R\$ 0,01/);
  await falha(A, "select metas_confirmar_transferencia($1, 0)", [fid], /entre R\$ 0,01/);
  const r = (await como(A, "select metas_confirmar_transferencia($1) as r", [fid]))[0].r;  // sem valor: tudo que falta
  assert.equal(r.transferido, 450); assert.equal(r.pendente, 0);
  await falha(A, "select metas_confirmar_transferencia($1)", [fid], /já foi confirmada/);
  assert.equal((await como(A, "select sum(valor)::text s from metas_financeiras_movimentacoes where meta_id=$1", [meta]))[0].s, "650.00");
});

test("desfazer: devolve os recebimentos à fila, e recusa se houve transferência", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 1000);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  const { fechamento_id: f1 } = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, hoje]))[0].r;
  await como(A, "select metas_desfazer_fechamento($1)", [f1]);
  assert.equal((await como(A, "select count(*)::int n from metas_financeiras_recebimentos"))[0].n, 0);
  assert.equal((await como(A, "select count(*)::int n from metas_financeiras_reserva"))[0].n, 0);
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 1); // voltou à fila
  const { fechamento_id: f2 } = (await como(A, "select metas_fechar_dia($1,$2::date,true) as r", [meta, hoje]))[0].r;
  await falha(A, "select metas_desfazer_fechamento($1)", [f2], /transferência registrada/);
  await como(A, "delete from metas_financeiras_movimentacoes where fechamento_id=$1", [f2]); // excluir o depósito libera o desfazer
  await como(A, "select metas_desfazer_fechamento($1)", [f2]);
  assert.equal((await como(A, "select count(*)::int n from metas_financeiras_fechamentos"))[0].n, 0);
});

test("proteção: fechamento, recebimentos e crédito automático não se editam à mão; ajuste manual sim", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 1000);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  const { fechamento_id: fid } = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, hoje]))[0].r;
  await falha(A, "delete from metas_financeiras_recebimentos", [], /Desfazer fechamento/);
  await falha(A, "update metas_financeiras_recebimentos set valor=1", [], /Desfazer fechamento/);
  await falha(A, "delete from metas_financeiras_fechamentos", [], /Desfazer fechamento/);
  await falha(A, "update metas_financeiras_fechamentos set valor_despesas=0", [], /Desfazer fechamento/);
  await falha(A, "delete from metas_financeiras_reserva where origem='fechamento'", [], /Desfazer fechamento/);
  // ajuste manual de despesas: livre
  const [{ id }] = await como(A, "insert into metas_financeiras_reserva (meta_id, tipo, valor, observacao) values ($1,'debito',120,'Combustível') returning id", [meta]);
  await como(A, "update metas_financeiras_reserva set valor=100 where id=$1", [id]);
  assert.equal((await como(A, "select sum(case when tipo='credito' then valor else -valor end)::text s from metas_financeiras_reserva where meta_id=$1", [meta]))[0].s, "250.00"); // 350 - 100
  await como(A, "delete from metas_financeiras_reserva where id=$1", [id]);
  void fid;
});

test("percentuais: soma 100, configuráveis, e o fechamento guarda o que valia na hora", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await falha(A, "update metas_financeiras_distribuicao set pct_despesas=40 where meta_id=$1", [meta], /metas_dist_soma/);
  await falha(A, "update metas_financeiras_distribuicao set pct_despesas=-5, pct_meta=105 where meta_id=$1", [meta], /check/i);
  await pagar(A, 1000);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  await como(A, "update metas_financeiras_distribuicao set pct_despesas=40, pct_meta=60 where meta_id=$1", [meta]);
  const r = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, hoje]))[0].r;
  assert.equal(r.despesas, 400); assert.equal(r.meta, 600);
  await como(A, "update metas_financeiras_distribuicao set pct_despesas=10, pct_meta=90 where meta_id=$1", [meta]);
  const f = (await como(A, "select pct_despesas::text d, pct_meta::text m from metas_financeiras_fechamentos"))[0];
  assert.deepEqual([f.d, f.m], ["40.00", "60.00"]);                       // fechamento antigo não muda
  // desativada: não fecha
  await como(A, "update metas_financeiras_distribuicao set ativa=false where meta_id=$1", [meta]);
  await pagar(A, 100);
  await falha(A, "select metas_fechar_dia($1,$2::date)", [meta, hoje], /não está ativa/);
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
});

test("datas: sem dia futuro, e antes do início da distribuição não conta", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 500);
  await falha(A, "select metas_fechar_dia($1,'2999-01-01')", [meta], /dia futuro/);
  await como(A, "update metas_financeiras_distribuicao set inicio='2999-01-01' where meta_id=$1", [meta]);
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
});

test("isolamento: outra conta não vê receitas, fechamentos nem fecha o dia alheio; visitante sem acesso", async t => {
  const { db, como, falha, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 1000);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  await como(A, "select metas_fechar_dia($1,$2::date)", [meta, hoje]);
  for (const t of ["metas_financeiras_distribuicao", "metas_financeiras_fechamentos", "metas_financeiras_recebimentos", "metas_financeiras_reserva"]) {
    assert.equal((await como(B, `select * from ${t}`)).length, 0, t);
    await falha(null, `select * from ${t}`, [], /permission denied/i);
  }
  assert.equal((await como(B, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
  await falha(B, "select metas_fechar_dia($1,$2::date)", [meta, hoje], /não está ativa/);
  await falha(null, "select metas_fechar_dia($1,$2::date)", [meta, hoje], /permission denied/i);
  // a conta B paga algo: nunca aparece para A
  await como(B, "insert into agendamentos (tipo, status, status_pagamento, valor) values ('faxina','concluido','pago',777)");
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
});

test("excluir a meta continua possível: a exclusão em cascata não esbarra nas proteções", async t => {
  const { db, como, meta, pagar } = await preparar();
  t.after(() => db.close());
  await pagar(A, 1000);
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  await como(A, "select metas_fechar_dia($1,$2::date,true)", [meta, hoje]);
  await como(A, "delete from metas_financeiras where id=$1", [meta]);
  for (const t of ["metas_financeiras_fechamentos", "metas_financeiras_recebimentos", "metas_financeiras_reserva", "metas_financeiras_movimentacoes"]) {
    assert.equal((await como(A, `select count(*)::int n from ${t}`))[0].n, 0, t);
  }
});

test("migração semeia a regra padrão para o Projeto Câmera 2027 já existente e é reversível", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(base);
  await db.exec(await readFile(new URL("../migrations/20261201120000_metas_financeiras.sql", import.meta.url), "utf8"));
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A]);
  await db.query("insert into public.metas_financeiras (owner_id, nome, valor_total, meta_diaria, data_inicio, data_fim) values ($1,'Projeto Câmera 2027',35000,350,'2026-12-01','2027-03-10'), ($1,'Outra',100,1,'2026-12-01','2026-12-31')", [A]);
  await db.exec(await readFile(new URL("../migrations/20261201200000_metas_distribuicao.sql", import.meta.url), "utf8"));
  const r = (await db.query("select m.nome, d.pct_despesas::text p, d.pct_meta::text q, d.inicio::text i from public.metas_financeiras_distribuicao d join public.metas_financeiras m on m.id=d.meta_id")).rows;
  assert.deepEqual(r, [{ nome: "Projeto Câmera 2027", p: "35.00", q: "65.00", i: "2026-12-01" }]);
  await db.exec(await readFile(new URL("../metas_distribuicao_rollback.sql", import.meta.url), "utf8"));
  assert.equal((await db.query("select count(*)::int n from information_schema.columns where table_name='agendamentos' and column_name='pago_em'")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int n from pg_tables where tablename like 'metas_financeiras_%' and tablename in ('metas_financeiras_fechamentos','metas_financeiras_reserva')")).rows[0].n, 0);
  await db.exec(await readFile(new URL("../migrations/20261201200000_metas_distribuicao.sql", import.meta.url), "utf8")); // reaplica sem erro
});

test("dia do recebimento: estofados marcados como pagos até 3 dias depois contam no dia do serviço", async t => {
  const { db, como, meta } = await preparar();
  t.after(() => db.close());
  const ontem = "(now() at time zone 'America/Sao_Paulo')::date - 1";
  const novo = (tipo, diasServico, diasPago, valor) => como(A,
    `insert into agendamentos (tipo, status, status_pagamento, valor, inicio_em, pago_em, descricao_servico)
     values ($1,'concluido','pago',$2, ((now() at time zone 'America/Sao_Paulo')::date + $3::int)::timestamp at time zone 'America/Sao_Paulo' + interval '10 hours',
                                      ((now() at time zone 'America/Sao_Paulo')::date + $4::int)::timestamp at time zone 'America/Sao_Paulo' + interval '11 hours', $5) returning id`,
    [tipo, valor, diasServico, diasPago, tipo + diasServico + ":" + diasPago]);
  await novo("estofados", -1, 0, 237);   // serviço de ontem, marcado hoje  -> ontem
  await novo("estofados", -3, 0, 100);   // 3 dias de atraso                 -> dia do serviço
  await novo("estofados", -4, 0, 90);    // 4 dias de atraso                 -> hoje (passou da tolerância)
  await novo("faxina", -1, 0, 350);      // faxina paga depois               -> hoje
  await novo("estofados", 1, 0, 70);     // pago antes do serviço            -> hoje
  await novo("estofados", 0, 0, 60);     // no mesmo dia                     -> hoje
  const r = await como(A, "select valor::int v, dia::text d, servico_dia::text s, (dia = (now() at time zone 'America/Sao_Paulo')::date)::boolean hoje, (dia = (now() at time zone 'America/Sao_Paulo')::date - 1)::boolean ontem, (dia = (now() at time zone 'America/Sao_Paulo')::date - 3)::boolean tres from metas_recebimentos_abertos($1) order by valor", [meta]);
  const porValor = Object.fromEntries(r.map(x => [x.v, x]));
  assert.equal(r.length, 6);
  assert.equal(porValor[237].ontem, true);
  assert.equal(porValor[100].tres, true);
  assert.equal(porValor[90].hoje, true);
  assert.equal(porValor[350].hoje, true);
  assert.equal(porValor[70].hoje, true);
  assert.equal(porValor[60].hoje, true);
  assert.equal(porValor[237].s, porValor[237].d);           // alocado ao dia do serviço
  assert.ok(porValor[90].s < porValor[90].d);                // passou da tolerância: dia ≠ dia do serviço (a tela explica com servico_dia)
  void ontem;
});

test("fechar o dia do serviço leva o pagamento marcado no dia seguinte; hoje fica só com o que é de hoje", async t => {
  const { db, como, meta, pagar } = await preparar();
  t.after(() => db.close());
  await como(A, `insert into agendamentos (tipo, status, status_pagamento, valor, inicio_em, pago_em)
    values ('estofados','concluido','pago',189, now() - interval '1 day', now() - interval '1 day'),
           ('estofados','concluido','pago',903, now() - interval '1 day', now())`);
  await pagar(A, 500);                                                    // hoje
  const ontem = (await como(A, "select ((now() at time zone 'America/Sao_Paulo')::date - 1)::text d"))[0].d;
  const hoje = (await como(A, `select ${hojeSP}::text d`))[0].d;
  const f1 = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, ontem]))[0].r;
  assert.equal(f1.total, 1092); assert.equal(f1.recebimentos, 2);        // 189 + 903 no dia do serviço
  const f2 = (await como(A, "select metas_fechar_dia($1,$2::date) as r", [meta, hoje]))[0].r;
  assert.equal(f2.total, 500); assert.equal(f2.recebimentos, 1);
  // a data real do pagamento fica guardada
  const real = await como(A, "select count(*)::int n from metas_financeiras_recebimentos where dia < (recebido_em at time zone 'America/Sao_Paulo')::date");
  assert.equal(real[0].n, 1);
});

test("a regra do dia não deixa contar duas vezes e respeita o início da distribuição", async t => {
  const { db, como, falha, meta } = await preparar();
  t.after(() => db.close());
  await como(A, `insert into agendamentos (tipo, status, status_pagamento, valor, inicio_em, pago_em)
    values ('estofados','concluido','pago',300, now() - interval '1 day', now())`);
  const ontem = (await como(A, "select ((now() at time zone 'America/Sao_Paulo')::date - 1)::text d"))[0].d;
  await como(A, "select metas_fechar_dia($1,$2::date)", [meta, ontem]);
  await falha(A, "select metas_fechar_dia($1,$2::date)", [meta, ontem], /Nenhum recebimento novo/);
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
  // pagamento marcado ANTES do início da distribuição continua de fora, mesmo com serviço depois
  await como(A, "update metas_financeiras_distribuicao set inicio = (now() at time zone 'America/Sao_Paulo')::date + 1 where meta_id=$1", [meta]);
  await como(A, `insert into agendamentos (tipo, status, status_pagamento, valor, inicio_em, pago_em)
    values ('estofados','concluido','pago',111, now() + interval '1 day', now())`);
  assert.equal((await como(A, "select count(*)::int n from metas_recebimentos_abertos($1)", [meta]))[0].n, 0);
});

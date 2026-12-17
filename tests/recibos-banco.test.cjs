const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");

let PGlite;
try {
  ({ PGlite } = require("@electric-sql/pglite"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}

const supabase = join(__dirname, "../supabase");
const migration = join(supabase, "migrations/20261217120000_recibos_agendamentos.sql");
const rollback = join(supabase, "recibos_agendamentos_rollback.sql");

test("Migração de recibos aplica RLS, mantém a sequência anual e reverte", {
  skip: PGlite ? false : "Requer @electric-sql/pglite"
}, async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;

    create table public.agendamentos (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null,
      status_pagamento text not null,
      pago_em timestamptz,
      excluido_em timestamptz
    );
    alter table public.agendamentos enable row level security;
    grant select, update on public.agendamentos to authenticated;
    create policy agenda_dono on public.agendamentos to authenticated
      using (owner_id = auth.uid());
  `);

  const a = "10000000-0000-4000-8000-000000000001";
  const b = "20000000-0000-4000-8000-000000000002";
  async function seed(owner, status) {
    const { rows: [row] } = await db.query(
      "insert into agendamentos (owner_id, status_pagamento) values ($1, $2) returning id", [owner, status]
    );
    return row.id;
  }
  const legacy = await seed(a, "pago");
  const second = await seed(b, "pago");
  const pending = await seed(a, "pendente");

  await db.exec(readFileSync(migration, "utf8"));
  const { rows: [{ year }] } = await db.query(
    "select extract(year from now() at time zone 'America/Sao_Paulo')::int as year"
  );
  await db.query("insert into recibos_sequencias values ($1, 133)", [year - 1]);

  const asUser = (owner, sql, params = [], role = "authenticated") => db.transaction(async tx => {
    await tx.exec("set local role " + role);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [owner]);
    return (await tx.query(sql, params)).rows;
  });
  const emit = (owner, id, method) => asUser(owner, "select * from emitir_recibo($1, $2)", [id, method]);

  await assert.rejects(emit(a, legacy, null), /Selecione a forma/);
  await assert.rejects(emit(a, legacy, "boleto"), /Selecione a forma/);
  await assert.rejects(emit(a, pending, "pix"), /precisa estar pago/);
  await assert.rejects(emit(b, legacy, "pix"), /precisa estar pago/);
  await assert.rejects(asUser(a, "select * from emitir_recibo($1, 'pix')", [legacy], "anon"), /permission denied/);
  await assert.rejects(asUser(a, "update agendamentos set forma_pagamento='boleto' where id=$1", [legacy]), /check constraint/);

  const [{ recibo_ano, recibo_numero, forma_pagamento, pago_em }] = await emit(a, legacy, "pix");
  assert.equal(recibo_ano, year);
  assert.equal(Number(recibo_numero), 1);
  assert.equal(forma_pagamento, "pix");
  assert.equal(pago_em, null);
  const [retry] = await emit(a, legacy, "dinheiro");
  assert.equal(retry.recibo_numero, recibo_numero);
  assert.equal(retry.forma_pagamento, "pix");
  assert.deepEqual(await asUser(b, "select * from recibos_agendamentos where agendamento_id=$1", [legacy]), []);
  await assert.rejects(asUser(a, "update recibos_agendamentos set recibo_numero=99"), /permission denied/);
  await assert.rejects(asUser(a, "select * from recibos_sequencias"), /permission denied/);

  const [next] = await emit(b, second, "cartao");
  assert.equal(Number(next.recibo_numero), 2);
  await db.query("delete from agendamentos where id=$1", [second]);
  const third = await seed(a, "pago");
  assert.equal(Number((await emit(a, third, "cartao"))[0].recibo_numero), 3);

  await db.exec(readFileSync(rollback, "utf8"));
  assert.equal((await db.query("select status_pagamento from agendamentos where id=$1", [legacy])).rows[0].status_pagamento, "pago");
  await assert.rejects(db.query("select forma_pagamento from agendamentos"), /does not exist/);
  await assert.rejects(db.query("select * from recibos_agendamentos"), /does not exist/);
});

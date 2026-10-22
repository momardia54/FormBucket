import { test } from "node:test"
import assert from "node:assert/strict"
import { capBySize, parseCursor, parseLimit } from "../app/server/api.server.ts"
import { foreignDatabaseReason } from "../app/server/migrate.server.ts"

const row = (seq: number, size: number) => ({ seq, id: `sub_${seq}`, form_id: "f", data: "x".repeat(size), meta: "{}", created_at: 0 })

test("cursor and limit parsing", () => {
  assert.equal(parseCursor(null), 0)
  assert.equal(parseCursor(""), 0)
  assert.equal(parseCursor("42"), 42)
  assert.equal(parseCursor(42), 42)
  assert.equal(parseCursor("-1"), null)
  assert.equal(parseCursor("1e3"), null)
  assert.equal(parseCursor("9".repeat(16)), null)
  assert.equal(parseLimit(null), 100)
  assert.equal(parseLimit("0"), 1)
  assert.equal(parseLimit("9999"), 500)
})

test("pull pages are capped by size but always hold one entry", () => {
  const small = [row(1, 10), row(2, 10)]
  assert.deepEqual(capBySize(small, 1000), { rows: small, trimmed: false })
  const big = [row(1, 600), row(2, 600), row(3, 600)]
  const capped = capBySize(big, 1000)
  assert.equal(capped.trimmed, true)
  assert.deepEqual(capped.rows.map((r) => r.seq), [1])
  // A single entry larger than the cap is still returned, so a consumer can never get stuck.
  assert.equal(capBySize([row(1, 5000)], 1000).rows.length, 1)
})

test("migrator refuses a database that belongs to another app", () => {
  assert.equal(foreignDatabaseReason(0, []), null) // brand new
  assert.equal(foreignDatabaseReason(0, ["d1_migrations", "_cf_KV", "sqlite_sequence"]), null)
  assert.equal(foreignDatabaseReason(0, ["forms", "submissions"]), null) // ours, applied by hand
  assert.equal(foreignDatabaseReason(3, ["users", "orders"]), null) // migrations already recorded
  assert.match(foreignDatabaseReason(0, ["users", "orders", "d1_migrations"]) ?? "", /another app \(users, orders\)/)
})

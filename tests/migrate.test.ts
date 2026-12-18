import { test } from "node:test"
import assert from "node:assert/strict"
import { ensureMigrated, resetMigratedForTests, type Migration } from "../app/server/migrate.server.ts"

const MIGRATIONS: Migration[] = [{ name: "0001_init.sql", sql: "CREATE TABLE forms (id TEXT)" }]

/** Minimal D1 stand-in: records every statement, can be told to fail. */
function fakeDb(opts: { failFirst?: boolean } = {}) {
  const applied = new Set<string>()
  const log: string[] = []
  let failures = opts.failFirst ? 1 : 0
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    async run() {
      log.push(sql)
      if (failures > 0) {
        failures--
        throw new Error("D1 is unavailable")
      }
      return { meta: { changes: 1 } }
    },
    async all() {
      log.push(sql)
      if (sql.startsWith("SELECT name FROM d1_migrations")) return { results: [...applied].map((name) => ({ name })) }
      return { results: [] }
    },
    sql,
    args,
  })
  const db = {
    prepare: (sql: string) => stmt(sql),
    async batch(list: { sql: string; args: unknown[] }[]) {
      for (const s of list) {
        log.push(s.sql)
        if (s.sql.startsWith("INSERT INTO d1_migrations")) applied.add(String(s.args[0]))
      }
      return []
    },
  }
  return { db: db as unknown as D1Database, log, applied }
}

test("a failed check is not remembered: the next request tries again", async () => {
  resetMigratedForTests()
  const { db, applied } = fakeDb({ failFirst: true })
  await assert.rejects(ensureMigrated(db, MIGRATIONS), /unavailable/)
  await ensureMigrated(db, MIGRATIONS)
  assert.ok(applied.has("0001_init.sql"))
})

test("concurrent requests each run their own check (no promise shared between requests)", async () => {
  resetMigratedForTests()
  const { db, log } = fakeDb()
  await Promise.all([ensureMigrated(db, MIGRATIONS), ensureMigrated(db, MIGRATIONS)])
  const creates = log.filter((s) => s.startsWith("CREATE TABLE IF NOT EXISTS d1_migrations")).length
  assert.equal(creates, 2)
})

test("after a success the isolate makes no more queries", async () => {
  resetMigratedForTests()
  const { db, log } = fakeDb()
  await ensureMigrated(db, MIGRATIONS)
  const before = log.length
  await ensureMigrated(db, MIGRATIONS)
  assert.equal(log.length, before)
})

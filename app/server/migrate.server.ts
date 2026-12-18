/**
 * Applies pending D1 migrations from inside the Worker.
 *
 * Installs made through the Cloudflare dashboard (Deploy button, "connect repository") build the app
 * but never run `wrangler d1 migrations apply`, so a new version could start against an old database.
 * Migrations are bundled into the Worker and applied on the first request instead, using the same
 * `d1_migrations` bookkeeping table as wrangler so both ways of migrating stay compatible.
 */
export type Migration = { name: string; sql: string }

/** Splits a migration file into single statements, dropping `--` comments. */
export function splitStatements(sql: string): string[] {
  return sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
}

const ALREADY_APPLIED = /already exists|duplicate column name/i

async function appliedNames(db: D1Database): Promise<Set<string>> {
  const res = await db.prepare("SELECT name FROM d1_migrations").all<{ name: string }>()
  return new Set(res.results.map((r) => r.name))
}

async function apply(db: D1Database, migration: Migration): Promise<void> {
  const statements = splitStatements(migration.sql)
  try {
    // One transaction: all statements and the bookkeeping row, or nothing.
    await db.batch([
      ...statements.map((s) => db.prepare(s)),
      db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(migration.name),
    ])
    return
  } catch (error) {
    // Another request may have applied it a moment ago.
    if ((await appliedNames(db)).has(migration.name)) return
    if (!ALREADY_APPLIED.test(String(error instanceof Error ? error.message : error))) throw error
  }

  // The database already contains part of this migration (for example it was applied by hand
  // without being recorded). Run the statements one by one, skipping what already exists.
  for (const statement of statements) {
    try {
      await db.prepare(statement).run()
    } catch (error) {
      if (!ALREADY_APPLIED.test(String(error instanceof Error ? error.message : error))) throw error
    }
  }
  await db.prepare("INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)").bind(migration.name).run()
}

/** Tables Wrangler, D1 and SQLite create on their own. They say nothing about which app owns a database. */
const SYSTEM_TABLE = /^(d1_migrations|_cf_.*|sqlite_.*)$/

/**
 * Refuses to migrate a database that already belongs to another app: none of our migrations is recorded, but it
 * holds tables, and none of them is ours. Binding the wrong database would otherwise add FormBucket's tables
 * to it. Returns the reason, or null when the database is empty or already FormBucket's.
 */
export function foreignDatabaseReason(applied: number, tables: string[]): string | null {
  if (applied > 0) return null
  const user = tables.filter((t) => !SYSTEM_TABLE.test(t))
  if (user.length === 0 || user.includes("forms")) return null
  const shown = user.slice(0, 5).join(", ") + (user.length > 5 ? ", ..." : "")
  return `The database bound as DB already contains tables from another app (${shown}). FormBucket will not change it. Bind an empty database, or the one FormBucket created.`
}

export class ForeignDatabaseError extends Error {}

// Only a finished result is kept per isolate, never a promise: Workers refuse to settle a promise for a request
// other than the one that created it, so a shared in-flight check fails every request that waits on it once the
// first request ends (a cancelled prefetch is enough), and the stuck promise would break the isolate for good.
// Requests that arrive before the first success each check for themselves; apply() tolerates the race.
let migrated = false

/** Cheap after the first success in an isolate. Safe to call on every request. */
export async function ensureMigrated(db: D1Database, migrations: Migration[]): Promise<void> {
  if (migrated) return
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)"
    )
    .run()
  const done = await appliedNames(db)
  const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>()
  // Count only our own migration names: another app's Wrangler migrations live in the same table.
  const ours = migrations.filter((m) => done.has(m.name)).length
  const foreign = foreignDatabaseReason(ours, tables.results.map((t) => t.name))
  if (foreign) throw new ForeignDatabaseError(foreign)
  for (const migration of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!done.has(migration.name)) await apply(db, migration)
  }
  migrated = true
}

/** For tests: forget that this isolate is up to date. */
export function resetMigratedForTests() {
  migrated = false
}

/** Response shown when the database cannot be brought up to date. */
export function migrationFailureResponse(request: Request, error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error)
  console.error("Database migration failed:", error)
  const isApi = new URL(request.url).pathname.startsWith("/api/") || request.method === "POST"
  if (isApi) {
    return new Response(JSON.stringify({ ok: false, error: "The database is being upgraded and is not ready. Try again shortly." }), {
      status: 503,
      headers: { "content-type": "application/json", "retry-after": "10" },
    })
  }
  const escaped = message.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>FormBucket database problem</title>
<body style="font-family:system-ui;max-width:560px;margin:15vh auto;padding:0 20px;line-height:1.5">
${
      error instanceof ForeignDatabaseError
        ? `<h1>This is not FormBucket's database</h1><p>${escaped}</p>`
        : `<h1>Database upgrade failed</h1>
<p>FormBucket could not update its database automatically. As a fallback, run this once from the project folder (use your Worker's name):</p>
<pre style="background:#eee;padding:12px;border-radius:8px;white-space:pre-wrap">npx wrangler d1 migrations apply &lt;worker-name&gt;-db --remote</pre>
<p>Details: <code>${escaped}</code></p>`
    }</body>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
  )
}

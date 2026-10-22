// Named readers of a form with a cursor stored on the server. The cursor is the `seq` of the last
// acknowledged submission. `seq` is one counter shared by every form: it only grows and has gaps.

export type Consumer = {
  name: string
  cursor: number
  created_at: number
  last_pull_at: number | null
  last_ack_at: number | null
}
export type ConsumerWithBacklog = Consumer & { pending: number }

export const CONSUMER_NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/

const COLUMNS = "name, cursor, created_at, last_pull_at, last_ack_at"

export async function latestCursor(env: Env, formId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COALESCE(MAX(seq), 0) AS m FROM submissions WHERE form_id = ?").bind(formId).first<{ m: number }>()
  return row?.m ?? 0
}

export async function listConsumers(env: Env, formId: string): Promise<ConsumerWithBacklog[]> {
  const res = await env.DB.prepare(
    `SELECT c.name, c.cursor, c.created_at, c.last_pull_at, c.last_ack_at,
       (SELECT COUNT(*) FROM submissions s WHERE s.form_id = c.form_id AND s.seq > c.cursor) AS pending
     FROM consumers c WHERE c.form_id = ? ORDER BY c.created_at ASC`
  )
    .bind(formId)
    .all<ConsumerWithBacklog>()
  return res.results
}

export function getConsumer(env: Env, formId: string, name: string): Promise<Consumer | null> {
  return env.DB.prepare(`SELECT ${COLUMNS} FROM consumers WHERE form_id = ? AND name = ?`).bind(formId, name).first<Consumer>()
}

/** Creates the consumer on first use. "latest" starts at the current end, "beginning" replays everything. */
export async function ensureConsumer(env: Env, formId: string, name: string, from: "beginning" | "latest"): Promise<Consumer> {
  const existing = await getConsumer(env, formId, name)
  if (existing) return existing
  const initial = from === "latest" ? await latestCursor(env, formId) : 0
  await env.DB.prepare("INSERT OR IGNORE INTO consumers (form_id, name, cursor, created_at) VALUES (?, ?, ?, ?)").bind(formId, name, initial, Date.now()).run()
  return (await getConsumer(env, formId, name))!
}

export async function notePull(env: Env, formId: string, name: string): Promise<void> {
  await env.DB.prepare("UPDATE consumers SET last_pull_at = ? WHERE form_id = ? AND name = ?").bind(Date.now(), formId, name).run()
}

/**
 * Moves the cursor forward (never back). With `expect`, the move only happens when the stored cursor still
 * equals it, so two workers sharing a consumer name cannot silently overwrite each other.
 * Returns the stored cursor afterwards, or null when the consumer does not exist or `expect` did not match.
 */
export async function ackConsumer(env: Env, formId: string, name: string, cursor: number, expect?: number): Promise<number | null> {
  const now = Date.now()
  const res = await env.DB.prepare(
    `UPDATE consumers SET cursor = MAX(cursor, ?1), last_ack_at = ?2
     WHERE form_id = ?3 AND name = ?4 AND (?5 IS NULL OR cursor = ?5) RETURNING cursor`
  )
    .bind(cursor, now, formId, name, expect ?? null)
    .first<{ cursor: number }>()
  return res?.cursor ?? null
}

/** Sets the cursor to any value up to the latest (moving back replays entries). Creates the consumer if needed. */
export async function setConsumerCursor(env: Env, formId: string, name: string, cursor: number, expect?: number): Promise<number | null> {
  if (expect !== undefined) {
    const res = await env.DB.prepare("UPDATE consumers SET cursor = ? WHERE form_id = ? AND name = ? AND cursor = ? RETURNING cursor")
      .bind(cursor, formId, name, expect)
      .first<{ cursor: number }>()
    return res?.cursor ?? null
  }
  await env.DB.prepare(
    `INSERT INTO consumers (form_id, name, cursor, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(form_id, name) DO UPDATE SET cursor = excluded.cursor`
  )
    .bind(formId, name, cursor, Date.now())
    .run()
  return cursor
}

/** The cursor that replays the last `n` entries of this form: the seq of the (n+1)-th newest, or 0. */
export async function cursorForBack(env: Env, formId: string, n: number): Promise<number> {
  const row = await env.DB.prepare("SELECT seq FROM submissions WHERE form_id = ? ORDER BY seq DESC LIMIT 1 OFFSET ?").bind(formId, n).first<{ seq: number }>()
  return row?.seq ?? 0
}

export async function deleteConsumer(env: Env, formId: string, name: string): Promise<boolean> {
  const res = await env.DB.prepare("DELETE FROM consumers WHERE form_id = ? AND name = ?").bind(formId, name).run()
  return res.meta.changes > 0
}

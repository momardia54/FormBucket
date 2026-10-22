import { safeJsonParse } from "./util.server"

export type SubmissionRow = {
  seq: number
  id: string
  form_id: string
  data: string
  meta: string
  created_at: number
}

export type SubmissionMeta = {
  country?: string | null
  device?: string
  referrer?: string | null
}

export type Submission = {
  seq: number
  id: string
  form_id: string
  data: Record<string, unknown>
  meta: SubmissionMeta
  created_at: number
}

const COLUMNS = "seq, id, form_id, data, meta, created_at"

export function parseSubmission(row: SubmissionRow): Submission {
  return {
    ...row,
    data: safeJsonParse<Record<string, unknown>>(row.data, {}),
    meta: safeJsonParse<SubmissionMeta>(row.meta, {}),
  }
}

/** The shape returned by the pull API, the webhook and the JSON export. Part of the public contract. */
export function publicSubmission(s: Submission) {
  return {
    id: s.id,
    seq: s.seq,
    form_id: s.form_id,
    created_at: new Date(s.created_at).toISOString(),
    data: s.data,
    meta: s.meta,
  }
}

export const PAGE_SIZE = 50

export type SubmissionPage = { rows: Submission[]; total: number; page: number; pageSize: number }

/** One page of a form's submissions, newest first, optionally filtered by text anywhere in the data. */
export async function listSubmissions(env: Env, formId: string, opts: { q?: string; page?: number }): Promise<SubmissionPage> {
  const q = (opts.q ?? "").trim().slice(0, 100)
  const page = Math.max(0, Math.min(opts.page ?? 0, 100_000))
  const where = "form_id = ?1 AND (?2 = '' OR instr(lower(data), lower(?2)) > 0 OR id = ?2)"
  const [rows, count] = await env.DB.batch([
    env.DB.prepare(`SELECT ${COLUMNS} FROM submissions WHERE ${where} ORDER BY seq DESC LIMIT ?3 OFFSET ?4`).bind(formId, q, PAGE_SIZE, page * PAGE_SIZE),
    env.DB.prepare(`SELECT COUNT(*) AS c FROM submissions WHERE ${where}`).bind(formId, q),
  ])
  return {
    rows: (rows.results as SubmissionRow[]).map(parseSubmission),
    total: (count.results[0] as { c: number }).c,
    page,
    pageSize: PAGE_SIZE,
  }
}

export async function getSubmission(env: Env, formId: string, id: string): Promise<Submission | null> {
  const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM submissions WHERE form_id = ? AND id = ?`).bind(formId, id).first<SubmissionRow>()
  return row ? parseSubmission(row) : null
}

/** The submissions just before and after this one (in table order: newest first), for previous/next. */
export async function neighbours(env: Env, formId: string, seq: number): Promise<{ newer: string | null; older: string | null }> {
  const [newer, older] = await env.DB.batch([
    env.DB.prepare("SELECT id FROM submissions WHERE form_id = ? AND seq > ? ORDER BY seq ASC LIMIT 1").bind(formId, seq),
    env.DB.prepare("SELECT id FROM submissions WHERE form_id = ? AND seq < ? ORDER BY seq DESC LIMIT 1").bind(formId, seq),
  ])
  return {
    newer: (newer.results[0] as { id: string } | undefined)?.id ?? null,
    older: (older.results[0] as { id: string } | undefined)?.id ?? null,
  }
}

export const MAX_BULK_DELETE = 100

export async function deleteSubmissions(env: Env, formId: string, ids: string[]): Promise<number> {
  const unique = [...new Set(ids)].slice(0, MAX_BULK_DELETE)
  if (unique.length === 0) return 0
  const res = await env.DB.batch(unique.map((id) => env.DB.prepare("DELETE FROM submissions WHERE form_id = ? AND id = ?").bind(formId, id)))
  return res.reduce((n, r) => n + r.meta.changes, 0)
}

export type SubmissionStats = { total: number; last7: number; prev7: number; last30: number; prev30: number }

export function statsStatement(env: Env, formId: string) {
  const now = Date.now()
  const day = 86_400_000
  return env.DB.prepare(
    `SELECT COUNT(*) AS total,
      COALESCE(SUM(created_at >= ?2), 0) AS last7, COALESCE(SUM(created_at >= ?3 AND created_at < ?2), 0) AS prev7,
      COALESCE(SUM(created_at >= ?4), 0) AS last30, COALESCE(SUM(created_at >= ?5 AND created_at < ?4), 0) AS prev30
     FROM submissions WHERE form_id = ?1`
  ).bind(formId, now - 7 * day, now - 14 * day, now - 30 * day, now - 60 * day)
}

/** Recent submission data, used to suggest fields and to find keys that are not in the schema. */
export async function recentData(env: Env, formId: string, limit = 50): Promise<Record<string, unknown>[]> {
  const res = await env.DB.prepare("SELECT data FROM submissions WHERE form_id = ? ORDER BY seq DESC LIMIT ?").bind(formId, limit).all<{ data: string }>()
  return res.results.map((r) => safeJsonParse<Record<string, unknown>>(r.data, {}))
}

/** Reads a form's submissions oldest first, in chunks, for the export. */
export async function* iterateSubmissions(env: Env, formId: string, max: number, chunk = 2000): AsyncGenerator<Submission[]> {
  let after = 0
  let seen = 0
  while (seen < max) {
    const res = await env.DB.prepare(`SELECT ${COLUMNS} FROM submissions WHERE form_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`)
      .bind(formId, after, Math.min(chunk, max - seen))
      .all<SubmissionRow>()
    if (res.results.length === 0) return
    seen += res.results.length
    after = res.results[res.results.length - 1].seq
    yield res.results.map(parseSubmission)
    if (res.results.length < chunk) return
  }
}

export function insertStatement(env: Env, s: Omit<Submission, "seq">) {
  return env.DB.prepare(`INSERT INTO submissions (id, form_id, data, meta, created_at) VALUES (?, ?, ?, ?, ?) RETURNING seq`).bind(
    s.id,
    s.form_id,
    JSON.stringify(s.data),
    JSON.stringify(s.meta),
    s.created_at
  )
}

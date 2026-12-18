// Pull API: /api/v1/*. Errors are always `{ error: { code, message } }`.
import { getForm, type FormConfig } from "./forms.server"
import { parseSubmission, publicSubmission, type SubmissionRow } from "./submissions.server"
import { authenticateKey, touchKey, type AuthenticatedKey } from "./keys.server"
import {
  ackConsumer,
  CONSUMER_NAME_RE,
  cursorForBack,
  deleteConsumer,
  ensureConsumer,
  getConsumer,
  latestCursor,
  listConsumers,
  notePull,
  setConsumerCursor,
} from "./consumers.server"
import { json, safeJsonParse } from "./util.server"

const DEFAULT_LIMIT = 100
const MAX_LIMIT = 500
const MAX_WAIT_SECONDS = 25
const POLL_INTERVAL_MS = 1500
/** A page stops growing past this many bytes of submission JSON (it always holds at least one entry). */
export const MAX_RESPONSE_BYTES = 5_000_000

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "Authorization, Content-Type, X-API-Key",
  "access-control-max-age": "86400",
}

function reply(body: unknown, status = 200): Response {
  return json(body, { status, headers: { ...CORS, "cache-control": "no-store" } })
}

function apiError(status: number, code: string, message: string): Response {
  return reply({ error: { code, message } }, status)
}

const methodNotAllowed = (allowed: string) => apiError(405, "method_not_allowed", `Use ${allowed}`)

// ---- parameters ----------------------------------------------------------------

/** A cursor is a whole number as a string. Empty means 0. Returns null when invalid. */
export function parseCursor(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return 0
  const s = String(value)
  if (!/^\d{1,15}$/.test(s)) return null
  return Number(s)
}

export function parseLimit(value: string | null): number {
  const n = Number(value)
  if (!value || !Number.isFinite(n)) return DEFAULT_LIMIT
  return Math.min(Math.max(Math.floor(n), 1), MAX_LIMIT)
}

function parseWait(value: string | null): number {
  return Math.min(Math.max(Number(value ?? 0) || 0, 0), MAX_WAIT_SECONDS)
}

const truthy = (v: string | null) => ["1", "true", "yes"].includes((v ?? "").toLowerCase())

// ---- reading ---------------------------------------------------------------------

type Page = { rows: SubmissionRow[]; hasMore: boolean }

/** Trims a page so the response stays under MAX_RESPONSE_BYTES. Always keeps the first row. */
export function capBySize(rows: SubmissionRow[], maxBytes = MAX_RESPONSE_BYTES): { rows: SubmissionRow[]; trimmed: boolean } {
  let bytes = 0
  for (let i = 0; i < rows.length; i++) {
    bytes += rows[i].data.length + rows[i].meta.length + 200
    if (bytes > maxBytes && i > 0) return { rows: rows.slice(0, i), trimmed: true }
  }
  return { rows, trimmed: false }
}

async function readAfter(env: Env, formId: string, after: number, limit: number, since: number | null): Promise<Page> {
  const res = await env.DB.prepare(
    `SELECT seq, id, form_id, data, meta, created_at FROM submissions
     WHERE form_id = ? AND seq > ? AND created_at >= ? ORDER BY seq ASC LIMIT ?`
  )
    .bind(formId, after, since ?? 0, limit + 1)
    .all<SubmissionRow>()
  const more = res.results.length > limit
  const capped = capBySize(more ? res.results.slice(0, limit) : res.results)
  return { rows: capped.rows, hasMore: more || capped.trimmed }
}

/** Reads new rows, optionally holding the request open (long polling) until some arrive. */
async function readWithWait(env: Env, formId: string, after: number, limit: number, since: number | null, waitSeconds: number): Promise<Page> {
  const deadline = Date.now() + waitSeconds * 1000
  for (;;) {
    const page = await readAfter(env, formId, after, limit, since)
    if (page.rows.length > 0 || Date.now() + POLL_INTERVAL_MS >= deadline) return page
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS))
  }
}

function envelope(page: Page, fallbackCursor: number) {
  const cursor = page.rows.length > 0 ? page.rows[page.rows.length - 1].seq : fallbackCursor
  return { data: page.rows.map((r) => publicSubmission(parseSubmission(r))), cursor: String(cursor), has_more: page.hasMore }
}

function formJson(f: FormConfig) {
  return {
    id: f.id,
    name: f.name,
    site_id: f.site_id,
    enabled: f.enabled,
    schema_enforced: f.schema_enforced,
    unknown_fields: f.unknown_fields,
    fields: f.fields,
  }
}

const consumerJson = (c: { name: string; cursor: number; created_at: number; last_pull_at: number | null; last_ack_at: number | null }) => ({
  name: c.name,
  cursor: String(c.cursor),
  created_at: c.created_at,
  last_pull_at: c.last_pull_at,
  last_ack_at: c.last_ack_at,
})

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text().catch(() => "")
  const parsed = safeJsonParse<unknown>(text, {})
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
}

/** Optional compare-and-set: `expect` in the body or query must equal the stored cursor. */
function parseExpect(raw: unknown): number | undefined | null {
  if (raw === undefined || raw === null || raw === "") return undefined
  return parseCursor(raw)
}

// ---- router ------------------------------------------------------------------------

export async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS })

  const key = await authenticateKey(request, env)
  if (!key) return apiError(401, "unauthorized", "Missing or invalid API key. Send it as `Authorization: Bearer fbk_...`.")
  const touch = touchKey(env, key)
  if (touch) ctx.waitUntil(touch)

  const url = new URL(request.url)
  const parts = url.pathname.replace(/^\/api\/v1\/?/, "").split("/").filter(Boolean).map(decodeURIComponent)
  const method = request.method

  if (parts[0] === "forms" && parts.length === 1) {
    if (method !== "GET") return methodNotAllowed("GET")
    return listFormsResponse(env, key)
  }
  if (parts[0] !== "forms" || parts.length < 2) return apiError(404, "not_found", "Unknown endpoint")

  const formId = parts[1]
  if (key.form_id && key.form_id !== formId) return apiError(403, "forbidden", "This API key cannot access that form")
  const form = await getForm(env, formId)
  if (!form) return apiError(404, "form_not_found", "Form not found")
  const rest = parts.slice(2)

  // GET /forms/:id
  if (rest.length === 0) {
    if (method !== "GET") return methodNotAllowed("GET")
    return reply({ ...formJson(form), latest_cursor: String(await latestCursor(env, form.id)) })
  }

  if (rest[0] === "submissions") {
    if (method !== "GET") return methodNotAllowed("GET")
    if (rest.length === 2) return submissionResponse(env, form.id, rest[1])
    if (rest.length > 2) return apiError(404, "not_found", "Unknown endpoint")

    // GET /forms/:id/submissions?after=&limit=&since=&wait=
    const after = parseCursor(url.searchParams.get("after"))
    if (after === null) return apiError(400, "invalid_cursor", "`after` must be a cursor returned by this API")
    const sinceParam = url.searchParams.get("since")
    const since = sinceParam ? Date.parse(sinceParam) : null
    if (sinceParam && Number.isNaN(since)) return apiError(400, "invalid_since", "`since` must be an ISO 8601 date")
    const page = await readWithWait(env, form.id, after, parseLimit(url.searchParams.get("limit")), since, parseWait(url.searchParams.get("wait")))
    return reply(envelope(page, after))
  }

  if (rest[0] === "consumers") return consumersRoute(request, env, key, form, rest.slice(1), url)

  return apiError(404, "not_found", "Unknown endpoint")
}

async function listFormsResponse(env: Env, key: AuthenticatedKey): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT f.id, f.name, f.site_id, f.enabled, f.schema_enforced, f.fields, f.unknown_fields, f.created_at,
       (SELECT COUNT(*) FROM submissions s WHERE s.form_id = f.id) AS submissions
     FROM forms f WHERE (?1 IS NULL OR f.id = ?1) ORDER BY f.created_at ASC`
  )
    .bind(key.form_id)
    .all<{ id: string; name: string; site_id: string; enabled: number; schema_enforced: number; fields: string; unknown_fields: string; created_at: number; submissions: number }>()
  return reply({
    data: rows.results.map((f) => ({
      id: f.id,
      name: f.name,
      site_id: f.site_id,
      enabled: f.enabled === 1,
      schema_enforced: f.schema_enforced === 1,
      unknown_fields: f.unknown_fields,
      fields: safeJsonParse(f.fields, []),
      submissions: f.submissions,
      created_at: new Date(f.created_at).toISOString(),
    })),
  })
}

async function submissionResponse(env: Env, formId: string, id: string): Promise<Response> {
  const row = await env.DB.prepare("SELECT seq, id, form_id, data, meta, created_at FROM submissions WHERE form_id = ? AND id = ?")
    .bind(formId, id)
    .first<SubmissionRow>()
  if (!row) return apiError(404, "not_found", "Submission not found")
  return reply(publicSubmission(parseSubmission(row)))
}

async function consumersRoute(request: Request, env: Env, key: AuthenticatedKey, form: FormConfig, rest: string[], url: URL): Promise<Response> {
  const method = request.method
  const needsConsume = () =>
    key.permission === "consume" ? null : apiError(403, "insufficient_permission", "This is a read key. Pulling, acknowledging, resetting and deleting consumers need a consume key.")

  // GET /forms/:id/consumers
  if (rest.length === 0) {
    if (method !== "GET") return methodNotAllowed("GET")
    const list = await listConsumers(env, form.id)
    return reply({ data: list.map((c) => ({ ...consumerJson(c), pending: c.pending })) })
  }

  const name = rest[0]
  if (!CONSUMER_NAME_RE.test(name)) return apiError(400, "invalid_consumer", "Consumer names may contain letters, numbers, `_`, `-` and `.` (max 64)")
  const action = rest[1]
  if (rest.length > 2) return apiError(404, "not_found", "Unknown endpoint")

  if (!action) {
    if (method === "DELETE") {
      const denied = needsConsume()
      if (denied) return denied
      await deleteConsumer(env, form.id, name)
      return reply({ ok: true })
    }
    if (method !== "GET") return methodNotAllowed("GET or DELETE")
    const c = await getConsumer(env, form.id, name)
    if (!c) return apiError(404, "consumer_not_found", "Consumer not found. It is created on its first pull.")
    return reply({ ...consumerJson(c), latest_cursor: String(await latestCursor(env, form.id)) })
  }

  if (action === "pull") {
    if (method !== "GET" && method !== "POST") return methodNotAllowed("GET or POST")
    const denied = needsConsume()
    if (denied) return denied
    const consumer = await ensureConsumer(env, form.id, name, url.searchParams.get("from") === "latest" ? "latest" : "beginning")
    const page = await readWithWait(env, form.id, consumer.cursor, parseLimit(url.searchParams.get("limit")), null, parseWait(url.searchParams.get("wait")))
    const body = envelope(page, consumer.cursor)

    let acked = consumer.cursor
    if (truthy(url.searchParams.get("ack")) && page.rows.length > 0) {
      acked = (await ackConsumer(env, form.id, name, page.rows[page.rows.length - 1].seq)) ?? acked
    }
    await notePull(env, form.id, name)
    return reply({ ...body, consumer: { name, acked_cursor: String(acked) } })
  }

  if (action === "ack") {
    if (method !== "POST") return methodNotAllowed("POST")
    const denied = needsConsume()
    if (denied) return denied
    const body = url.searchParams.has("cursor") ? {} : await readBody(request)
    const raw = url.searchParams.get("cursor") ?? body.cursor
    const cursor = raw === undefined || raw === null ? null : parseCursor(raw)
    if (cursor === null) return apiError(400, "invalid_cursor", 'Send `{ "cursor": "<cursor from the last pull>" }`')
    const expect = parseExpect(url.searchParams.get("expect") ?? body.expect)
    if (expect === null) return apiError(400, "invalid_expect", "`expect` must be a cursor value")
    if (cursor > (await latestCursor(env, form.id))) return apiError(400, "invalid_cursor", "Cursor is ahead of the latest submission")

    const stored = await ackConsumer(env, form.id, name, cursor, expect)
    if (stored === null) {
      const exists = await getConsumer(env, form.id, name)
      if (!exists) return apiError(404, "consumer_not_found", "Pull first to create the consumer")
      return apiError(409, "cursor_conflict", `The consumer's cursor is ${exists.cursor}, not ${expect}. Another worker moved it.`)
    }
    return reply({ ok: true, name, acked_cursor: String(stored) })
  }

  if (action === "reset") {
    if (method !== "POST") return methodNotAllowed("POST")
    const denied = needsConsume()
    if (denied) return denied
    const body = await readBody(request)
    if (body.cursor !== undefined && body.back !== undefined) return apiError(400, "invalid_reset", "Send either `cursor` or `back`, not both")
    const expect = parseExpect(body.expect)
    if (expect === null) return apiError(400, "invalid_expect", "`expect` must be a cursor value")
    const latest = await latestCursor(env, form.id)

    let target: number
    if (body.back !== undefined) {
      // The counter is shared by all forms and has gaps, so "the last N" cannot be `latest - N`.
      const n = Number(body.back)
      if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return apiError(400, "invalid_back", "`back` must be a whole number of entries between 1 and 1000000")
      target = await cursorForBack(env, form.id, n)
    } else if (body.cursor === "latest") target = latest
    else if (body.cursor === undefined || body.cursor === "beginning") target = 0
    else {
      const parsed = parseCursor(body.cursor)
      if (parsed === null) return apiError(400, "invalid_cursor", '`cursor` must be "beginning", "latest" or a cursor value')
      // A cursor past the newest entry would silently skip everything that arrives before the counter catches up.
      if (parsed > latest) return apiError(400, "invalid_cursor", `Cursor is ahead of the latest submission (latest is ${latest})`)
      target = parsed
    }

    const stored = await setConsumerCursor(env, form.id, name, target, expect)
    if (stored === null) {
      const exists = await getConsumer(env, form.id, name)
      if (!exists) return apiError(404, "consumer_not_found", "`expect` needs an existing consumer. Pull first, or leave `expect` out.")
      return apiError(409, "cursor_conflict", `The consumer's cursor is ${exists.cursor}, not ${expect}. Another worker moved it.`)
    }
    return reply({ ok: true, name, acked_cursor: String(stored), latest_cursor: String(latest) })
  }

  return apiError(404, "not_found", "Unknown endpoint")
}

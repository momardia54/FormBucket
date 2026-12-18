import { effectiveSelection, pickFields, pickMeta } from "../lib/field-selection"
import { getForm, type FormConfig } from "./forms.server"
import { publicSubmission, type Submission } from "./submissions.server"
import { hmacHex, newId, randomString } from "./util.server"

/** Delay before retry N (attempt 1 fails: wait 1 min, ...). 6 attempts in total. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000]
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1
const REQUEST_TIMEOUT_MS = 10_000

export const newWebhookSecret = () => `whsec_${randomString(32)}`

export function buildPayload(form: Pick<FormConfig, "id" | "name">, submission: Submission, event = "submission.created", selection: string[] | null = null) {
  const pub = publicSubmission(submission)
  return { event, form: { id: form.id, name: form.name }, submission: selection ? { ...pub, data: pickFields(pub.data, selection), meta: pickMeta(pub.meta, selection) } : pub }
}

/** `sha256=` + HMAC-SHA256(secret, `${timestamp}.${body}`). Part of the public contract. */
export async function signPayload(secret: string, timestamp: string, body: string): Promise<string> {
  return `sha256=${await hmacHex(secret, `${timestamp}.${body}`)}`
}

export type SendResult = { ok: boolean; status: number | null; error: string | null; ms: number }

async function send(form: Pick<FormConfig, "webhook_secret" | "webhook_headers">, url: string, deliveryId: string, event: string, body: string): Promise<SendResult> {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const headers = new Headers({ "content-type": "application/json", "user-agent": "FormBucket-Webhook/1.0" })
  for (const [k, v] of Object.entries(form.webhook_headers ?? {})) {
    try {
      headers.set(k, v)
    } catch {}
  }
  headers.set("x-formbucket-event", event)
  headers.set("x-formbucket-delivery", deliveryId)
  headers.set("x-formbucket-timestamp", timestamp)
  if (form.webhook_secret) headers.set("x-formbucket-signature", await signPayload(form.webhook_secret, timestamp, body))

  const started = Date.now()
  try {
    const res = await fetch(url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    await res.arrayBuffer().catch(() => {}) // drain so the connection can be reused
    const ms = Date.now() - started
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, error: null, ms }
    const hint = res.status >= 300 && res.status < 400 ? " (redirects are not followed; use the final URL)" : ""
    return { ok: false, status: res.status, error: `The endpoint answered HTTP ${res.status}${hint}`, ms }
  } catch (e) {
    const message = e instanceof Error ? (e.name === "TimeoutError" ? `No answer within ${REQUEST_TIMEOUT_MS / 1000} seconds` : e.message) : String(e)
    return { ok: false, status: null, error: message.slice(0, 300), ms: Date.now() - started }
  }
}

/** Prepared INSERT for a pending delivery. */
export function deliveryInsert(env: Env, form: FormConfig, submission: Submission) {
  const id = newId("whd")
  const now = Date.now()
  const stmt = env.DB.prepare(
    `INSERT INTO webhook_deliveries (id, form_id, submission_id, event, url, payload, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'submission.created', ?, ?, 'pending', 0, ?, ?, ?)`
  ).bind(id, form.id, submission.id, form.webhook_url, JSON.stringify(buildPayload(form, submission, "submission.created", effectiveSelection(form, form.webhook_fields))), now, now, now)
  return { id, stmt }
}

/** Tries one delivery. Safe to call concurrently: the row is claimed first. */
export async function attemptDelivery(env: Env, deliveryId: string): Promise<void> {
  const now = Date.now()
  const claim = await env.DB.prepare(
    `UPDATE webhook_deliveries SET next_attempt_at = ?, updated_at = ?
     WHERE id = ? AND status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)`
  )
    .bind(now + 2 * 60_000, now, deliveryId, now)
    .run()
  if (claim.meta.changes === 0) return

  const row = await env.DB.prepare("SELECT id, form_id, url, payload, event, attempts FROM webhook_deliveries WHERE id = ?")
    .bind(deliveryId)
    .first<{ id: string; form_id: string; url: string; payload: string; event: string; attempts: number }>()
  if (!row) return
  const form = await getForm(env, row.form_id)
  if (!form) return

  const result = await send(form, row.url, row.id, row.event, row.payload)
  const attempts = row.attempts + 1
  const done = Date.now()
  if (result.ok) {
    await env.DB.prepare(
      "UPDATE webhook_deliveries SET status = 'success', attempts = ?, response_status = ?, error = NULL, next_attempt_at = NULL, updated_at = ? WHERE id = ?"
    )
      .bind(attempts, result.status, done, row.id)
      .run()
    return
  }
  const exhausted = attempts >= MAX_ATTEMPTS
  await env.DB.prepare("UPDATE webhook_deliveries SET status = ?, attempts = ?, response_status = ?, error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?")
    .bind(exhausted ? "failed" : "pending", attempts, result.status, result.error, exhausted ? null : done + RETRY_DELAYS_MS[attempts - 1], done, row.id)
    .run()
}

/** Cron entry point: retry everything that is due. */
export async function processDueDeliveries(env: Env): Promise<number> {
  const due = await env.DB.prepare("SELECT id FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at ASC LIMIT 25")
    .bind(Date.now())
    .all<{ id: string }>()
  await Promise.all(due.results.map((r) => attemptDelivery(env, r.id)))
  return due.results.length
}

/** Manual resend from the dashboard: reset the attempts and try right away. */
export async function resendDelivery(env: Env, formId: string, deliveryId: string): Promise<boolean> {
  const now = Date.now()
  const res = await env.DB.prepare(
    "UPDATE webhook_deliveries SET status = 'pending', attempts = 0, next_attempt_at = ?, error = NULL, updated_at = ? WHERE id = ? AND form_id = ? AND event != 'test'"
  )
    .bind(now, now, deliveryId, formId)
    .run()
  if (res.meta.changes === 0) return false
  await attemptDelivery(env, deliveryId)
  return true
}

/** Sends a sample payload right away and logs it. No retries. */
export async function sendTestWebhook(env: Env, form: FormConfig): Promise<SendResult> {
  if (!form.webhook_url) return { ok: false, status: null, error: "Save a webhook URL first", ms: 0 }
  const now = Date.now()
  const sample: Submission = {
    seq: 0,
    id: "sub_test",
    form_id: form.id,
    created_at: now,
    data: Object.fromEntries((form.fields.length ? form.fields : [{ name: "email" }, { name: "message" }]).map((f) => [f.name, "test"])),
    meta: { country: "US", device: "desktop", referrer: "example.com" },
  }
  const id = newId("whd")
  const body = JSON.stringify(buildPayload(form, sample, "test", effectiveSelection(form, form.webhook_fields)))
  const result = await send(form, form.webhook_url, id, "test", body)
  await env.DB.prepare(
    `INSERT INTO webhook_deliveries (id, form_id, submission_id, event, url, payload, status, attempts, response_status, error, created_at, updated_at)
     VALUES (?, ?, NULL, 'test', ?, ?, ?, 1, ?, ?, ?, ?)`
  )
    .bind(id, form.id, form.webhook_url, body, result.ok ? "success" : "failed", result.status, result.error, now, now)
    .run()
  return result
}

export type DeliveryStatus = "pending" | "success" | "failed"
export type Delivery = {
  id: string
  event: string
  url: string
  status: DeliveryStatus
  attempts: number
  response_status: number | null
  error: string | null
  next_attempt_at: number | null
  created_at: number
  updated_at: number
  submission_id: string | null
}

const DELIVERY_COLUMNS = "id, event, url, status, attempts, response_status, error, next_attempt_at, created_at, updated_at, submission_id"

export async function listDeliveries(env: Env, formId: string, status: DeliveryStatus | null, limit = 50) {
  const [rows, counts] = await env.DB.batch([
    env.DB.prepare(`SELECT ${DELIVERY_COLUMNS} FROM webhook_deliveries WHERE form_id = ?1 AND (?2 IS NULL OR status = ?2) ORDER BY created_at DESC LIMIT ?3`).bind(formId, status, limit),
    env.DB.prepare("SELECT status, COUNT(*) AS c FROM webhook_deliveries WHERE form_id = ? GROUP BY status").bind(formId),
  ])
  const byStatus = { pending: 0, success: 0, failed: 0 }
  for (const r of counts.results as { status: DeliveryStatus; c: number }[]) byStatus[r.status] = r.c
  return { rows: rows.results as Delivery[], counts: byStatus }
}

export async function deliveriesForSubmission(env: Env, formId: string, submissionId: string): Promise<Delivery[]> {
  const res = await env.DB.prepare(`SELECT ${DELIVERY_COLUMNS} FROM webhook_deliveries WHERE form_id = ? AND submission_id = ? ORDER BY created_at DESC LIMIT 10`)
    .bind(formId, submissionId)
    .all<Delivery>()
  return res.results
}

// Email notifications: settings, delivery rows, sending and retries. Modelled on webhook.server.ts.
import { isEmailAddress, type EmailSettingsValue } from "~/lib/email-config"
import type { FormConfig } from "./forms.server"
import { publicSubmission, type Submission } from "./submissions.server"
import { MAX_ATTEMPTS, RETRY_DELAYS_MS } from "./webhook.server"
import { newId, safeJsonParse } from "./util.server"
import { buildMessage } from "./email/message.server"
import { emailSubject, renderHtml, renderText, type EmailPayload } from "./email/render.server"
import { sendViaSmtp } from "./email/smtp.server"

export type EmailSettings = Omit<EmailSettingsValue, "password" | "security"> & { security: EmailSettingsValue["security"]; updated_at: number }
type StoredSettings = EmailSettings & { password: string }

const DEFAULTS: StoredSettings = { host: "", port: 587, security: "starttls", username: "", password: "", from_address: "", from_name: "", updated_at: 0 }

async function loadSettings(env: Env): Promise<StoredSettings> {
  const row = await env.DB.prepare("SELECT host, port, security, username, password, from_address, from_name, updated_at FROM email_settings WHERE id = 1").first<StoredSettings>()
  return row ?? DEFAULTS
}

/** Settings for the dashboard. The password never leaves the server: only whether one is stored. */
export async function getEmailSettings(env: Env): Promise<EmailSettings & { has_password: boolean }> {
  const { password, ...rest } = await loadSettings(env)
  return { ...rest, has_password: password !== "" }
}

/** A blank password keeps the stored one. */
export async function saveEmailSettings(env: Env, s: EmailSettingsValue): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO email_settings (id, host, port, security, username, password, from_address, from_name, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET host = excluded.host, port = excluded.port, security = excluded.security,
       username = excluded.username, from_address = excluded.from_address, from_name = excluded.from_name,
       updated_at = excluded.updated_at,
       password = CASE WHEN excluded.password = '' THEN email_settings.password ELSE excluded.password END`
  )
    .bind(s.host, s.port, s.security, s.username, s.password, s.from_address, s.from_name, Date.now())
    .run()
}

export const emailConfigured = (s: Pick<EmailSettings, "host" | "port" | "from_address">) => Boolean(s.host && s.port && s.from_address)

export type EmailSendResult = { ok: boolean; code: number | null; error: string | null }

function ehloName(origin: string): string {
  try {
    const h = new URL(origin).hostname
    return /^[a-z0-9.-]+$/i.test(h) && !/^\d+(\.\d+){3}$/.test(h) ? h : "formbucket.local"
  } catch {
    return "formbucket.local"
  }
}

async function deliver(s: StoredSettings, to: string[], payload: EmailPayload): Promise<EmailSendResult> {
  if (!emailConfigured(s)) return { ok: false, code: null, error: "Mail server not set up" }
  const message = buildMessage({
    fromAddress: s.from_address,
    fromName: s.from_name,
    to,
    replyTo: payload.reply_to,
    subject: emailSubject(payload.form.name),
    text: renderText(payload),
    html: renderHtml(payload),
  })
  const res = await sendViaSmtp(
    { host: s.host, port: s.port, security: s.security },
    { ehloName: ehloName(payload.origin), username: s.username, password: s.password, from: s.from_address, to, message }
  )
  return { ok: res.ok, code: res.code, error: res.error }
}

function sampleSubmission(form: Pick<FormConfig, "id" | "fields">): Submission {
  return {
    seq: 0,
    id: "sub_test",
    form_id: form.id,
    created_at: Date.now(),
    data: Object.fromEntries((form.fields.length ? form.fields : [{ name: "email" }, { name: "message" }]).map((f) => [f.name, "test"])),
    meta: { country: "US", device: "desktop", referrer: "example.com" },
  }
}

const payloadFor = (form: Pick<FormConfig, "id" | "name">, submission: Submission, origin: string, replyToField = ""): EmailPayload => {
  const pub = publicSubmission(submission)
  const candidate = replyToField ? pub.data[replyToField] : undefined
  const reply = typeof candidate === "string" ? candidate.trim() : ""
  return {
    form: { id: form.id, name: form.name },
    submission: { id: pub.id, created_at: pub.created_at, data: pub.data, meta: pub.meta },
    origin,
    reply_to: reply && isEmailAddress(reply) ? reply : null,
  }
}

/** Prepared INSERT for a pending email. `origin` builds the "Open in FormBucket" link. */
export function emailDeliveryInsert(env: Env, form: FormConfig, submission: Submission, origin: string) {
  const id = newId("eml")
  const now = Date.now()
  const stmt = env.DB.prepare(
    `INSERT INTO email_deliveries (id, form_id, submission_id, event, recipients, payload, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'submission.created', ?, ?, 'pending', 0, ?, ?, ?)`
  ).bind(id, form.id, submission.id, JSON.stringify(form.email_to), JSON.stringify(payloadFor(form, submission, origin, form.email_reply_to_field)), now, now, now)
  return { id, stmt }
}

/** Tries one email. Safe to call concurrently: the row is claimed first. */
export async function attemptEmail(env: Env, deliveryId: string): Promise<void> {
  const now = Date.now()
  const claim = await env.DB.prepare(
    `UPDATE email_deliveries SET next_attempt_at = ?, updated_at = ?
     WHERE id = ? AND status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)`
  )
    .bind(now + 2 * 60_000, now, deliveryId, now)
    .run()
  if (claim.meta.changes === 0) return

  const row = await env.DB.prepare("SELECT id, recipients, payload, attempts FROM email_deliveries WHERE id = ?")
    .bind(deliveryId)
    .first<{ id: string; recipients: string; payload: string; attempts: number }>()
  if (!row) return

  // Settings are read now, not when the row was written, so fixing the mail server fixes the retries too.
  const result = await deliver(await loadSettings(env), safeJsonParse<string[]>(row.recipients, []), safeJsonParse<EmailPayload>(row.payload, null as never))
  const attempts = row.attempts + 1
  const done = Date.now()
  if (result.ok) {
    await env.DB.prepare("UPDATE email_deliveries SET status = 'success', attempts = ?, smtp_code = ?, error = NULL, next_attempt_at = NULL, updated_at = ? WHERE id = ?")
      .bind(attempts, result.code, done, row.id)
      .run()
    return
  }
  const exhausted = attempts >= MAX_ATTEMPTS
  await env.DB.prepare("UPDATE email_deliveries SET status = ?, attempts = ?, smtp_code = ?, error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?")
    .bind(exhausted ? "failed" : "pending", attempts, result.code, result.error, exhausted ? null : done + RETRY_DELAYS_MS[attempts - 1], done, row.id)
    .run()
}

const PER_RUN = 10
const CONCURRENCY = 3 // Workers allow 6 simultaneous outbound connections

/** Cron entry point: retry what is due, a few at a time. */
export async function processDueEmails(env: Env): Promise<number> {
  const due = await env.DB.prepare("SELECT id FROM email_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at ASC LIMIT ?")
    .bind(Date.now(), PER_RUN)
    .all<{ id: string }>()
  const queue = due.results.map((r) => r.id)
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await attemptEmail(env, id)
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker))
  return due.results.length
}

/** Manual resend from the dashboard: reset the attempts and try right away. */
export async function resendEmail(env: Env, formId: string, deliveryId: string): Promise<boolean> {
  const now = Date.now()
  const res = await env.DB.prepare(
    "UPDATE email_deliveries SET status = 'pending', attempts = 0, next_attempt_at = ?, error = NULL, smtp_code = NULL, updated_at = ? WHERE id = ? AND form_id = ? AND event != 'test'"
  )
    .bind(now, now, deliveryId, formId)
    .run()
  if (res.meta.changes === 0) return false
  await attemptEmail(env, deliveryId)
  return true
}

/** Server page test: one email to one address. Not logged, no retries. */
export async function sendTestEmail(env: Env, to: string, origin: string): Promise<EmailSendResult> {
  const address = to.trim()
  if (!isEmailAddress(address)) return { ok: false, code: null, error: "Enter a valid email address" }
  const form = { id: "test", name: "Test email", fields: [] }
  return deliver(await loadSettings(env), [address], payloadFor(form, sampleSubmission(form), origin))
}

/** Form test: sent to the form's recipients, once, and logged. */
export async function sendFormTestEmail(env: Env, form: FormConfig, origin: string): Promise<EmailSendResult> {
  if (form.email_to.length === 0) return { ok: false, code: null, error: "Save at least one recipient first" }
  const sample = sampleSubmission(form)
  const payload = payloadFor(form, sample, origin, form.email_reply_to_field)
  const result = await deliver(await loadSettings(env), form.email_to, payload)
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO email_deliveries (id, form_id, submission_id, event, recipients, payload, status, attempts, smtp_code, error, created_at, updated_at)
     VALUES (?, ?, NULL, 'test', ?, ?, ?, 1, ?, ?, ?, ?)`
  )
    .bind(newId("eml"), form.id, JSON.stringify(form.email_to), JSON.stringify(payload), result.ok ? "success" : "failed", result.code, result.error, now, now)
    .run()
  return result
}

export type EmailDeliveryStatus = "pending" | "success" | "failed"
export type EmailDelivery = {
  id: string
  event: string
  recipients: string[]
  status: EmailDeliveryStatus
  attempts: number
  smtp_code: number | null
  error: string | null
  next_attempt_at: number | null
  created_at: number
  updated_at: number
  submission_id: string | null
}
type EmailDeliveryRow = Omit<EmailDelivery, "recipients"> & { recipients: string }

const COLUMNS = "id, event, recipients, status, attempts, smtp_code, error, next_attempt_at, created_at, updated_at, submission_id"
const parseRow = (r: EmailDeliveryRow): EmailDelivery => ({ ...r, recipients: safeJsonParse<string[]>(r.recipients, []) })

export async function listEmailDeliveries(env: Env, formId: string, status: EmailDeliveryStatus | null, limit = 50) {
  const [rows, counts] = await env.DB.batch([
    env.DB.prepare(`SELECT ${COLUMNS} FROM email_deliveries WHERE form_id = ?1 AND (?2 IS NULL OR status = ?2) ORDER BY created_at DESC LIMIT ?3`).bind(formId, status, limit),
    env.DB.prepare("SELECT status, COUNT(*) AS c FROM email_deliveries WHERE form_id = ? GROUP BY status").bind(formId),
  ])
  const byStatus = { pending: 0, success: 0, failed: 0 }
  for (const r of counts.results as { status: EmailDeliveryStatus; c: number }[]) byStatus[r.status] = r.c
  return { rows: (rows.results as EmailDeliveryRow[]).map(parseRow), counts: byStatus }
}

export async function emailsForSubmission(env: Env, formId: string, submissionId: string): Promise<EmailDelivery[]> {
  const res = await env.DB.prepare(`SELECT ${COLUMNS} FROM email_deliveries WHERE form_id = ? AND submission_id = ? ORDER BY created_at DESC LIMIT 10`)
    .bind(formId, submissionId)
    .all<EmailDeliveryRow>()
  return res.results.map(parseRow)
}

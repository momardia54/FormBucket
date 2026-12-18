import type { FieldDef, UnknownFieldsMode } from "~/lib/schema"
import type { GeneralSettings, ProtectionSettings } from "~/lib/form-settings"
import { parseSelection, serializeSelection } from "../lib/field-selection"
import { safeJsonParse } from "./util.server"
import { memo } from "./request-cache.server"

export type FormRow = {
  id: string
  name: string
  description: string
  enabled: number
  schema_enforced: number
  fields: string
  unknown_fields: UnknownFieldsMode
  allowed_origins: string
  redirect_url: string | null
  honeypot_field: string
  rate_limit_per_min: number
  global_limit_per_min: number
  turnstile_enabled: number
  turnstile_site_key: string | null
  turnstile_secret: string | null
  honeypot_block_after: number
  honeypot_block_hours: number
  turnstile_block_after: number
  turnstile_block_hours: number
  webhook_enabled: number
  webhook_url: string | null
  webhook_secret: string | null
  webhook_headers: string
  email_enabled: number
  email_to: string
  email_reply_to_field: string
  retention_days: number
  site_id: string
  email_fields: string
  webhook_fields: string
  created_at: number
  updated_at: number
}

type BoolColumn = "enabled" | "schema_enforced" | "turnstile_enabled" | "webhook_enabled" | "email_enabled"
type JsonColumn = "fields" | "allowed_origins" | "webhook_headers" | "email_to" | "email_fields" | "webhook_fields"

export type FormConfig = Omit<FormRow, BoolColumn | JsonColumn> &
  Record<BoolColumn, boolean> & {
    fields: FieldDef[]
    allowed_origins: string[]
    webhook_headers: Record<string, string>
    email_to: string[]
    /** Names of the fields to send, or null for all. Use effectiveSelection() before applying. */
    email_fields: string[] | null
    webhook_fields: string[] | null
  }

export function parseForm(row: FormRow): FormConfig {
  return {
    ...row,
    enabled: row.enabled === 1,
    schema_enforced: row.schema_enforced === 1,
    turnstile_enabled: row.turnstile_enabled === 1,
    webhook_enabled: row.webhook_enabled === 1,
    email_enabled: row.email_enabled === 1,
    fields: safeJsonParse<FieldDef[]>(row.fields, []),
    allowed_origins: safeJsonParse<string[]>(row.allowed_origins, []),
    webhook_headers: safeJsonParse<Record<string, string>>(row.webhook_headers, {}),
    email_to: safeJsonParse<string[]>(row.email_to, []),
    email_reply_to_field: row.email_reply_to_field ?? "",
    retention_days: row.retention_days ?? 0,
    site_id: row.site_id ?? "default",
    email_fields: parseSelection(row.email_fields),
    webhook_fields: parseSelection(row.webhook_fields),
  }
}

async function loadForm(env: Env, id: string): Promise<FormConfig | null> {
  const row = await env.DB.prepare("SELECT * FROM forms WHERE id = ?").bind(id).first<FormRow>()
  return row ? parseForm(row) : null
}

/** The form row, looked up once per GET request however many loaders ask for it. */
export function getForm(env: Env, id: string): Promise<FormConfig | null> {
  return memo(env, `form:${id}`, () => loadForm(env, id), { onlyWhenReadOnly: true })
}

// The public endpoint reads the form on every request. Keeping it in memory for a few seconds spares D1 a
// round trip on the hot path. Trade-off: a settings change can take up to FORM_CACHE_TTL_MS to reach every
// running instance. Missing forms are never cached, so a form you just created works immediately.
const FORM_CACHE_TTL_MS = 10_000
const formCache = new Map<string, { at: number; form: FormConfig }>()

export async function getFormCached(env: Env, id: string): Promise<FormConfig | null> {
  const hit = formCache.get(id)
  if (hit && Date.now() - hit.at < FORM_CACHE_TTL_MS) return hit.form
  const form = await loadForm(env, id)
  if (!form) {
    formCache.delete(id)
    return null
  }
  if (formCache.size >= 500) formCache.clear()
  formCache.set(id, { at: Date.now(), form })
  return form
}

function forget(id: string) {
  formCache.delete(id) // this instance sees the change at once; others within FORM_CACHE_TTL_MS
}

export type FormSummary = { id: string; name: string; enabled: boolean; site_id: string }

export async function listForms(env: Env): Promise<FormSummary[]> {
  const res = await env.DB.prepare("SELECT id, name, enabled, site_id FROM forms ORDER BY created_at ASC").all<{ id: string; name: string; enabled: number; site_id: string }>()
  return res.results.map((f) => ({ id: f.id, name: f.name, enabled: f.enabled === 1, site_id: f.site_id }))
}

export type FormOverview = FormSummary & {
  description: string
  total: number
  last7: number
  prev7: number
  last_at: number | null
  webhook: boolean
  enforced: boolean
}

/** Every form with its submission counts, for the forms overview. One query. */
export async function listFormsWithStats(env: Env, siteId: string): Promise<FormOverview[]> {
  const now = Date.now()
  const week = 7 * 86_400_000
  const res = await env.DB.prepare(
    `SELECT f.id, f.name, f.site_id, f.description, f.enabled, f.webhook_enabled, f.schema_enforced,
       COUNT(s.seq) AS total,
       COALESCE(SUM(s.created_at >= ?1), 0) AS last7,
       COALESCE(SUM(s.created_at >= ?2 AND s.created_at < ?1), 0) AS prev7,
       MAX(s.created_at) AS last_at
     FROM forms f LEFT JOIN submissions s ON s.form_id = f.id
     WHERE f.site_id = ?3
     GROUP BY f.id ORDER BY f.created_at ASC`
  )
    .bind(now - week, now - 2 * week, siteId)
    .all<{ id: string; name: string; site_id: string; description: string; enabled: number; webhook_enabled: number; schema_enforced: number; total: number; last7: number; prev7: number; last_at: number | null }>()
  return res.results.map((f) => ({
    id: f.id,
    name: f.name,
    site_id: f.site_id,
    description: f.description,
    enabled: f.enabled === 1,
    webhook: f.webhook_enabled === 1,
    enforced: f.schema_enforced === 1,
    total: f.total,
    last7: f.last7,
    prev7: f.prev7,
    last_at: f.last_at,
  }))
}

/** Ids that would collide with dashboard paths if they were ever routed at the same level. */
export const RESERVED_FORM_IDS = new Set(["new", "keys", "blocked-ips", "settings", "api", "f", "login", "logout", "setup"])

export async function createForm(env: Env, id: string, name: string, siteId: string): Promise<"created" | "exists"> {
  const now = Date.now()
  const res = await env.DB.prepare("INSERT OR IGNORE INTO forms (id, name, site_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, name, siteId, now, now)
    .run()
  return res.meta.changes > 0 ? "created" : "exists"
}

export async function deleteForm(env: Env, id: string): Promise<boolean> {
  // Child rows go with it (ON DELETE CASCADE). Blocks keep their informational form_id.
  const res = await env.DB.prepare("DELETE FROM forms WHERE id = ?").bind(id).run()
  forget(id)
  return res.meta.changes > 0
}

/** `siteId` moves the form to another website (the caller checks it exists). Null keeps the current one. */
export async function updateGeneral(env: Env, id: string, s: GeneralSettings, siteId: string | null = null): Promise<boolean> {
  const res = await env.DB.prepare(
    "UPDATE forms SET name = ?, description = ?, enabled = ?, redirect_url = ?, retention_days = ?, site_id = COALESCE(?, site_id), updated_at = ? WHERE id = ?"
  )
    .bind(s.name, s.description, s.enabled ? 1 : 0, s.redirect_url, s.retention_days, siteId, Date.now(), id)
    .run()
  forget(id)
  return res.meta.changes > 0
}

export async function updateProtection(env: Env, id: string, s: ProtectionSettings): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE forms SET allowed_origins = ?, honeypot_field = ?, rate_limit_per_min = ?, global_limit_per_min = ?,
       turnstile_enabled = ?, turnstile_site_key = ?, turnstile_secret = COALESCE(?, turnstile_secret),
       honeypot_block_after = ?, honeypot_block_hours = ?, turnstile_block_after = ?, turnstile_block_hours = ?,
       updated_at = ? WHERE id = ?`
  )
    .bind(
      JSON.stringify(s.allowed_origins),
      s.honeypot_field,
      s.rate_limit_per_min,
      s.global_limit_per_min,
      s.turnstile_enabled ? 1 : 0,
      s.turnstile_site_key,
      s.turnstile_secret ?? null,
      s.honeypot_block_after,
      s.honeypot_block_hours,
      s.turnstile_block_after,
      s.turnstile_block_hours,
      Date.now(),
      id
    )
    .run()
  forget(id)
  return res.meta.changes > 0
}

export async function updateSchema(env: Env, id: string, fields: FieldDef[], mode: UnknownFieldsMode, enforced: boolean): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE forms SET fields = ?, unknown_fields = ?, schema_enforced = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(fields), mode, enforced ? 1 : 0, Date.now(), id)
    .run()
  forget(id)
  return res.meta.changes > 0
}

export type WebhookSettings = { enabled: boolean; url: string | null; headers: Record<string, string>; secret: string; fields: string[] | null }

export async function updateWebhook(env: Env, id: string, s: WebhookSettings): Promise<boolean> {
  const res = await env.DB.prepare(
    "UPDATE forms SET webhook_enabled = ?, webhook_url = ?, webhook_secret = ?, webhook_headers = ?, webhook_fields = ?, updated_at = ? WHERE id = ?"
  )
    .bind(s.enabled ? 1 : 0, s.url, s.secret, JSON.stringify(s.headers), serializeSelection(s.fields), Date.now(), id)
    .run()
  forget(id)
  return res.meta.changes > 0
}

export async function setWebhookSecret(env: Env, id: string, secret: string): Promise<void> {
  await env.DB.prepare("UPDATE forms SET webhook_secret = ?, updated_at = ? WHERE id = ?").bind(secret, Date.now(), id).run()
  forget(id)
}

export type EmailFormSettings = { enabled: boolean; to: string[]; reply_to_field: string; fields: string[] | null }

export async function updateEmail(env: Env, id: string, s: EmailFormSettings): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE forms SET email_enabled = ?, email_to = ?, email_reply_to_field = ?, email_fields = ?, updated_at = ? WHERE id = ?")
    .bind(s.enabled ? 1 : 0, JSON.stringify(s.to), s.reply_to_field, serializeSelection(s.fields), Date.now(), id)
    .run()
  forget(id)
  return res.meta.changes > 0
}

// Validation of the form settings pages. Pure: takes the submitted strings, returns either the column values
// to store or one error message per field, so the page can show each message next to its input.
import { parseOriginList } from "./origins"

export type FieldErrors = Record<string, string>
export type Parsed<T> = { ok: true; values: T } | { ok: false; errors: FieldErrors }
type Input = Record<string, string | undefined>

export const RETENTION_CHOICES = [0, 30, 90, 180, 365] as const
/** Automatic block durations in hours. 0 = permanent. */
export const BLOCK_DURATION_CHOICES = [1, 6, 24, 24 * 7, 24 * 30, 0] as const
export const MAX_BLOCK_HOURS = 24 * 365

export function durationLabel(hours: number): string {
  if (hours === 0) return "Permanently"
  if (hours % 24 === 0) return `${hours / 24} day${hours === 24 ? "" : "s"}`
  return `${hours} hour${hours === 1 ? "" : "s"}`
}

function wholeNumber(raw: string | undefined, min: number, max: number): number | null {
  const s = (raw ?? "").trim()
  if (!/^\d{1,7}$/.test(s)) return null
  const n = Number(s)
  return n >= min && n <= max ? n : null
}

function httpUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname)
  } catch {
    return false
  }
}

export type GeneralSettings = {
  name: string
  description: string
  enabled: boolean
  redirect_url: string | null
  retention_days: number
}

export function parseGeneralSettings(input: Input): Parsed<GeneralSettings> {
  const errors: FieldErrors = {}
  const name = (input.name ?? "").trim().slice(0, 80)
  if (!name) errors.name = "Give the form a name."

  const redirect = (input.redirect_url ?? "").trim()
  if (redirect && !httpUrl(redirect)) errors.redirect_url = "Enter a full URL starting with https://, or leave it empty."

  const retention = wholeNumber(input.retention_days ?? "0", 0, 3650)
  if (retention === null) errors.retention_days = "Choose how long to keep submissions."

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    values: {
      name,
      description: (input.description ?? "").trim().slice(0, 300),
      enabled: input.enabled === "true",
      redirect_url: redirect || null,
      retention_days: retention!,
    },
  }
}

export type ProtectionSettings = {
  allowed_origins: string[]
  honeypot_field: string
  rate_limit_per_min: number
  global_limit_per_min: number
  turnstile_enabled: boolean
  turnstile_site_key: string | null
  /** undefined = keep the stored secret */
  turnstile_secret: string | undefined
  honeypot_block_after: number
  honeypot_block_hours: number
  turnstile_block_after: number
  turnstile_block_hours: number
}

/** `hasStoredSecret`: whether a Turnstile secret is already saved (the page never receives it). */
export function parseProtectionSettings(input: Input, hasStoredSecret: boolean): Parsed<ProtectionSettings> {
  const errors: FieldErrors = {}

  const origins = parseOriginList(input.allowed_origins ?? "")
  if (!origins.ok) errors.allowed_origins = origins.error

  const honeypot = (input.honeypot_field ?? "").trim()
  if (honeypot && !/^[A-Za-z_][A-Za-z0-9_-]{0,40}$/.test(honeypot)) {
    errors.honeypot_field = "Use letters, numbers, - and _ only (for example _gotcha), or leave it empty to turn the honeypot off."
  }

  const rate = wholeNumber(input.rate_limit_per_min, 0, 10_000)
  if (rate === null) errors.rate_limit_per_min = "Enter a whole number from 0 to 10000. 0 turns the limit off."
  const global = wholeNumber(input.global_limit_per_min, 0, 100_000)
  if (global === null) errors.global_limit_per_min = "Enter a whole number from 0 to 100000. 0 turns the limit off."

  const tsEnabled = input.turnstile_enabled === "true"
  const siteKey = (input.turnstile_site_key ?? "").trim()
  const secret = (input.turnstile_secret ?? "").trim()
  if (siteKey && !/^[0-9A-Za-z_-]{6,100}$/.test(siteKey)) errors.turnstile_site_key = "This does not look like a Turnstile site key. Copy it from the Cloudflare dashboard."
  if (secret.length > 200) errors.turnstile_secret = "This secret is too long."
  if (tsEnabled && !siteKey && !errors.turnstile_site_key) errors.turnstile_site_key = "Add the site key before turning Turnstile on."
  if (tsEnabled && !secret && !hasStoredSecret) errors.turnstile_secret = "Add the secret key before turning Turnstile on."

  const policy = (prefix: "honeypot" | "turnstile") => {
    const after = wholeNumber(input[`${prefix}_block_after`] ?? "0", 0, 1000)
    if (after === null) errors[`${prefix}_block_after`] = "Enter a number from 0 to 1000. 0 turns automatic blocking off."
    const hours = wholeNumber(input[`${prefix}_block_hours`] ?? "24", 0, MAX_BLOCK_HOURS)
    if (hours === null) errors[`${prefix}_block_hours`] = "Choose how long to block for."
    return { after: after ?? 0, hours: hours ?? 24 }
  }
  const hp = policy("honeypot")
  const ts = policy("turnstile")

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    values: {
      allowed_origins: origins.ok ? origins.origins : [],
      honeypot_field: honeypot,
      rate_limit_per_min: rate!,
      global_limit_per_min: global!,
      turnstile_enabled: tsEnabled,
      turnstile_site_key: siteKey || null,
      turnstile_secret: secret || undefined,
      honeypot_block_after: hp.after,
      honeypot_block_hours: hp.hours,
      turnstile_block_after: ts.after,
      turnstile_block_hours: ts.hours,
    },
  }
}

/** Turns a form name into its id (the URL slug). */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
}

export const FORM_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/

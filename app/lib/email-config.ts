// Email settings validation. Pure, shared by the dashboard actions and the tests.
import { isPrivateHost } from "./webhook-config"

export const EMAIL_SECURITY = ["tls", "starttls", "none"] as const
export type EmailSecurity = (typeof EMAIL_SECURITY)[number]
export const MAX_RECIPIENTS = 5

export type EmailSettingsInput = {
  host: string
  port: number | string
  security: string
  username: string
  /** Blank keeps the stored password. */
  password: string
  from_address: string
  from_name: string
}
export type EmailSettingsValue = {
  host: string
  port: number
  security: EmailSecurity
  username: string
  password: string
  from_address: string
  from_name: string
}
export type Errors = Record<string, string>
export type Validated<T> = { ok: true; value: T } | { ok: false; errors: Errors }

const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/

export function isEmailAddress(raw: string): boolean {
  return raw.length <= 254 && ADDRESS.test(raw) && !raw.includes("..") && !raw.startsWith(".") && !raw.split("@")[0].endsWith(".")
}

const HOSTNAME = /^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/

/** `allowLocal` is true only when the dashboard itself runs on localhost (local development). */
export function validateEmailSettings(input: EmailSettingsInput, allowLocal = false): Validated<EmailSettingsValue> {
  const errors: Errors = {}
  const host = input.host.trim()
  const port = typeof input.port === "number" ? input.port : Number(String(input.port).trim())
  const username = input.username.trim()
  const from_address = input.from_address.trim()
  const from_name = input.from_name.replace(/[\r\n]+/g, " ").trim()

  if (!host) errors.host = "Enter the mail server's host name, for example smtp.example.com"
  else if (host.length > 253 || !(HOSTNAME.test(host) || /^\[?[0-9a-f:]+\]?$/i.test(host))) errors.host = "Enter only the host name, without smtp:// or a port"
  else if (!allowLocal && isPrivateHost(host.includes(":") && !host.startsWith("[") ? `[${host}]` : host)) errors.host = "The mail server must be a public address"

  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.port = "Enter a port between 1 and 65535"
  else if (port === 25) errors.port = "Cloudflare blocks port 25. Use 587 (STARTTLS) or 465 (SSL/TLS)."

  const security = input.security as EmailSecurity
  if (!EMAIL_SECURITY.includes(security)) errors.security = "Choose SSL/TLS, STARTTLS or None"
  else if (security === "none" && !allowLocal) errors.security = "Unencrypted mail is only allowed when FormBucket runs on localhost"

  if (username.length > 255 || /[\r\n\0]/.test(username)) errors.username = "That username is not valid"
  if (input.password.length > 500 || /[\r\n\0]/.test(input.password)) errors.password = "That password is not valid"

  if (!from_address) errors.from_address = "Enter the address mail is sent from"
  else if (!isEmailAddress(from_address)) errors.from_address = "Enter a valid email address"
  if (from_name.length > 100) errors.from_name = "At most 100 characters"

  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { host, port, security, username, password: input.password, from_address, from_name } }
}

/** One address per line or comma/semicolon separated. */
export function validateRecipients(raw: string | string[]): Validated<string[]> {
  const parts = (Array.isArray(raw) ? raw : raw.split(/[\n,;]+/)).map((s) => s.trim()).filter(Boolean)
  const seen = new Set<string>()
  const unique = parts.filter((p) => !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()))
  if (unique.length > MAX_RECIPIENTS) return { ok: false, errors: { to: `At most ${MAX_RECIPIENTS} recipients` } }
  const bad = unique.find((a) => !isEmailAddress(a))
  if (bad) return { ok: false, errors: { to: `"${bad.slice(0, 60)}" is not a valid email address` } }
  return { ok: true, value: unique }
}

export function validateReplyToField(raw: string): Validated<string> {
  const name = raw.trim()
  if (name && !/^[\w.\-\[\] ]{1,100}$/.test(name)) return { ok: false, errors: { reply_to_field: "Enter a field name, or leave it empty" } }
  return { ok: true, value: name }
}

export type FormEmailInput = { enabled: boolean; to: string | string[]; reply_to_field: string }
export type FormEmailValue = { enabled: boolean; to: string[]; reply_to_field: string }

/** Turning email on needs at least one recipient. */
export function validateFormEmail(input: FormEmailInput): Validated<FormEmailValue> {
  const errors: Errors = {}
  const to = validateRecipients(input.to)
  if (!to.ok) Object.assign(errors, to.errors)
  else if (input.enabled && to.value.length === 0) errors.to = "Add at least one recipient to turn email on"
  const reply = validateReplyToField(input.reply_to_field)
  if (!reply.ok) Object.assign(errors, reply.errors)
  if (Object.keys(errors).length || !to.ok || !reply.ok) return { ok: false, errors }
  return { ok: true, value: { enabled: input.enabled, to: to.value, reply_to_field: reply.value } }
}

// User-facing names for the codes stored in the database. One place, so every page uses the same words.

const REJECTION_CODES: Record<string, string> = {
  required: "Missing",
  invalid_format: "Wrong format",
  invalid_type: "Wrong type",
  invalid_option: "Not an allowed choice",
  invalid: "Invalid",
  too_short: "Too short",
  too_long: "Too long",
  too_small: "Below the minimum",
  too_large: "Above the maximum",
  pattern: "Doesn't match the pattern",
  unknown_field: "Not in the schema",
  file_not_supported: "File upload",
}
export const rejectionLabel = (code: string) => REJECTION_CODES[code] ?? code.replace(/_/g, " ")

/** Reasons stored with `blocked` and `spam` events. */
const BLOCK_REASONS: Record<string, string> = {
  honeypot: "Honeypot filled",
  form_disabled: "Form switched off",
  origin_not_allowed: "Origin not allowed",
  rate_limited: "Rate limit",
  turnstile_failed: "Turnstile failed",
  turnstile_unavailable: "Turnstile unreachable",
  turnstile_misconfigured: "Turnstile keys wrong",
  views_capped: "Views over the per-minute cap",
}
export const blockReasonLabel = (reason: string) => BLOCK_REASONS[reason] ?? reason.replace(/_/g, " ")

export const BLOCK_SOURCE_LABELS = { manual: "Manual", honeypot: "Honeypot", turnstile: "Turnstile" } as const

export const DELIVERY_STATUS_LABELS = { success: "Delivered", pending: "Retrying", failed: "Failed" } as const

export const DEVICE_LABELS: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Mobile",
  tablet: "Tablet",
  bot: "Bot",
  unknown: "Unknown",
}
export const deviceLabel = (d: string | null | undefined) => (d ? (DEVICE_LABELS[d] ?? d) : "Unknown")

/** Country name from an ISO code, falling back to the code. */
export function countryLabel(code: string | null | undefined): string {
  if (!code || code === "unknown" || code === "XX") return "Unknown"
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
}

/** A column header from a field name: "first_name" becomes "First name". */
export function fieldTitle(name: string): string {
  const spaced = name.replace(/[_.-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim()
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase() : name
}

/** Names of the submission details (not form fields) that an email or webhook can include. */
export const DETAIL_LABELS = { time: "Time (UTC)", country: "Country", device: "Device", referrer: "Source site" } as const

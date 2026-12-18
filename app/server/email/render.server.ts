// The notification email: a table of the submitted fields plus its context. All values are escaped.
import { countryLabel, DETAIL_LABELS, deviceLabel, fieldTitle } from "../../lib/labels"

export const MAX_ROWS = 100
export const MAX_VALUE_CHARS = 5000

/** What is stored with a delivery: enough to render the email later, even if the form changed. */
export type EmailPayload = {
  form: { id: string; name: string }
  submission: {
    id: string
    created_at: string
    data: Record<string, unknown>
    meta: { country?: string | null; device?: string; referrer?: string | null }
  }
  origin: string
  /** Details rows to show (time, country, device, referrer). Absent on older stored payloads = all. */
  details?: string[]
  /** Address taken from the form's Reply-To field when the submission was stored. */
  reply_to?: string | null
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

export function displayValue(v: unknown): string {
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? ""
  return s.length > MAX_VALUE_CHARS ? `${s.slice(0, MAX_VALUE_CHARS)}... (cut)` : s
}

export const emailSubject = (formName: string) => `New submission: ${formName.replace(/[\r\n]+/g, " ").trim() || "form"}`

export function dashboardLink(p: EmailPayload): string {
  return `${p.origin}/forms/${encodeURIComponent(p.form.id)}/submissions?s=${encodeURIComponent(p.submission.id)}`
}

function rows(p: EmailPayload) {
  const entries = Object.entries(p.submission.data)
  const shown = entries.slice(0, MAX_ROWS).map(([k, v]) => ({ label: fieldTitle(k), value: displayValue(v) }))
  const more = Math.max(0, entries.length - MAX_ROWS)
  const when = new Date(p.submission.created_at)
  const show = (n: keyof typeof DETAIL_LABELS) => !p.details || p.details.includes(n)
  const context: { label: string; value: string }[] = [
    show("time") && { label: DETAIL_LABELS.time, value: Number.isNaN(when.getTime()) ? p.submission.created_at : when.toISOString().replace("T", " ").slice(0, 19) },
    show("country") && { label: DETAIL_LABELS.country, value: countryLabel(p.submission.meta.country) },
    show("device") && { label: DETAIL_LABELS.device, value: deviceLabel(p.submission.meta.device) },
    show("referrer") && { label: DETAIL_LABELS.referrer, value: p.submission.meta.referrer || "Unknown" },
  ].flatMap((r) => (r ? [r] : []))
  return { shown, more, context }
}

export function renderHtml(p: EmailPayload): string {
  const { shown, more, context } = rows(p)
  const cell = "padding:8px 12px;border-bottom:1px solid #e5e5e5;font-size:14px;vertical-align:top;"
  const tr = (label: string, value: string, muted = false) =>
    `<tr><td style="${cell}width:30%;color:#737373;">${escapeHtml(label)}</td><td style="${cell}color:${muted ? "#737373" : "#171717"};white-space:pre-wrap;word-break:break-word;">${escapeHtml(value)}</td></tr>`
  const link = escapeHtml(dashboardLink(p))
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f5f5;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e5e5;border-radius:8px;">
<tr><td style="padding:20px 24px;"><div style="font-size:12px;color:#737373;">New submission</div><div style="font-size:20px;font-weight:600;color:#171717;">${escapeHtml(p.form.name)}</div></td></tr>
<tr><td style="padding:0 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e5e5;">
${shown.length ? shown.map((r) => tr(r.label, r.value)).join("\n") : tr("Data", "(no fields)", true)}
${more ? tr("", `${more} more field${more === 1 ? "" : "s"} in the dashboard`, true) : ""}
</table></td></tr>
${context.length ? `<tr><td style="padding:12px 12px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e5e5;">
${context.map((r) => tr(r.label, r.value, true)).join("\n")}
</table></td></tr>
` : ""}<tr><td style="padding:20px 24px;"><a href="${link}" style="display:inline-block;background:#171717;color:#ffffff;text-decoration:none;font-size:14px;padding:10px 16px;border-radius:6px;">Open in FormBucket</a></td></tr>
</table></body></html>`
}

export function renderText(p: EmailPayload): string {
  const { shown, more, context } = rows(p)
  const lines = [`New submission: ${p.form.name}`, "", ...shown.map((r) => `${r.label}: ${r.value}`)]
  if (more) lines.push(`(${more} more field${more === 1 ? "" : "s"} in the dashboard)`)
  if (context.length) lines.push("", ...context.map((r) => `${r.label}: ${r.value}`))
  lines.push("", `Open in FormBucket: ${dashboardLink(p)}`)
  return lines.join("\n")
}

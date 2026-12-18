// Responses of the public form endpoints: CORS, JSON for scripts, a small HTML page for plain form posts.
import { originAllowed } from "~/lib/origins"
import type { FieldError } from "~/lib/schema"
import type { FormConfig } from "../forms.server"
import { json } from "../util.server"

/** The page the request came from: `Origin`, or the origin of `Referer` when a browser left `Origin` out. */
export function requestOrigin(request: Request): string | null {
  const origin = request.headers.get("origin")
  if (origin && origin !== "null") return origin
  const referer = request.headers.get("referer")
  if (referer) {
    try {
      return new URL(referer).origin
    } catch {}
  }
  return null
}

export function hostOf(origin: string | null): string | null {
  if (!origin) return null
  try {
    return new URL(origin).host
  } catch {
    return null
  }
}

export function corsHeaders(origin: string | null, form: FormConfig | null): Headers {
  const h = new Headers({
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, Accept, X-Requested-With",
    "access-control-max-age": "86400",
    vary: "Origin",
  })
  const allowlist = form?.allowed_origins ?? []
  if (allowlist.length === 0) h.set("access-control-allow-origin", "*")
  else if (origin && originAllowed(origin, allowlist)) h.set("access-control-allow-origin", origin)
  return h
}

/** Scripts get JSON; a plain HTML form post gets a page or a redirect. */
export function wantsJson(request: Request): boolean {
  const accept = request.headers.get("accept") ?? ""
  const type = request.headers.get("content-type") ?? ""
  return (
    type.includes("application/json") ||
    request.headers.get("x-requested-with") === "XMLHttpRequest" ||
    (accept.includes("application/json") && !accept.includes("text/html"))
  )
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

/** A link back to the page that posted the form, when the browser told us which one. */
function backLink(request: Request): string {
  const referer = request.headers.get("referer")
  if (!referer) return ""
  try {
    const u = new URL(referer)
    if (u.protocol !== "https:" && u.protocol !== "http:") return ""
    return `<p><a href="${escapeHtml(u.href)}">&larr; Back to ${escapeHtml(u.host)}</a></p>`
  } catch {
    return ""
  }
}

export function htmlPage(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>:root{color-scheme:light dark}body{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;box-sizing:border-box;background:#fafafa;color:#0a0a0a}
.card{max-width:420px;width:100%;background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:28px}h1{font-size:20px;margin:0 0 8px}p,li{color:#525252;font-size:14px;line-height:1.55}ul{padding-left:18px;margin:12px 0}a{color:inherit}
@media(prefers-color-scheme:dark){body{background:#0a0a0a;color:#fafafa}.card{background:#171717;border-color:#262626}p,li{color:#a3a3a3}}</style></head>
<body><main class="card">${body}</main></body></html>`
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "cache-control": "no-store",
    },
  })
}

export function fail(request: Request, cors: Headers, status: number, message: string, errors?: FieldError[]): Response {
  if (wantsJson(request)) return json({ ok: false, error: message, errors: errors ?? [] }, { status, headers: cors })
  const list = errors?.length ? `<ul>${errors.map((e) => `<li>${escapeHtml(e.message)}</li>`).join("")}</ul>` : ""
  return htmlPage("Not sent", `<h1>Your message was not sent</h1><p>${escapeHtml(message)}</p>${list}${backLink(request)}`, status)
}

export function succeed(request: Request, cors: Headers, form: FormConfig, id: string | null): Response {
  if (wantsJson(request)) return json({ ok: true, id, message: "Submission received" }, { status: 200, headers: cors })
  if (form.redirect_url) {
    const headers = new Headers(cors)
    headers.set("location", form.redirect_url)
    return new Response(null, { status: 303, headers })
  }
  return htmlPage("Thank you", `<h1>Thank you</h1><p>Your message has been received.</p>${backLink(request)}`)
}

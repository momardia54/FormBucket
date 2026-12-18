// Webhook URL and header validation. Pure, shared by the settings action and the tests.

const PRIVATE_HOST = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\./,
  /^\[::/, // ::1, ::, and IPv4-mapped forms such as ::ffff:127.0.0.1
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i, // link-local fe80::/10
  // Public DNS names that intentionally resolve to loopback or private addresses.
  /(^|\.)(localtest\.me|lvh\.me|vcap\.me|nip\.io|sslip\.io|xip\.io)$/i,
]

/** True for localhost, private, link-local and loopback-resolving names. `hostname` as in URL.hostname (IPv6 in brackets). */
export const isPrivateHost = (hostname: string) => PRIVATE_HOST.some((re) => re.test(hostname))

/** Returns an error message, or null when the URL is acceptable. */
export function validateWebhookUrl(raw: string, allowPrivate = false, selfHost?: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return "Enter a full URL, starting with https://"
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "The URL must start with http:// or https://"
  if (url.username || url.password) return "Put credentials in a custom header, not in the URL"
  // A webhook that posts back into this Worker would loop: submission, webhook, submission.
  if (selfHost && url.host.toLowerCase() === selfHost.toLowerCase()) return "The webhook cannot point at this FormBucket"
  if (!allowPrivate && isPrivateHost(url.hostname)) return "The webhook must point to a public address"
  return null
}

const RESERVED_HEADER = /^(host|content-length|content-type|user-agent|x-formbucket-.*)$/i
export const MAX_HEADERS = 10

/** Parses "Name: value" lines into a header map. */
export function parseHeaderLines(raw: string): { ok: true; headers: Record<string, string> } | { ok: false; error: string } {
  const headers: Record<string, string> = {}
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue
    const idx = line.indexOf(":")
    const name = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (idx < 1 || !/^[A-Za-z0-9-]{1,60}$/.test(name) || !value) {
      return { ok: false, error: `"${line.trim().slice(0, 60)}" is not a header. Write one per line as Name: value.` }
    }
    if (RESERVED_HEADER.test(name)) return { ok: false, error: `FormBucket sets ${name} itself. Remove that line.` }
    headers[name] = value.slice(0, 1000)
  }
  if (Object.keys(headers).length > MAX_HEADERS) return { ok: false, error: `At most ${MAX_HEADERS} custom headers.` }
  return { ok: true, headers }
}

export function headersToLines(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n")
}

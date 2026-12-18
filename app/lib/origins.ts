// Allowed-origin entries for a form. Pure, shared by the public endpoint and the settings page.

/** "https://example.com", "example.com", "example.com:8080" or "*.example.com". */
const ORIGIN_ENTRY_RE = /^(https?:\/\/)?(\*\.)?[a-z0-9.-]+(:\d+)?\/?$/i
export const MAX_ORIGINS = 50

/** Splits the textarea value (one per line, commas allowed) and validates every entry. */
export function parseOriginList(raw: string): { ok: true; origins: string[] } | { ok: false; error: string } {
  const origins = raw
    .split(/[\n,]/)
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean)
  const bad = origins.find((o) => !ORIGIN_ENTRY_RE.test(o))
  if (bad) return { ok: false, error: `"${bad.slice(0, 80)}" is not a valid origin. Use https://example.com, example.com or *.example.com.` }
  if (origins.length > MAX_ORIGINS) return { ok: false, error: `At most ${MAX_ORIGINS} allowed origins.` }
  return { ok: true, origins: [...new Set(origins)] }
}

/** An empty list allows every origin. A wildcard matches subdomains only, never the bare domain. */
export function originAllowed(origin: string | null, allowed: string[]): boolean {
  if (allowed.length === 0) return true
  if (!origin) return false
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase()
  return allowed.some((entry) => {
    const e = entry.trim().toLowerCase()
    if (!e) return false
    if (e.includes("://")) return url.origin.toLowerCase() === e.replace(/\/+$/, "")
    if (e.startsWith("*.")) {
      const suffix = e.slice(1)
      return host.endsWith(suffix) && host.length > suffix.length
    }
    return host === e || url.host.toLowerCase() === e
  })
}

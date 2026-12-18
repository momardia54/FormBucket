// `fb_site`: remembers which website the admin looked at last. A dashboard-only preference; visitors get no cookies.
import { listSites, type SiteWithCount } from "./sites.server"

const COOKIE = "fb_site"
const MAX_AGE = 365 * 86_400

export function readSiteCookie(request: Request): string | null {
  const header = request.headers.get("cookie")
  if (!header) return null
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=")
    if (k === COOKIE) {
      try {
        return decodeURIComponent(rest.join("="))
      } catch {
        return null
      }
    }
  }
  return null
}

/** The Set-Cookie value, or null when the browser already holds this id. */
export function siteCookieHeader(request: Request, siteId: string): string | null {
  if (readSiteCookie(request) === siteId) return null
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : ""
  return `${COOKIE}=${encodeURIComponent(siteId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`
}

/** The remembered website if it still exists, else the first one. Null only when there are no websites. */
export async function currentSiteFromCookie(request: Request, env: Env): Promise<SiteWithCount | null> {
  const sites = await listSites(env)
  const id = readSiteCookie(request)
  return sites.find((s) => s.id === id) ?? sites[0] ?? null
}

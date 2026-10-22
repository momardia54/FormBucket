// Analytics events written by the public endpoints.
import { deviceFromUserAgent } from "~/lib/device"
import { clientIp, serverSecret, sha256Hex } from "../util.server"
import { hostOf, requestOrigin } from "./respond.server"

export type EventType = "view" | "start" | "submit" | "reject" | "spam" | "blocked"

export type Identities = { visitor: string; ip: string }

/**
 * Two salted, daily-rotating hashes, never the raw IP:
 * `visitor` (IP + user agent) counts unique people; `ip` (IP only) drives rate limits and de-duplication,
 * so rotating the User-Agent header does not help a flooder.
 */
export async function identities(request: Request, env: Env): Promise<Identities> {
  const day = new Date().toISOString().slice(0, 10)
  const ua = request.headers.get("user-agent") ?? ""
  const ip = clientIp(request)
  const secret = serverSecret(env)
  const [visitor, ipHash] = await Promise.all([sha256Hex(`${secret}:${day}:${ip}:${ua}`), sha256Hex(`${secret}:${day}:${ip}`)])
  return { visitor: visitor.slice(0, 20), ip: ipHash.slice(0, 20) }
}

export function country(request: Request): string | null {
  return (request as Request & { cf?: { country?: string } }).cf?.country ?? null
}

export function eventStatement(env: Env, formId: string, type: EventType, request: Request, ids: Identities, detail?: unknown) {
  return env.DB.prepare(
    `INSERT INTO events (form_id, type, detail, country, referrer, device, visitor, ip_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    formId,
    type,
    detail === undefined ? null : JSON.stringify(detail),
    country(request),
    hostOf(requestOrigin(request)),
    deviceFromUserAgent(request.headers.get("user-agent")),
    ids.visitor,
    ids.ip,
    Date.now()
  )
}

import type { KeyPermission } from "~/lib/api-keys"
import { newId, randomString, sha256Hex } from "./util.server"

export type ApiKey = {
  id: string
  name: string
  prefix: string
  form_id: string | null
  form_name: string | null
  permission: KeyPermission
  created_at: number
  last_used_at: number | null
}

export async function listKeys(env: Env): Promise<ApiKey[]> {
  const res = await env.DB.prepare(
    `SELECT k.id, k.name, k.prefix, k.form_id, f.name AS form_name, k.permission, k.created_at, k.last_used_at
     FROM api_keys k LEFT JOIN forms f ON f.id = k.form_id ORDER BY k.created_at DESC`
  ).all<ApiKey>()
  return res.results
}

/** Creates a key and returns the secret. Only its SHA-256 is stored, so this is the only time it exists in clear. */
export async function createKey(env: Env, name: string, formId: string | null, permission: KeyPermission) {
  const secret = `fbk_${randomString(40)}`
  const id = newId("key")
  await env.DB.prepare("INSERT INTO api_keys (id, name, prefix, key_hash, form_id, permission, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, name, secret.slice(0, 8), await sha256Hex(secret), formId, permission, Date.now())
    .run()
  return { id, secret }
}

export async function revokeKey(env: Env, id: string): Promise<boolean> {
  const res = await env.DB.prepare("DELETE FROM api_keys WHERE id = ?").bind(id).run()
  return res.meta.changes > 0
}

export type AuthenticatedKey = { id: string; form_id: string | null; permission: KeyPermission; last_used_at: number | null }

/** Accepts `Authorization: Bearer fbk_...` or `X-API-Key: fbk_...`. */
export async function authenticateKey(request: Request, env: Env): Promise<AuthenticatedKey | null> {
  const header = request.headers.get("authorization") ?? ""
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : (request.headers.get("x-api-key") ?? "").trim()
  if (!/^fbk_[a-z0-9]{40}$/.test(token)) return null
  return env.DB.prepare("SELECT id, form_id, permission, last_used_at FROM api_keys WHERE key_hash = ?")
    .bind(await sha256Hex(token))
    .first<AuthenticatedKey>()
}

/** Written at most once a minute per key, so polling does not turn every read into a write. */
export function touchKey(env: Env, key: AuthenticatedKey): Promise<unknown> | null {
  if (key.last_used_at && Date.now() - key.last_used_at < 60_000) return null
  return env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(Date.now(), key.id).run()
}

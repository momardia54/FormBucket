const encoder = new TextEncoder()

export function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export async function sha256Hex(input: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(input)))
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)))
}

/** Constant-time comparison of two equal-purpose strings (hex digests). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"

/** Uniform over the alphabet: bytes of 252 and above are skipped, so `b % 36` has no bias. */
export function randomString(length: number): string {
  let out = ""
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < 252 && out.length < length) out += ALPHABET[b % ALPHABET.length]
    }
  }
  return out
}

/** Time-sortable id: 9 chars of base36 timestamp + random suffix. */
export function newId(prefix: string): string {
  const time = Date.now().toString(36).padStart(9, "0")
  return `${prefix}_${time}${randomString(12)}`
}

export function json(body: unknown, init: ResponseInit & { headers?: HeadersInit } = {}): Response {
  const headers = new Headers(init.headers)
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8")
  return new Response(JSON.stringify(body), { ...init, headers })
}

export function safeJsonParse<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

/**
 * The visitor's address. Cloudflare always sets CF-Connecting-IP in production. X-Forwarded-For is only a
 * fallback for local tools, and only its first entry counts (later entries are added by proxies).
 */
export function clientIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip")?.trim()
  if (cf) return cf
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "0.0.0.0"
}

/** Secret used for hashing/signing. Falls back to the admin password. */
export function serverSecret(env: Env): string {
  return env.SESSION_SECRET?.trim() || `fb:${env.ADMIN_USERNAME}:${env.ADMIN_PASSWORD}`
}

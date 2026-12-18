// Builds the MIME message. Every header value passes through `clean` so user data can never add headers.
import { randomString } from "../util.server"

const encoder = new TextEncoder()
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Removes CR, LF and NUL: the only characters that can end a header line. */
export const clean = (value: string) => value.replace(/[\r\n\0]+/g, " ").trim()

export function toBase64(bytes: Uint8Array): string {
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Base64 wrapped at 76 characters per line, CRLF separated. */
export function wrapBase64(text: string): string {
  const b64 = toBase64(encoder.encode(text))
  return (b64.match(/.{1,76}/g) ?? []).join("\r\n")
}

const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s)

/** RFC 2047 encoded words (each at most 75 characters), folded onto continuation lines. */
export function encodeWords(value: string): string {
  const v = clean(value)
  if (isAscii(v)) return v
  const words: string[] = []
  let chunk = ""
  for (const ch of v) {
    if (encoder.encode(chunk + ch).length > 45) {
      words.push(chunk)
      chunk = ""
    }
    chunk += ch
  }
  if (chunk) words.push(chunk)
  return words.map((w) => `=?UTF-8?B?${toBase64(encoder.encode(w))}?=`).join("\r\n ")
}

/** `"Display Name" <a@b.c>`; non-ASCII names become encoded words. */
export function formatAddress(address: string, name?: string): string {
  const addr = clean(address)
  const n = clean(name ?? "")
  if (!n) return addr
  const shown = isAscii(n) ? `"${n.replace(/["\\]/g, "\\$&")}"` : encodeWords(n)
  return `${shown} <${addr}>`
}

export function rfc5322Date(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${DAYS[d.getUTCDay()]}, ${p(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`
}

export const domainOf = (address: string) => clean(address).split("@").pop() || "formbucket.local"

export type MessageInput = {
  fromAddress: string
  fromName?: string
  to: string[]
  replyTo?: string | null
  subject: string
  text: string
  html: string
  date?: Date
}

const crlf = (s: string) => s.replace(/\r\n|\r|\n/g, "\r\n")

export function buildMessage(m: MessageInput): string {
  const boundary = `fb_${randomString(24)}`
  const headers = [
    `Date: ${rfc5322Date(m.date ?? new Date())}`,
    `Message-ID: <${randomString(24)}@${domainOf(m.fromAddress)}>`,
    `From: ${formatAddress(m.fromAddress, m.fromName)}`,
    `To: ${m.to.map((a) => clean(a)).join(", ")}`,
    ...(m.replyTo ? [`Reply-To: ${clean(m.replyTo)}`] : []),
    `Subject: ${encodeWords(m.subject.slice(0, 200))}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ]
  const part = (type: string, body: string) =>
    [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", wrapBase64(crlf(body))].join("\r\n")
  return `${headers.join("\r\n")}\r\n\r\n${part("text/plain", m.text)}\r\n${part("text/html", m.html)}\r\n--${boundary}--\r\n`
}

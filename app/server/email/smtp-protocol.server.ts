// The SMTP conversation, over an injected transport so tests can fake the server.
// No cloudflare:* imports here (see smtp.server.ts for the real socket).
import { toBase64 } from "./message.server"

export type SmtpTransport = {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  /** Upgrades the connection to TLS and returns the new transport. The old one must not be used again. */
  startTls(): SmtpTransport
  close(): void | Promise<void>
}

export type SmtpOptions = {
  /** Name sent with EHLO. */
  ehloName: string
  security: "tls" | "starttls" | "none"
  username: string
  password: string
  /** Sending credentials without encryption is refused unless this is true (local development only). */
  allowPlainAuth?: boolean
  from: string
  to: string[]
  /** The full MIME message. */
  message: string
  timeoutMs?: number
}

export type SmtpResult = { ok: true; code: number; error: null } | { ok: false; code: number | null; error: string }

export class SmtpError extends Error {
  constructor(
    message: string,
    public code: number | null = null
  ) {
    super(message)
  }
}

type Reply = { code: number; lines: string[]; text: string }

const encoder = new TextEncoder()
const MAX_REPLY_BYTES = 64 * 1024

class Session {
  private reader: ReadableStreamDefaultReader<Uint8Array>
  private writer: WritableStreamDefaultWriter<Uint8Array>
  private decoder = new TextDecoder()
  private buffer = ""

  constructor(public transport: SmtpTransport) {
    this.reader = transport.readable.getReader()
    this.writer = transport.writable.getWriter()
  }

  async send(line: string) {
    await this.writer.write(encoder.encode(line))
  }

  async readReply(): Promise<Reply> {
    const lines: string[] = []
    for (;;) {
      let idx = this.buffer.indexOf("\n")
      while (idx === -1) {
        const { value, done } = await this.reader.read()
        if (done) throw new SmtpError("The server closed the connection")
        this.buffer += this.decoder.decode(value, { stream: true })
        if (this.buffer.length > MAX_REPLY_BYTES) throw new SmtpError("The server sent an oversized reply")
        idx = this.buffer.indexOf("\n")
      }
      const line = this.buffer.slice(0, idx).replace(/\r$/, "")
      this.buffer = this.buffer.slice(idx + 1)
      const m = /^(\d{3})([ -])?(.*)$/.exec(line)
      if (!m) throw new SmtpError(`Unexpected reply from the server: ${line.slice(0, 100)}`)
      lines.push(m[3])
      if (m[2] !== "-") return { code: Number(m[1]), lines, text: lines.join(" ") }
    }
  }

  /** Sends a command (CRLF added) and requires one of the expected reply codes. */
  async command(line: string | null, expect: number[], what: string): Promise<Reply> {
    if (line !== null) await this.send(`${line}\r\n`)
    const reply = await this.readReply()
    if (!expect.includes(reply.code)) throw new SmtpError(`${what}: ${reply.code} ${reply.text}`, reply.code)
    return reply
  }

  /** TLS upgrade: release the locks first, as the runtime requires, then continue on the new transport. */
  upgrade() {
    this.reader.releaseLock()
    this.writer.releaseLock()
    const next = this.transport.startTls()
    this.transport = next
    this.reader = next.readable.getReader()
    this.writer = next.writable.getWriter()
    this.buffer = ""
  }
}

export const dotStuff = (message: string) => message.replace(/\r\n|\r|\n/g, "\r\n").replace(/(^|\r\n)\./g, "$1..")

async function run(session: Session, o: SmtpOptions) {
  await session.command(null, [220], "The server did not greet us")
  let ehlo = await session.command(`EHLO ${o.ehloName}`, [250], "EHLO refused")
  const caps = () => ehlo.lines.map((l) => l.toUpperCase())

  if (o.security === "starttls") {
    if (!caps().some((c) => c === "STARTTLS")) {
      throw new SmtpError("The server does not offer STARTTLS. Use SSL/TLS (port 465) or check the port.")
    }
    await session.command("STARTTLS", [220], "STARTTLS refused")
    session.upgrade()
    ehlo = await session.command(`EHLO ${o.ehloName}`, [250], "EHLO refused after STARTTLS")
  }

  if (o.username) {
    if (o.security === "none" && !o.allowPlainAuth) throw new SmtpError("Refusing to send the password without encryption")
    const auth = caps().find((c) => c.startsWith("AUTH ") || c.startsWith("AUTH="))
    const methods = auth ? auth.slice(5).split(/\s+/) : []
    if (methods.includes("PLAIN")) {
      await session.command(`AUTH PLAIN ${toBase64(encoder.encode(`\0${o.username}\0${o.password}`))}`, [235], "Login failed")
    } else if (methods.includes("LOGIN")) {
      await session.command("AUTH LOGIN", [334], "Login failed")
      await session.command(toBase64(encoder.encode(o.username)), [334], "Login failed")
      await session.command(toBase64(encoder.encode(o.password)), [235], "Login failed")
    } else {
      throw new SmtpError("The server does not offer a supported login method (PLAIN or LOGIN)")
    }
  }

  await session.command(`MAIL FROM:<${o.from}>`, [250], "Sender refused")
  for (const rcpt of o.to) await session.command(`RCPT TO:<${rcpt}>`, [250, 251], `Recipient ${rcpt} refused`)
  await session.command("DATA", [354], "DATA refused")
  let body = dotStuff(o.message)
  if (!body.endsWith("\r\n")) body += "\r\n"
  await session.send(`${body}.\r\n`)
  return session.command(null, [250], "Message refused")
}

/** Never let the password (or its base64) reach an error message. */
function redact(text: string, o: SmtpOptions) {
  let out = text
  for (const secret of [o.password, toBase64(encoder.encode(o.password))]) {
    if (secret.length >= 4) out = out.split(secret).join("***")
  }
  return out.slice(0, 300)
}

export async function sendMail(transport: SmtpTransport, o: SmtpOptions): Promise<SmtpResult> {
  const session = new Session(transport)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutMs = o.timeoutMs ?? 15_000
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SmtpError(`No answer from the mail server within ${Math.round(timeoutMs / 1000)} seconds`)), timeoutMs)
  })
  try {
    const done = await Promise.race([run(session, o), timeout])
    // Best effort: the message is already accepted.
    await Promise.race([session.send("QUIT\r\n").then(() => session.readReply()), new Promise((r) => setTimeout(r, 1000))]).catch(() => {})
    return { ok: true, code: done.code, error: null }
  } catch (e) {
    const code = e instanceof SmtpError ? e.code : null
    const message = e instanceof Error ? e.message : String(e)
    return { ok: false, code, error: redact(message, o) }
  } finally {
    clearTimeout(timer)
    try {
      await Promise.race([Promise.resolve(session.transport.close()), new Promise((r) => setTimeout(r, 500))])
    } catch {}
  }
}

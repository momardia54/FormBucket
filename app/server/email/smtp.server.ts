// The only file that touches cloudflare:sockets. Everything else is testable without the runtime.
import { connect } from "cloudflare:sockets"
import { sendMail, type SmtpOptions, type SmtpResult, type SmtpTransport } from "./smtp-protocol.server"

function wrap(socket: Socket): SmtpTransport {
  return {
    readable: socket.readable,
    writable: socket.writable,
    // startTls() returns a new socket; the old one must not be used any more.
    startTls: () => wrap(socket.startTls()),
    close: () => socket.close(),
  }
}

export type SmtpServer = { host: string; port: number; security: "tls" | "starttls" | "none" }

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i

export async function sendViaSmtp(server: SmtpServer, o: Omit<SmtpOptions, "security" | "allowPlainAuth">): Promise<SmtpResult> {
  const secureTransport = server.security === "tls" ? "on" : server.security === "starttls" ? "starttls" : "off"
  let socket: Socket
  try {
    socket = connect({ hostname: server.host, port: server.port }, { secureTransport, allowHalfOpen: false })
    await socket.opened // surfaces refused or unreachable connections here
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return { ok: false, code: null, error: `Could not connect to ${server.host}:${server.port}: ${message}`.slice(0, 300) }
  }
  return sendMail(wrap(socket), { ...o, security: server.security, allowPlainAuth: LOCAL.test(server.host) })
}

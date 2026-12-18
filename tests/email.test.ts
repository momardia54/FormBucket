import { test } from "node:test"
import assert from "node:assert/strict"
import { isEmailAddress, validateEmailSettings, validateFormEmail, validateRecipients } from "../app/lib/email-config.ts"
import { isPrivateHost, validateWebhookUrl } from "../app/lib/webhook-config.ts"
import { buildMessage, clean, encodeWords, formatAddress, rfc5322Date, wrapBase64 } from "../app/server/email/message.server.ts"
import { escapeHtml, renderHtml, renderText, type EmailPayload } from "../app/server/email/render.server.ts"
import { dotStuff, sendMail, type SmtpTransport } from "../app/server/email/smtp-protocol.server.ts"

const base = { host: "smtp.example.com", port: 587, security: "starttls", username: "u", password: "p", from_address: "me@example.com", from_name: "Me" }

// ---- validation

test("email settings: a valid configuration passes", () => {
  const r = validateEmailSettings(base)
  assert.ok(r.ok)
})

test("email settings: port 25 is refused with the Cloudflare hint", () => {
  const r = validateEmailSettings({ ...base, port: 25 })
  assert.ok(!r.ok && /587 \(STARTTLS\) or 465/.test(r.errors.port))
})

test("email settings: ports must be 1-65535", () => {
  for (const port of [0, 70000, "abc", 1.5]) assert.ok(!validateEmailSettings({ ...base, port }).ok)
  assert.ok(validateEmailSettings({ ...base, port: "465", security: "tls" }).ok)
})

test("email settings: private hosts only when running locally", () => {
  for (const host of ["localhost", "127.0.0.1", "192.168.1.5", "10.0.0.1", "mail.internal", "::1"]) {
    const r = validateEmailSettings({ ...base, host })
    assert.ok(!r.ok && r.errors.host, host)
  }
  assert.ok(validateEmailSettings({ ...base, host: "localhost" }, true).ok)
})

test("email settings: security none only on localhost", () => {
  const r = validateEmailSettings({ ...base, security: "none" })
  assert.ok(!r.ok && r.errors.security)
  assert.ok(validateEmailSettings({ ...base, security: "none", host: "localhost", port: 2525 }, true).ok)
  assert.ok(!validateEmailSettings({ ...base, security: "bogus" }).ok)
})

test("email settings: host must be a bare name and the sender a real address", () => {
  assert.ok(!validateEmailSettings({ ...base, host: "smtp://mail.example.com" }).ok)
  assert.ok(!validateEmailSettings({ ...base, host: "mail.example.com:587" }).ok)
  assert.ok(!validateEmailSettings({ ...base, from_address: "nope" }).ok)
  assert.ok(!validateEmailSettings({ ...base, from_address: "" }).ok)
})

test("recipients: split on lines and commas, dedupe, cap at 5", () => {
  const r = validateRecipients("a@x.com, b@x.com\nA@x.com;c@x.org")
  assert.ok(r.ok)
  assert.deepEqual(r.value, ["a@x.com", "b@x.com", "c@x.org"])
  assert.ok(!validateRecipients("1@x.com,2@x.com,3@x.com,4@x.com,5@x.com,6@x.com").ok)
  const bad = validateRecipients("a@x.com, nope")
  assert.ok(!bad.ok && /nope/.test(bad.errors.to))
})

test("recipients: header-injection attempts are not addresses", () => {
  for (const a of ["a@x.com\r\nBcc: z@x.com", "a@x.com,b", "a b@x.com", "<a@x.com>", "a@x..com"]) assert.equal(isEmailAddress(a), false, a)
})

test("form email: turning on needs a recipient", () => {
  assert.ok(!validateFormEmail({ enabled: true, to: "", reply_to_field: "" }).ok)
  assert.ok(validateFormEmail({ enabled: false, to: "", reply_to_field: "" }).ok)
  const r = validateFormEmail({ enabled: true, to: "a@x.com", reply_to_field: " email " })
  assert.ok(r.ok && r.value.reply_to_field === "email")
  assert.ok(!validateFormEmail({ enabled: false, to: "", reply_to_field: "a\nb" }).ok)
})

test("isPrivateHost matches the webhook rules and validateWebhookUrl still uses it", () => {
  assert.ok(isPrivateHost("localhost") && isPrivateHost("169.254.1.1") && isPrivateHost("[::1]"))
  assert.ok(!isPrivateHost("example.com"))
  assert.equal(validateWebhookUrl("https://127.0.0.1/x"), "The webhook must point to a public address")
})

// ---- MIME

test("MIME: CR and LF are stripped from header values", () => {
  assert.equal(clean("a\r\nBcc: evil@x.com"), "a Bcc: evil@x.com")
  const msg = buildMessage({
    fromAddress: "me@example.com",
    fromName: 'Me"\r\nBcc: evil@x.com',
    to: ["a@x.com"],
    replyTo: "r@x.com\r\nBcc: evil@x.com",
    subject: "Hi\r\nBcc: evil@x.com",
    text: "t",
    html: "<p>t</p>",
  })
  const head = msg.split("\r\n\r\n")[0]
  assert.ok(!/^Bcc:/im.test(head))
  assert.equal(head.split("\r\n").filter((l) => /^(From|Subject|Reply-To):/.test(l)).length, 3)
})

test("MIME: non-ASCII subject and display name use RFC 2047", () => {
  const subject = encodeWords("Neue Anfrage: Café ☕")
  assert.match(subject, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/)
  const decoded = Buffer.from(subject.slice(10, -2), "base64").toString("utf8")
  assert.equal(decoded, "Neue Anfrage: Café ☕")
  assert.match(formatAddress("a@x.com", "Zoë"), /^=\?UTF-8\?B\?.+\?= <a@x\.com>$/)
  assert.equal(formatAddress("a@x.com", 'Jo "J" Doe'), '"Jo \\"J\\" Doe" <a@x.com>')
  assert.equal(encodeWords("Plain subject"), "Plain subject")
})

test("MIME: long non-ASCII subjects are split into words of at most 75 characters", () => {
  const folded = encodeWords("é".repeat(100))
  for (const w of folded.split("\r\n ")) assert.ok(w.length <= 75)
  const text = folded.split("\r\n ").map((w) => Buffer.from(w.slice(10, -2), "base64").toString("utf8")).join("")
  assert.equal(text, "é".repeat(100))
})

test("MIME: body parts are base64 wrapped at 76 and decode back", () => {
  const text = "x".repeat(500) + " ünï"
  const wrapped = wrapBase64(text)
  for (const line of wrapped.split("\r\n")) assert.ok(line.length <= 76)
  assert.equal(Buffer.from(wrapped.replace(/\r\n/g, ""), "base64").toString("utf8"), text)
})

test("MIME: message structure, Message-ID domain and date format", () => {
  const msg = buildMessage({ fromAddress: "me@mail.example.com", to: ["a@x.com", "b@x.com"], subject: "S", text: "plain", html: "<b>h</b>", date: new Date(Date.UTC(2026, 0, 5, 9, 3, 7)) })
  assert.match(msg, /^Date: Mon, 05 Jan 2026 09:03:07 \+0000\r\n/)
  assert.match(msg, /Message-ID: <[a-z0-9]+@mail\.example\.com>/)
  assert.match(msg, /To: a@x\.com, b@x\.com\r\n/)
  const boundary = /boundary="([^"]+)"/.exec(msg)![1]
  assert.equal(msg.split(`--${boundary}\r\n`).length, 3)
  assert.ok(msg.endsWith(`--${boundary}--\r\n`))
  assert.ok(!/(^|[^\r])\n/.test(msg))
  assert.equal(rfc5322Date(new Date(0)), "Thu, 01 Jan 1970 00:00:00 +0000")
})

// ---- render

const payload: EmailPayload = {
  form: { id: "contact", name: "<b>Contact</b> & co" },
  submission: {
    id: "sub_1",
    created_at: "2026-01-05T09:03:07.000Z",
    data: { name: '<script>alert("x")</script>', n: 5, nested: { a: "'q'" }, long: "z".repeat(6000) },
    meta: { country: "DE", device: "mobile", referrer: "example.com" },
  },
  origin: "https://fb.example.workers.dev",
}

test("render: every value is HTML-escaped", () => {
  const html = renderHtml(payload)
  assert.ok(!html.includes("<script>") && !html.includes("<b>Contact"))
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"))
  assert.ok(html.includes("&lt;b&gt;Contact&lt;/b&gt; &amp; co"))
  assert.ok(html.includes("{&quot;a&quot;:&quot;&#39;q&#39;&quot;}"))
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;")
})

test("render: link, context labels, value cut and row cap", () => {
  const html = renderHtml(payload)
  assert.ok(html.includes('href="https://fb.example.workers.dev/forms/contact/submissions?s=sub_1"'))
  assert.ok(html.includes("Germany") && html.includes("Mobile") && html.includes("2026-01-05 09:03:07"))
  assert.ok(!html.includes("z".repeat(5100)))
  const many: EmailPayload = { ...payload, submission: { ...payload.submission, data: Object.fromEntries(Array.from({ length: 105 }, (_, i) => [`f${i}`, "v"])) } }
  assert.match(renderHtml(many), /5 more fields in the dashboard/)
  assert.match(renderText(many), /5 more fields in the dashboard/)
})

// ---- SMTP protocol against a fake in-memory server

type Fake = { auth?: string; starttls?: boolean; rejectRcpt?: string; silent?: boolean; user?: string; pass?: string }

function fakeServer(opts: Fake) {
  const log: string[] = []
  const state = { tls: false, data: false, login: 0 }
  const enc = new TextEncoder()
  const make = (greet: boolean): SmtpTransport => {
    let ctrl!: ReadableStreamDefaultController<Uint8Array>
    const readable = new ReadableStream<Uint8Array>({ start: (c) => (ctrl = c) })
    const reply = (s: string) => {
      if (!opts.silent) ctrl.enqueue(enc.encode(s.replace(/\n/g, "\r\n")))
    }
    if (greet) reply("220 fake.test ESMTP\n")
    const handle = (line: string) => {
      log.push(line)
      if (state.data) {
        if (line === ".") {
          state.data = false
          reply("250 queued\n")
        }
        return
      }
      // AUTH LOGIN: username, then password, each answered with 334.
      if (state.login === 1) return ((state.login = 2), reply("334 UGFzc3dvcmQ6\n"))
      if (state.login === 2) {
        state.login = 0
        return reply(Buffer.from(line, "base64").toString() === opts.pass ? "235 ok\n" : "535 bad login\n")
      }
      const parts = line.split(" ")
      switch (parts[0].toUpperCase()) {
        case "EHLO": {
          const caps = ["250-fake.test", "250-SIZE 1000"]
          if (opts.starttls && !state.tls) caps.push("250-STARTTLS")
          if (opts.auth && (state.tls || !opts.starttls)) caps.push(`250-AUTH ${opts.auth}`)
          caps.push("250 8BITMIME")
          return reply(caps.join("\n") + "\n")
        }
        case "STARTTLS":
          return reply("220 go ahead\n")
        case "AUTH":
          if (parts[1] === "PLAIN") return reply(Buffer.from(parts[2], "base64").toString() === `\0${opts.user}\0${opts.pass}` ? "235 ok\n" : "535 bad login\n")
          state.login = 1
          return reply("334 VXNlcm5hbWU6\n")
        case "MAIL":
          return reply("250 ok\n")
        case "RCPT":
          return reply(opts.rejectRcpt && line.includes(opts.rejectRcpt) ? "550 5.1.1 No such user here\n" : "250 ok\n")
        case "DATA":
          state.data = true
          return reply("354 go\n")
        case "QUIT":
          return reply("221 bye\n")
        default:
          return reply("500 what\n")
      }
    }
    let pending = ""
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        pending += new TextDecoder().decode(chunk)
        let i
        while ((i = pending.indexOf("\r\n")) !== -1) {
          handle(pending.slice(0, i))
          pending = pending.slice(i + 2)
        }
      },
    })
    return {
      readable,
      writable,
      startTls: () => {
        state.tls = true
        log.push("<tls>")
        return make(false)
      },
      close: () => {},
    }
  }
  return { transport: make(true), log, state }
}

const mailOpts = { ehloName: "fb.test", security: "starttls" as const, username: "u", password: "s3cret-pass", from: "me@x.com", to: ["a@x.com"], message: "Subject: hi\r\n\r\n.dot\r\nbody" }

test("dot-stuffing doubles leading dots only", () => {
  assert.equal(dotStuff("a\r\n.b\r\n..c\r\nd.e"), "a\r\n..b\r\n...c\r\nd.e")
  assert.equal(dotStuff(".x"), "..x")
})

test("SMTP: STARTTLS, EHLO again, AUTH PLAIN, data with dot-stuffing", async () => {
  const s = fakeServer({ starttls: true, auth: "PLAIN LOGIN", user: "u", pass: "s3cret-pass" })
  const r = await sendMail(s.transport, mailOpts)
  assert.deepEqual(r, { ok: true, code: 250, error: null })
  assert.equal(s.log.filter((l) => l.startsWith("EHLO")).length, 2)
  assert.ok(s.log.indexOf("<tls>") < s.log.findIndex((l) => l.startsWith("AUTH PLAIN")))
  assert.ok(s.log.includes("MAIL FROM:<me@x.com>") && s.log.includes("RCPT TO:<a@x.com>"))
  assert.ok(s.log.includes("..dot"))
  assert.ok(s.log.includes("QUIT"))
})

test("SMTP: AUTH LOGIN fallback when PLAIN is not offered", async () => {
  const s = fakeServer({ auth: "LOGIN", user: "u", pass: "s3cret-pass" })
  const r = await sendMail(s.transport, { ...mailOpts, security: "tls" })
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(s.log.includes("AUTH LOGIN"))
  assert.ok(s.log.includes(Buffer.from("u").toString("base64")))
})

test("SMTP: a wrong password fails with the server reply and never leaks the password", async () => {
  const s = fakeServer({ auth: "PLAIN", user: "u", pass: "other" })
  const r = await sendMail(s.transport, { ...mailOpts, security: "tls" })
  assert.ok(!r.ok && r.code === 535)
  assert.ok(r.error.includes("535 bad login"))
  assert.ok(!r.error.includes("s3cret-pass") && !r.error.includes(Buffer.from("\0u\0s3cret-pass").toString("base64")))
})

test("SMTP: no username skips login", async () => {
  const s = fakeServer({})
  const r = await sendMail(s.transport, { ...mailOpts, security: "none", username: "", password: "" })
  assert.ok(r.ok)
  assert.ok(!s.log.some((l) => l.startsWith("AUTH")))
})

test("SMTP: credentials over an unencrypted connection are refused unless local", async () => {
  const s = fakeServer({ auth: "PLAIN", user: "u", pass: "s3cret-pass" })
  const r = await sendMail(s.transport, { ...mailOpts, security: "none" })
  assert.ok(!r.ok && /without encryption/.test(r.error))
  assert.ok(!s.log.some((l) => l.startsWith("AUTH")))
  const s2 = fakeServer({ auth: "PLAIN", user: "u", pass: "s3cret-pass" })
  assert.ok((await sendMail(s2.transport, { ...mailOpts, security: "none", allowPlainAuth: true })).ok)
})

test("SMTP: a refused recipient fails with code and text", async () => {
  const s = fakeServer({ auth: "PLAIN", user: "u", pass: "s3cret-pass", rejectRcpt: "bad@x.com" })
  const r = await sendMail(s.transport, { ...mailOpts, security: "tls", to: ["a@x.com", "bad@x.com"] })
  assert.ok(!r.ok && r.code === 550)
  assert.match(r.error, /bad@x\.com refused: 550 5\.1\.1 No such user/)
  assert.ok(!s.log.includes("DATA"))
})

test("SMTP: starttls selected but not offered fails before any login", async () => {
  const s = fakeServer({ auth: "PLAIN", user: "u", pass: "s3cret-pass" })
  const r = await sendMail(s.transport, mailOpts)
  assert.ok(!r.ok && /STARTTLS/.test(r.error))
  assert.ok(!s.log.some((l) => l.startsWith("AUTH")))
})

test("SMTP: a server that never answers times out", async () => {
  const s = fakeServer({ silent: true })
  const started = Date.now()
  const r = await sendMail(s.transport, { ...mailOpts, timeoutMs: 100 })
  assert.ok(!r.ok && /No answer/.test(r.error))
  assert.ok(Date.now() - started < 3000)
})

// ---- per-website mail server and field selection in payloads

import { buildPayload } from "../app/server/webhook.server.ts"

test("webhook payload: selection filters submission.data only", () => {
  const sub = { seq: 1, id: "sub_1", form_id: "f", created_at: 1, data: { email: "a@b.co", message: "hi" }, meta: { country: "US" } } as never
  const all = buildPayload({ id: "f", name: "F" }, sub)
  const some = buildPayload({ id: "f", name: "F" }, sub, "submission.created", ["email"])
  assert.deepEqual(Object.keys(all.submission.data), ["email", "message"])
  assert.deepEqual(Object.keys(some.submission.data), ["email"])
  assert.equal(some.submission.id, "sub_1")
  assert.deepEqual(some.submission.meta, {}, "no detail ticked: meta stays as an empty object")
  assert.deepEqual(all.submission.meta, { country: "US" })
  const withCountry = buildPayload({ id: "f", name: "F" }, sub, "submission.created", ["email", "meta:country"])
  assert.deepEqual(withCountry.submission.meta, { country: "US" })
})

test("email: details rows follow the selection, the table is omitted when none are ticked", async () => {
  const { renderHtml, renderText } = await import("../app/server/email/render.server.ts")
  const base = {
    form: { id: "f", name: "F" },
    submission: { id: "sub_1", created_at: "2026-01-02T03:04:05.000Z", data: { email: "a@b.co" }, meta: { country: "US", device: "desktop", referrer: "example.com" } },
    origin: "https://x.example",
  }
  const all = { ...base }
  for (const out of [renderHtml(all), renderText(all)]) for (const l of ["Time (UTC)", "Country", "Device", "Source site"]) assert.ok(out.includes(l), l)
  const none = { ...base, submission: { ...base.submission, meta: {} }, details: [] }
  for (const out of [renderHtml(none), renderText(none)]) {
    for (const l of ["Time (UTC)", "Country", "Device", "Source site"]) assert.ok(!out.includes(l), l)
    assert.ok(out.includes("Open in FormBucket"))
  }
  assert.equal(renderHtml(none).match(/<table/g)?.length, 2, "outer table plus the fields table only")
  const some = { ...base, details: ["country"] }
  assert.ok(renderHtml(some).includes("Country") && !renderHtml(some).includes("Device") && !renderText(some).includes("Time (UTC)"))
})

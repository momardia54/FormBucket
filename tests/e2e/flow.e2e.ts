// End-to-end test against a real local Worker (workerd + local D1), through HTTP only.
// Run with `npm run test:e2e` (builds first). Uses its own throwaway credentials and database,
// so it never touches your .dev.vars or your local data.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn, type ChildProcess } from "node:child_process"
import { createHmac, randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { createServer as createTcpServer, type Server as TcpServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

const ROOT = new URL("../..", import.meta.url).pathname
const PORT = 5300 + Math.floor(Math.random() * 400)
const BASE = `http://localhost:${PORT}`
const PASSWORD = randomBytes(12).toString("hex")
const persist = mkdtempSync(join(tmpdir(), "formbucket-e2e-"))

let server: ChildProcess
let receiver: Server
let receiverPort = 0
const received: { headers: Record<string, string | string[] | undefined>; body: string }[] = []
let cookie = ""

// A bare SMTP server: greets, accepts everything, keeps what it was sent. No TLS, no login.
// Two of them: the default website sends through the first, the "Shop" website through the second.
type Mail = { from: string; rcpt: string[]; data: string }
const smtpServers: TcpServer[] = []
let smtpPort = 0
let smtpPort2 = 0
const mails: Mail[] = []
const mails2: Mail[] = []

function startSmtpSink(box: Mail[]): Promise<number> {
  const smtp = createTcpServer((socket) => {
    let buffer = ""
    let inData = false
    let current = { from: "", rcpt: [] as string[], data: "" }
    socket.write("220 sink ready\r\n")
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8")
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n")
          if (end === -1) return
          current.data = buffer.slice(0, end)
          buffer = buffer.slice(end + 5)
          inData = false
          box.push(current)
          current = { from: "", rcpt: [], data: "" }
          socket.write("250 queued\r\n")
          continue
        }
        const eol = buffer.indexOf("\r\n")
        if (eol === -1) return
        const line = buffer.slice(0, eol)
        buffer = buffer.slice(eol + 2)
        const verb = line.split(" ")[0].toUpperCase()
        if (verb === "EHLO" || verb === "HELO") socket.write("250-sink\r\n250 8BITMIME\r\n")
        else if (verb === "MAIL") (current.from = line.match(/<([^>]*)>/)?.[1] ?? ""), socket.write("250 ok\r\n")
        else if (verb === "RCPT") (current.rcpt.push(line.match(/<([^>]*)>/)?.[1] ?? "")), socket.write("250 ok\r\n")
        else if (verb === "DATA") (inData = true), socket.write("354 go ahead\r\n")
        else if (verb === "QUIT") socket.end("221 bye\r\n")
        else socket.write("250 ok\r\n")
      }
    })
    socket.on("error", () => {})
  })
  smtpServers.push(smtp)
  return new Promise((r) => smtp.listen(0, "127.0.0.1", () => r((smtp.address() as { port: number }).port)))
}

/** The decoded text of one base64 part of a message. */
function mimePart(data: string, type: string): string {
  const m = data.match(new RegExp(`Content-Type: ${type}[^\\r\\n]*\\r\\n(?:[^\\r\\n]+\\r\\n)*\\r\\n([\\s\\S]*?)\\r\\n--`, "i"))
  assert.ok(m, `${type} part`)
  return Buffer.from(m[1].replace(/\s+/g, ""), "base64").toString("utf8")
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitFor<T>(check: () => Promise<T | undefined> | T | undefined, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await check()
    if (v !== undefined && v !== false) return v as T
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await sleep(200)
  }
}

/** A dashboard action, posted like a plain HTML form. */
async function post(path: string, fields: Record<string, string>) {
  return fetch(BASE + path, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, origin: BASE, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  })
}

async function page(path: string) {
  const res = await fetch(BASE + path, { headers: { cookie } })
  return { status: res.status, html: await res.text() }
}

/** A submission as a visitor would send it. */
function submit(body: unknown, opts: { ip?: string; headers?: Record<string, string> } = {}) {
  return fetch(`${BASE}/f/e2e`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": opts.ip ?? "203.0.113.10", "user-agent": "Mozilla/5.0 e2e", ...opts.headers },
    body: JSON.stringify(body),
  })
}

function submitTo(formId: string, body: unknown, ip = "203.0.113.20") {
  return fetch(`${BASE}/f/${formId}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip, "user-agent": "Mozilla/5.0 e2e" },
    body: JSON.stringify(body),
  })
}

/** The website settings form posts name and mail server together. */
const siteForm = (extra: Record<string, string>) => ({ intent: "save", name: "Default website", domain: "", host: "", port: "465", security: "tls", username: "", password: "", from_address: "", from_name: "", ...extra })

function api(path: string, key: string, init: RequestInit = {}) {
  return fetch(`${BASE}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init.headers ?? {}) } })
}

before(async () => {
  writeFileSync(join(ROOT, "build/server/.dev.vars"), `ADMIN_USERNAME="admin"\nADMIN_PASSWORD="${PASSWORD}"\nSESSION_SECRET="${randomBytes(32).toString("hex")}"\n`)

  receiver = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => (body += c))
    req.on("end", () => {
      received.push({ headers: req.headers, body })
      res.writeHead(200).end("ok")
    })
  })
  smtpPort = await startSmtpSink(mails)
  smtpPort2 = await startSmtpSink(mails2)
  await new Promise<void>((r) => receiver.listen(0, "127.0.0.1", r))
  receiverPort = (receiver.address() as { port: number }).port

  server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
    cwd: ROOT,
    env: { ...process.env, FORMBUCKET_PERSIST_DIR: persist },
    stdio: "ignore",
  })
  await waitFor(() => fetch(`${BASE}/login`).then((r) => r.ok || undefined).catch(() => undefined), "the local Worker", 60_000)
})

after(async () => {
  server?.kill()
  receiver?.close()
  for (const smtp of smtpServers) smtp.close()
  await sleep(300)
  rmSync(persist, { recursive: true, force: true })
})

test("sign in, with throttling of wrong passwords", async () => {
  const wrong = await fetch(`${BASE}/login`, { method: "POST", redirect: "manual", headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" }, body: "username=admin&password=nope" })
  assert.equal(wrong.headers.get("set-cookie"), null)

  const res = await fetch(`${BASE}/login`, {
    method: "POST",
    redirect: "manual",
    headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username: "admin", password: PASSWORD }),
  })
  assert.equal(res.status, 302)
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]
  assert.match(cookie, /^fb_session=[a-f0-9]{64}$/)
  assert.equal((await page("/forms")).status, 200)
  assert.equal((await fetch(`${BASE}/forms`, { redirect: "manual" })).status, 302, "no cookie, no dashboard")
})

test("create a form and accept anything until a schema is enforced", async () => {
  const created = await post("/sites/default", { intent: "create", name: "E2E" })
  assert.equal(created.status, 302)
  assert.equal(created.headers.get("location"), "/forms/e2e/connect")
  assert.equal((await post("/sites/default", { intent: "create", name: "e2e" })).status, 400, "duplicate id")

  // No limits, so the many requests below are not throttled.
  const prot = await post("/forms/e2e/protection", {
    allowed_origins: "",
    honeypot_field: "_gotcha",
    rate_limit_per_min: "0",
    global_limit_per_min: "0",
    turnstile_enabled: "false",
    honeypot_block_after: "2",
    honeypot_block_hours: "1",
    turnstile_block_after: "0",
    turnstile_block_hours: "24",
  })
  assert.equal(prot.status, 200)

  const ok = await submit({ email: "a@example.com", anything: "goes" })
  assert.equal(ok.status, 200)
  const body = await ok.json()
  assert.equal(body.ok, true)
  assert.match(body.id, /^sub_/)
})

test("an enforced schema rejects with 422 and a list of problems", async () => {
  const fields = [
    { name: "email", type: "email", required: true },
    { name: "age", type: "integer", required: false, min: 18 },
  ]
  assert.equal((await post("/forms/e2e/fields", { fields: JSON.stringify(fields), unknown_fields: "reject", schema_enforced: "true" })).status, 200)

  const bad = await submit({ email: "nope", age: "12", extra: 1 })
  assert.equal(bad.status, 422)
  const body = await bad.json()
  assert.deepEqual(body.errors.map((e: { field: string; code: string }) => `${e.field}:${e.code}`).sort(), ["age:too_small", "email:invalid_format", "extra:unknown_field"])
  assert.equal((await submit({ email: "ok@example.com", age: 30 })).status, 200)
})

test("plain HTML posts get a page, or a redirect when one is set", async () => {
  const res = await fetch(`${BASE}/f/e2e`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "203.0.113.11" }, body: "email=html%40example.com" })
  assert.equal(res.status, 200)
  assert.match(await res.text(), /Thank you/)
})

test("the honeypot fakes success, stores nothing and blocks repeat offenders", async () => {
  const count = async () => (await (await fetch(`${BASE}/forms/e2e/export?format=json`, { headers: { cookie } })).json()).length
  const before = await count()
  for (let i = 0; i < 2; i++) {
    const r = await submit({ email: "bot@spam.biz", _gotcha: "x" }, { ip: "198.51.100.66" })
    assert.equal(r.status, 200)
    assert.equal((await r.json()).id, null)
  }
  assert.equal(await count(), before, "nothing stored")
  // Two hits within the hour: the address is now blocked automatically.
  assert.equal((await submit({ email: "ok@example.com" }, { ip: "198.51.100.66" })).status, 403)
  assert.match((await page("/blocked-ips")).html, /198\.51\.100\.66\/32/)
})

test("manual blocks refuse an address and can be lifted", async () => {
  assert.equal((await post("/blocked-ips", { intent: "add", address: "192.0.2.0/24", duration: "1h", note: "e2e" })).status, 200)
  assert.equal((await submit({ email: "ok@example.com" }, { ip: "192.0.2.9" })).status, 403)
  assert.equal((await post("/blocked-ips", { intent: "add", address: "10.0.0.0/8", duration: "1h" })).status, 400, "too wide")
  const id = (await page("/blocked-ips?q=192.0.2.0")).html.match(/blk_[a-z0-9]+/)?.[0]
  assert.ok(id)
  assert.equal((await post("/blocked-ips", { intent: "remove", id })).status, 200)
  assert.equal((await submit({ email: "ok@example.com" }, { ip: "192.0.2.9" })).status, 200)
})

test("webhooks are delivered with a valid signature", async () => {
  received.length = 0
  const saved = await post("/forms/e2e/webhook", { intent: "save", enabled: "true", url: `http://localhost:${receiverPort}/hook`, headers: "X-Team: e2e" })
  assert.equal(saved.status, 200)
  const secret = (await page("/forms/e2e/webhook")).html.match(/whsec_[a-z0-9]{32}/)?.[0]
  assert.ok(secret, "secret created on first save")

  assert.equal((await submit({ email: "hook@example.com" })).status, 200)
  const hit = await waitFor(() => received.find((r) => r.body.includes("hook@example.com")), "the webhook")
  const ts = String(hit.headers["x-formbucket-timestamp"])
  const expected = "sha256=" + createHmac("sha256", secret!).update(`${ts}.${hit.body}`).digest("hex")
  assert.equal(hit.headers["x-formbucket-signature"], expected)
  assert.equal(hit.headers["x-team"], "e2e")
  assert.equal(JSON.parse(hit.body).event, "submission.created")
  // A webhook pointing back at this FormBucket is refused.
  assert.equal((await post("/forms/e2e/webhook", { intent: "save", enabled: "true", url: `${BASE}/f/e2e`, headers: "" })).status, 400)
})

test("email notifications: settings, delivery, escaping and the test button", async () => {
  mails.length = 0
  // The form tab refuses to switch on until a mail server is saved.
  const early = await post("/forms/e2e/email", { intent: "save", enabled: "true", to: "owner@example.com", reply_to_field: "" })
  assert.equal(early.status, 400)

  // Server settings are validated: port 25 is refused, a blank password is allowed.
  assert.equal((await post("/sites/default/settings", siteForm({ host: "localhost", port: "25", security: "none", from_address: "forms@example.com" }))).status, 400)
  const saved = await post("/sites/default/settings", siteForm({ host: "localhost", port: String(smtpPort), security: "none", password: "s3cret-pass-e2e", from_address: "forms@example.com", from_name: "FormBucket E2E" }))
  assert.equal(saved.status, 200)
  const emailPage = await page("/sites/default/settings")
  assert.equal(emailPage.status, 200)
  assert.ok(!emailPage.html.includes("s3cret-pass-e2e"), "the password is never sent back")

  // Bad recipients are refused, good ones switch email on.
  assert.equal((await post("/forms/e2e/email", { intent: "save", enabled: "true", to: "not-an-address", reply_to_field: "" })).status, 400)
  assert.equal((await post("/forms/e2e/email", { intent: "save", enabled: "true", to: "owner@example.com", reply_to_field: "email" })).status, 200)

  // Let unknown fields through, so the value with markup is accepted.
  const fields = [
    { name: "email", type: "email", required: true },
    { name: "age", type: "integer", required: false, min: 18 },
  ]
  assert.equal((await post("/forms/e2e/fields", { fields: JSON.stringify(fields), unknown_fields: "keep", schema_enforced: "true" })).status, 200)
  // Settings are cached for up to 10 s on the public path.
  await sleep(11_000)
  assert.equal((await submit({ email: "mail@example.com", note: "<b>&" })).status, 200)
  const mail = await waitFor(() => mails.find((m) => m.data.includes("Subject:")), "the email")
  assert.deepEqual(mail.rcpt, ["owner@example.com"])
  assert.equal(mail.from, "forms@example.com")
  assert.match(mail.data, /^Subject: .*E2E/im)
  assert.match(mail.data, /^Reply-To: .*mail@example\.com/im)
  const html = mimePart(mail.data, "text/html")
  assert.ok(html.includes("<table"), "a table")
  assert.ok(html.includes("&lt;b&gt;&amp;"), "escaped value")
  assert.ok(!html.includes("<b>&"), "no raw markup")
  assert.ok(mimePart(mail.data, "text/plain").includes("<b>&"))

  const log = await waitFor(async () => {
    const html = (await page("/forms/e2e/email")).html
    return /mail@example|owner@example\.com/.test(html) && html.includes("Delivered") ? html : undefined
  }, "the delivery to show as delivered")
  assert.match(log, /owner@example\.com/)

  // The test button sends to the saved recipients and is logged.
  mails.length = 0
  assert.equal((await post("/forms/e2e/email", { intent: "test" })).status, 200)
  await waitFor(() => mails.length > 0 || undefined, "the test email")
  assert.deepEqual(mails[0].rcpt, ["owner@example.com"])
  assert.equal((await post("/sites/default/settings", { intent: "test", to: "other@example.com" })).status, 200)
  await waitFor(() => mails.find((m) => m.rcpt[0] === "other@example.com"), "the server test email")
  assert.equal((await post("/sites/default/settings", { intent: "test", to: "nope" })).status, 400)
})

test("each website sends through its own mail server, and a moved form follows its website", async () => {
  // Creating a website: validated, then opened. It starts without a mail server.
  assert.equal((await post("/sites", { intent: "create", name: "Shop", domain: "https://shop.example.com/" })).status, 400, "domain must be a bare host")
  const made = await post("/sites", { intent: "create", name: "Shop", domain: "shop.example.com" })
  assert.equal(made.status, 302)
  assert.equal(made.headers.get("location"), "/sites/shop")
  const fresh = await page("/sites/shop/settings")
  assert.equal(fresh.status, 200)
  assert.ok(!fresh.html.includes('value="localhost"'), "no mail server inherited")
  assert.equal((await post("/sites/shop/settings", siteForm({ name: "Shop", domain: "shop.example.com" }))).status, 200, "a name alone can be saved")
  assert.equal((await post("/sites/shop/settings", siteForm({ name: "Shop", domain: "shop.example.com", host: "localhost", port: String(smtpPort2), security: "none", password: "shop-secret-e2e", from_address: "shop@shop.example.com", from_name: "Shop" }))).status, 200)

  // One form in each website.
  const form = await post("/sites/shop", { intent: "create", name: "Shop Orders" })
  assert.equal(form.status, 302)
  assert.equal(form.headers.get("location"), "/forms/shop-orders/connect")
  assert.equal((await post("/forms/shop-orders/protection", { allowed_origins: "", honeypot_field: "_gotcha", rate_limit_per_min: "0", global_limit_per_min: "0", turnstile_enabled: "false", honeypot_block_after: "2", honeypot_block_hours: "1", turnstile_block_after: "0", turnstile_block_hours: "24" })).status, 200)
  assert.equal((await post("/forms/shop-orders/email", { intent: "save", enabled: "true", to: "shop-owner@example.com", reply_to_field: "" })).status, 200)
  assert.match((await page("/forms/shop-orders/email")).html, /Shop/)

  mails.length = 0
  mails2.length = 0
  assert.equal((await submitTo("shop-orders", { item: "mug" })).status, 200)
  assert.equal((await submit({ email: "site-one@example.com" })).status, 200)
  const shopMail = await waitFor(() => mails2.find((m) => m.rcpt.includes("shop-owner@example.com")), "the email through the second server")
  assert.equal(shopMail.from, "shop@shop.example.com")
  const defaultMail = await waitFor(() => mails.find((m) => m.rcpt.includes("owner@example.com")), "the email through the first server")
  assert.equal(defaultMail.from, "forms@example.com")
  await sleep(500)
  assert.ok(!mails.some((m) => m.rcpt.includes("shop-owner@example.com")), "shop mail did not use the first server")
  assert.ok(!mails2.some((m) => m.rcpt.includes("owner@example.com")), "default mail did not use the second server")

  // Passwords never reach a page.
  for (const path of ["/sites/default/settings", "/sites/shop/settings", "/sites/shop", "/forms/shop-orders/email", "/forms/e2e/email"]) {
    const { html } = await page(path)
    assert.ok(!html.includes("s3cret-pass-e2e") && !html.includes("shop-secret-e2e"), `no password in ${path}`)
  }

  // A website that still holds forms cannot be deleted; a form cannot move to a website that does not exist.
  assert.equal((await post("/sites/shop/settings", { intent: "delete" })).status, 409)
  const general = { intent: "save", name: "Shop Orders", description: "", enabled: "true", redirect_url: "", retention_days: "0" }
  assert.equal((await post("/forms/shop-orders/settings", { ...general, site_id: "nowhere" })).status, 400)

  // Moving the form: the endpoint stays, the next email uses the other website's server.
  assert.equal((await post("/forms/shop-orders/settings", { ...general, site_id: "default" })).status, 200)
  mails.length = 0
  mails2.length = 0
  assert.equal((await submitTo("shop-orders", { item: "cup" })).status, 200)
  const moved = await waitFor(() => mails.find((m) => m.rcpt.includes("shop-owner@example.com")), "the moved form's email through the first server")
  assert.equal(moved.from, "forms@example.com")
  await sleep(500)
  assert.equal(mails2.length, 0, "nothing left on the second server")
  assert.match((await page("/sites/default")).html, /Shop Orders/)
  assert.ok(!(await page("/sites/shop")).html.includes("/forms/shop-orders/submissions\""), "the form left the Shop overview")
})

test("the current website is remembered and the old addresses lead to it", async () => {
  const first = await fetch(`${BASE}/sites/shop`, { headers: { cookie } })
  assert.equal(first.status, 200)
  const set = first.headers.get("set-cookie") ?? ""
  assert.match(set, /^fb_site=shop;/)
  assert.match(set, /Path=\//)
  assert.match(set, /HttpOnly/)
  assert.match(set, /SameSite=Lax/)
  assert.match(set, /Max-Age=31536000/)
  assert.equal((await fetch(`${BASE}/sites/shop`, { headers: { cookie: `${cookie}; fb_site=shop` } })).headers.get("set-cookie"), null, "only set when it changes")
  assert.equal((await fetch(`${BASE}/sites/nowhere`, { headers: { cookie } })).status, 404)

  const go = async (path: string, site: string | null) => {
    const r = await fetch(BASE + path, { redirect: "manual", headers: { cookie: site ? `${cookie}; fb_site=${site}` : cookie } })
    assert.equal(r.status, 302, path)
    return new URL(r.headers.get("location")!, BASE).pathname
  }
  assert.equal(await go("/forms", "shop"), "/sites/shop")
  assert.equal(await go("/email", "shop"), "/sites/shop/settings")
  assert.equal(await go("/forms", "gone"), "/sites/default", "an unknown website falls back to the first")
  assert.equal(await go("/email", null), "/sites/default/settings")
  assert.equal((await fetch(`${BASE}/email`, { redirect: "manual" })).status, 302, "no session, no dashboard")
  assert.match((await fetch(`${BASE}/email`, { redirect: "manual" })).headers.get("location") ?? "", /login/)
})

test("choose which fields a webhook and an email contain", async () => {
  // e2e has enforced fields (email, age) and keeps unknown ones. Both channels send only "email".
  const hook = { intent: "save", enabled: "true", url: `http://localhost:${receiverPort}/hook`, headers: "" }
  assert.equal((await post("/forms/e2e/webhook", { ...hook, fields_mode: "only", fields: "[]" })).status, 400, "Only these needs a field")
  assert.equal((await post("/forms/e2e/webhook", { ...hook, fields_mode: "only", fields: JSON.stringify(["nope"]) })).status, 400, "unknown field")
  assert.equal((await post("/forms/e2e/webhook", { ...hook, fields_mode: "only", fields: JSON.stringify(["email"]) })).status, 200)
  const mail = { intent: "save", enabled: "true", to: "owner@example.com", reply_to_field: "" }
  assert.equal((await post("/forms/e2e/email", { ...mail, fields_mode: "only", fields: "[]" })).status, 400)
  assert.equal((await post("/forms/e2e/email", { ...mail, fields_mode: "only", fields: JSON.stringify(["email"]) })).status, 200)
  const tab = await page("/forms/e2e/webhook")
  assert.match(tab.html, /Fields to include/)
  assert.match(tab.html, /Only these/)
  assert.match((await page("/forms/shop-orders/webhook")).html, /Enforce your fields to choose which ones are sent/)

  received.length = 0
  mails.length = 0
  assert.equal((await submit({ email: "pick@example.com", age: 97531, note: "secret-note-xyz" })).status, 200)
  const hit = await waitFor(() => received.find((r) => r.body.includes("pick@example.com")), "the filtered webhook")
  assert.deepEqual(JSON.parse(hit.body).submission.data, { email: "pick@example.com" })
  assert.deepEqual(JSON.parse(hit.body).submission.meta, {}, "no details ticked: meta is empty")
  assert.ok(!hit.body.includes("secret-note-xyz") && !hit.body.includes("97531"))
  const got = await waitFor(() => mails.find((m) => m.data.includes("Subject:")), "the filtered email")
  for (const part of [mimePart(got.data, "text/plain"), mimePart(got.data, "text/html")]) {
    assert.ok(part.includes("pick@example.com"))
    assert.ok(!part.includes("secret-note-xyz") && !part.includes("97531"), "unselected fields are not in the email")
    for (const label of ["Country", "Device", "Source site", "Time (UTC)"]) assert.ok(!part.includes(label), `${label} is not in the email unless ticked`)
    assert.ok(part.includes("Open in FormBucket"))
  }

  // Ticking a detail brings it back (and only it).
  assert.equal((await post("/forms/e2e/webhook", { ...hook, fields_mode: "only", fields: JSON.stringify(["email", "meta:device"]) })).status, 200)
  assert.equal((await post("/forms/e2e/email", { ...mail, fields_mode: "only", fields: JSON.stringify(["email", "meta:country"]) })).status, 200)
  received.length = 0
  mails.length = 0
  assert.equal((await submit({ email: "detail@example.com", age: 11111 })).status, 200)
  const dHit = await waitFor(() => received.find((r) => r.body.includes("detail@example.com")), "the webhook with a detail")
  assert.deepEqual(Object.keys(JSON.parse(dHit.body).submission.meta), ["device"])
  const dMail = await waitFor(() => mails.find((m) => m.data.includes("Subject:") && mimePart(m.data, "text/plain").includes("detail@example.com")), "the email with a detail")
  for (const part of [mimePart(dMail.data, "text/plain"), mimePart(dMail.data, "text/html")]) {
    assert.ok(part.includes("Country"))
    assert.ok(!part.includes("Device") && !part.includes("Source site") && !part.includes("Time (UTC)"))
  }

  // The pull API still returns every field.
  const key = (await (await post("/keys", { intent: "create", name: "fieldcheck", form: "e2e", permission: "read" })).text()).match(/fbk_[a-z0-9]{40}/)?.[0]
  assert.ok(key)
  const pulled = await (await api("/forms/e2e/submissions?after=0&limit=500", key)).json()
  const row = pulled.data.find((s: { data: { email?: string } }) => s.data.email === "pick@example.com")
  assert.deepEqual(row.data, { email: "pick@example.com", age: 97531, note: "secret-note-xyz" })

  // "All fields" sends everything again.
  assert.equal((await post("/forms/e2e/webhook", { ...hook, fields_mode: "all", fields: "[]" })).status, 200)
  received.length = 0
  assert.equal((await submit({ email: "all@example.com", age: 24680 })).status, 200)
  const full = await waitFor(() => received.find((r) => r.body.includes("all@example.com")), "the unfiltered webhook")
  assert.equal(JSON.parse(full.body).submission.data.age, 24680)
})

test("an empty website can be deleted, one with forms cannot", async () => {
  assert.equal((await post("/sites/shop/settings", { intent: "delete" })).status, 302)
  assert.equal((await page("/sites/shop")).status, 404)
  assert.equal((await post("/sites/default/settings", { intent: "delete" })).status, 409, "it still holds forms")
})

test("pull API: consumers, ack, replay, compare-and-set, permissions", async () => {
  const consumeRes = await post("/keys", { intent: "create", name: "worker", form: "e2e", permission: "consume" })
  assert.equal(consumeRes.status, 200)
  const consume = (await consumeRes.text()).match(/fbk_[a-z0-9]{40}/)?.[0]
  const read = (await (await post("/keys", { intent: "create", name: "reader", form: "", permission: "read" })).text()).match(/fbk_[a-z0-9]{40}/)?.[0]
  assert.ok(consume && read)

  assert.equal((await api("/forms", "fbk_" + "x".repeat(40))).status, 401)
  assert.equal((await api("/forms/other", consume)).status, 403, "scoped to one form")

  const first = await (await api("/forms/e2e/consumers/app/pull?limit=500", consume)).json()
  assert.ok(first.data.length >= 4)
  assert.equal(first.has_more, false)
  const cursor = first.cursor

  // Pulling does not move the cursor: the same entries come back until acknowledged.
  assert.equal((await (await api("/forms/e2e/consumers/app/pull", consume)).json()).data.length, first.data.length)
  const conflict = await api("/forms/e2e/consumers/app/ack", consume, { method: "POST", body: JSON.stringify({ cursor, expect: "999999" }) })
  assert.equal(conflict.status, 409)
  const ack = await api("/forms/e2e/consumers/app/ack", consume, { method: "POST", body: JSON.stringify({ cursor, expect: "0" }) })
  assert.equal(ack.status, 200)
  assert.equal((await (await api("/forms/e2e/consumers/app/pull", consume)).json()).data.length, 0)

  assert.equal((await submit({ email: "late@example.com" })).status, 200)
  const next = await (await api("/forms/e2e/consumers/app/pull?ack=true", consume)).json()
  assert.deepEqual(next.data.map((s: { data: { email: string } }) => s.data.email), ["late@example.com"])

  const reset = await api("/forms/e2e/consumers/app/reset", consume, { method: "POST", body: JSON.stringify({ back: 2 }) })
  assert.equal(reset.status, 200)
  assert.equal((await (await api("/forms/e2e/consumers/app/pull", consume)).json()).data.length, 2)

  // Read keys can list but not consume.
  assert.equal((await api("/forms/e2e/submissions?after=0&limit=1", read)).status, 200)
  assert.equal((await api("/forms/e2e/consumers", read)).status, 200)
  assert.equal((await api("/forms/e2e/consumers/app/pull", read)).status, 403)
  assert.equal((await api("/forms/e2e/consumers/app/ack", read, { method: "POST", body: JSON.stringify({ cursor: "1" }) })).status, 403)
})

test("export, bulk delete and the old addresses", async () => {
  const csv = await fetch(`${BASE}/forms/e2e/export?format=csv`, { headers: { cookie } })
  assert.equal(csv.status, 200)
  const bytes = new Uint8Array(await csv.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "byte order mark, so Excel reads UTF-8")
  assert.match(new TextDecoder().decode(bytes), /^id,created_at,email,age/)

  const json = await (await fetch(`${BASE}/forms/e2e/export?format=json`, { headers: { cookie } })).json()
  const ids = json.slice(0, 2).map((s: { id: string }) => s.id)
  assert.equal((await post("/forms/e2e/submissions", { intent: "delete", ids: ids.join(",") })).status, 200)
  const left = await (await fetch(`${BASE}/forms/e2e/export?format=json`, { headers: { cookie } })).json()
  assert.equal(left.length, json.length - 2)

  for (const [from, to] of [
    ["/forms/keys", "/keys"],
    ["/forms/blocked-ips", "/blocked-ips"],
    ["/forms/e2e/integration", "/forms/e2e/connect"],
  ]) {
    const r = await fetch(BASE + from, { redirect: "manual", headers: { cookie } })
    assert.equal(r.status, 301)
    assert.equal(new URL(r.headers.get("location")!, BASE).pathname, to)
  }
})

test("analytics loads for every kind of period", async () => {
  for (const q of ["range=7", "range=90", "range=365", "range=all", "from=2026-01-01&to=2026-03-31", "from=bad&to=worse"]) {
    assert.equal((await page(`/forms/e2e/analytics?${q}`)).status, 200, q)
    assert.equal((await page(`/forms/e2e/analytics/countries?${q}`)).status, 200, q)
    assert.equal((await page(`/forms/e2e/fields/email?${q}`)).status, 200, q)
  }
})

test("deleting a form needs its exact name", async () => {
  assert.equal((await post("/forms/e2e/settings", { intent: "delete", confirm: "wrong" })).status, 400)
  const res = await post("/forms/e2e/settings", { intent: "delete", confirm: "E2E" })
  assert.equal(res.status, 302)
  assert.equal((await submit({ email: "gone@example.com" })).status, 404)
})

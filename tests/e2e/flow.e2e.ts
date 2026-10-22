// End-to-end test against a real local Worker (workerd + local D1), through HTTP only.
// Run with `npm run test:e2e` (builds first). Uses its own throwaway credentials and database,
// so it never touches your .dev.vars or your local data.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn, type ChildProcess } from "node:child_process"
import { createHmac, randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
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
  const created = await post("/forms", { intent: "create", name: "E2E" })
  assert.equal(created.status, 302)
  assert.equal(created.headers.get("location"), "/forms/e2e/connect")
  assert.equal((await post("/forms", { intent: "create", name: "e2e" })).status, 400, "duplicate id")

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

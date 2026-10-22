import { test } from "node:test"
import assert from "node:assert/strict"
import { originAllowed, parseOriginList } from "../app/lib/origins.ts"
import { parseGeneralSettings, parseProtectionSettings, slugify } from "../app/lib/form-settings.ts"
import { headersToLines, parseHeaderLines } from "../app/lib/webhook-config.ts"
import { columnOrder, csvCell, csvLine } from "../app/lib/csv.ts"
import { fieldTitle, rejectionLabel } from "../app/lib/labels.ts"

test("origin list: trims, dedupes, refuses junk", () => {
  assert.deepEqual(parseOriginList("https://a.com/\n a.com , *.b.com\n\nhttps://a.com"), { ok: true, origins: ["https://a.com", "a.com", "*.b.com"] })
  assert.equal(parseOriginList("javascript:alert(1)").ok, false)
  assert.equal(parseOriginList("https://a.com/path").ok, false)
  assert.equal(parseOriginList(Array.from({ length: 51 }, (_, i) => `s${i}.com`).join("\n")).ok, false)
})

test("origin matching: exact origin, host, wildcard subdomains only", () => {
  assert.equal(originAllowed(null, []), true)
  assert.equal(originAllowed(null, ["a.com"]), false)
  assert.equal(originAllowed("https://a.com", ["https://a.com"]), true)
  assert.equal(originAllowed("http://a.com", ["https://a.com"]), false)
  assert.equal(originAllowed("https://a.com:8443", ["a.com"]), true)
  assert.equal(originAllowed("https://x.a.com", ["*.a.com"]), true)
  assert.equal(originAllowed("https://a.com", ["*.a.com"]), false)
  assert.equal(originAllowed("https://evil-a.com", ["*.a.com"]), false)
})

test("general settings: valid input becomes column values", () => {
  const r = parseGeneralSettings({ name: "  Contact ", description: "x", enabled: "true", redirect_url: "https://a.com/thanks", retention_days: "90" })
  assert.deepEqual(r, { ok: true, values: { name: "Contact", description: "x", enabled: true, redirect_url: "https://a.com/thanks", retention_days: 90 } })
})

test("general settings: one error per field", () => {
  const r = parseGeneralSettings({ name: " ", redirect_url: "ftp://x", retention_days: "-1" })
  assert.equal(r.ok, false)
  if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ["name", "redirect_url", "retention_days"])
})

const protection = {
  allowed_origins: "",
  honeypot_field: "_gotcha",
  rate_limit_per_min: "10",
  global_limit_per_min: "120",
  turnstile_enabled: "false",
  turnstile_site_key: "",
  turnstile_secret: "",
  honeypot_block_after: "0",
  honeypot_block_hours: "24",
  turnstile_block_after: "3",
  turnstile_block_hours: "0",
}

test("protection settings: defaults parse, empty secret keeps the stored one", () => {
  const r = parseProtectionSettings(protection, false)
  assert.equal(r.ok, true)
  if (r.ok) {
    assert.equal(r.values.turnstile_secret, undefined)
    assert.equal(r.values.turnstile_block_hours, 0) // permanent
    assert.equal(r.values.turnstile_block_after, 3)
  }
})

test("protection settings: Turnstile needs both keys, a stored secret counts", () => {
  const on = { ...protection, turnstile_enabled: "true", turnstile_site_key: "0x4AAAAAAAtest" }
  const without = parseProtectionSettings(on, false)
  assert.equal(without.ok, false)
  if (!without.ok) assert.ok(without.errors.turnstile_secret)
  assert.equal(parseProtectionSettings(on, true).ok, true)
})

test("protection settings: bad numbers and honeypot names are refused", () => {
  const r = parseProtectionSettings({ ...protection, rate_limit_per_min: "1.5", global_limit_per_min: "abc", honeypot_field: "a b", honeypot_block_hours: "99999" }, false)
  assert.equal(r.ok, false)
  if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ["global_limit_per_min", "honeypot_block_hours", "honeypot_field", "rate_limit_per_min"])
})

test("slugify: form ids are URL-safe", () => {
  assert.equal(slugify("Contact Form"), "contact-form")
  assert.equal(slugify("Café Été!"), "cafe-ete")
  assert.equal(slugify("***"), "")
})

test("webhook headers: parse, refuse reserved and malformed lines, round-trip", () => {
  const r = parseHeaderLines("Authorization: Bearer x\n\nX-Team: a: b")
  assert.deepEqual(r, { ok: true, headers: { Authorization: "Bearer x", "X-Team": "a: b" } })
  if (r.ok) assert.equal(headersToLines(r.headers), "Authorization: Bearer x\nX-Team: a: b")
  assert.equal(parseHeaderLines("X-FormBucket-Signature: forged").ok, false)
  assert.equal(parseHeaderLines("Host: evil").ok, false)
  assert.equal(parseHeaderLines("no colon here").ok, false)
})

test("csv: formulas neutralised, quoting, column order", () => {
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)")
  assert.equal(csvCell("-1"), "'-1")
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"')
  assert.equal(csvCell(null), "")
  assert.equal(csvCell({ a: 1 }), '"{""a"":1}"')
  assert.equal(csvLine(["x", 1, true]), "x,1,true")
  assert.deepEqual(columnOrder(["email", "name"], [{ name: 1, zeta: 1 }, { alpha: 1 }]), ["email", "name", "alpha", "zeta"])
})

test("labels: field titles and rejection codes", () => {
  assert.equal(fieldTitle("first_name"), "First name")
  assert.equal(fieldTitle("companyName"), "Company name")
  assert.equal(fieldTitle("email"), "Email")
  assert.equal(rejectionLabel("required"), "Missing")
  assert.equal(rejectionLabel("brand_new_code"), "brand new code")
})

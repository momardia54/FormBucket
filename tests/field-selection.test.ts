import { test } from "node:test"
import assert from "node:assert/strict"
import { detailKey, effectiveSelection, pickMeta, selectedDetails, parseSelection, pickFields, serializeSelection, validateSelection } from "../app/lib/field-selection.ts"

const form = { schema_enforced: true, fields: [{ name: "email" }, { name: "message" }, { name: "phone" }] }

test("pickFields keeps only selected keys and treats null as all", () => {
  const data = { email: "a@b.co", message: "hi", extra: "x" }
  assert.deepEqual({ ...pickFields(data, ["email", "phone"]) }, { email: "a@b.co" })
  assert.equal(pickFields(data, null), data)
  assert.deepEqual({ ...pickFields(data, ["nope"]) }, {})
})

test("pickFields is safe with __proto__ keys", () => {
  const out = pickFields({ email: "a" }, ["__proto__", "email"])
  assert.deepEqual({ ...out }, { email: "a" })
})

test("effectiveSelection applies only to enforced schemas with fields", () => {
  assert.deepEqual(effectiveSelection(form, ["email"]), ["email"])
  assert.equal(effectiveSelection({ ...form, schema_enforced: false }, ["email"]), null)
  assert.equal(effectiveSelection({ schema_enforced: true, fields: [] }, ["email"]), null)
  assert.equal(effectiveSelection(form, null), null)
  assert.equal(effectiveSelection(form, []), null)
})

test("effectiveSelection drops removed fields and falls back to all when none remain", () => {
  assert.deepEqual(effectiveSelection(form, ["email", "gone"]), ["email"])
  assert.equal(effectiveSelection(form, ["gone"]), null)
})

test("validateSelection: empty is all, unknown names are refused, duplicates collapse", () => {
  const names = ["email", "message"]
  assert.deepEqual(validateSelection([], names), { ok: true, value: null })
  assert.deepEqual(validateSelection([" ", ""], names), { ok: true, value: null })
  assert.deepEqual(validateSelection(["email", "email"], names), { ok: true, value: ["email"] })
  const bad = validateSelection(["email", "nope"], names)
  assert.ok(!bad.ok && /nope/.test(bad.errors.fields))
})

test("selection storage round-trips and unreadable values mean all", () => {
  assert.equal(serializeSelection(null), "")
  assert.equal(serializeSelection([]), "")
  assert.deepEqual(parseSelection(serializeSelection(["a", "b"])), ["a", "b"])
  for (const raw of ["", "{", "[]", '{"a":1}', "[1]", null, undefined]) assert.equal(parseSelection(raw as string), null, String(raw))
})

test("detail keys are reserved: no field name can equal one", async () => {
  const { FIELD_NAME_RE } = await import("../app/lib/schema.ts")
  for (const n of ["time", "country", "device", "referrer"] as const) assert.ok(!FIELD_NAME_RE.test(detailKey(n)))
  assert.equal(detailKey("country"), "meta:country")
})

test("pickFields ignores detail keys, even for a visitor field called like one", () => {
  assert.deepEqual({ ...pickFields({ email: "a", "meta:country": "x" }, ["email", "meta:country"]) }, { email: "a" })
})

test("details: selection keeps only ticked ones, fields-only selections send none", () => {
  const meta = { country: "US", device: "desktop", referrer: "example.com" }
  assert.equal(pickMeta(meta, null), meta)
  assert.deepEqual(pickMeta(meta, ["email"]), {})
  assert.deepEqual(pickMeta(meta, ["email", "meta:country", "meta:referrer"]), { country: "US", referrer: "example.com" })
  assert.deepEqual(selectedDetails(null), ["time", "country", "device", "referrer"])
  assert.deepEqual(selectedDetails(["email", "meta:time"]), ["time"])
})

test("selection: a detail alone is allowed, unknown meta keys are refused", () => {
  assert.deepEqual(effectiveSelection(form, ["meta:device"]), ["meta:device"])
  assert.deepEqual(effectiveSelection(form, ["gone", "meta:device"]), ["meta:device"])
  assert.deepEqual(validateSelection(["meta:country"], ["email"]), { ok: true, value: ["meta:country"] })
  assert.ok(!validateSelection(["meta:nope"], ["email"]).ok)
})

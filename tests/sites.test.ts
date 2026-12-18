import { test } from "node:test"
import assert from "node:assert/strict"
import { uniqueSlug, validateSite } from "../app/lib/site-settings.ts"

test("site: name is required and trimmed", () => {
  assert.ok(!validateSite({ name: "  ", domain: "" }).ok)
  const r = validateSite({ name: "  My   shop ", domain: "" })
  assert.ok(r.ok && r.value.name === "My shop" && r.value.domain === "")
  assert.ok(!validateSite({ name: "x".repeat(81), domain: "" }).ok)
})

test("site: domain is optional, lowercased, hostname only", () => {
  const r = validateSite({ name: "A", domain: "WWW.Example.com" })
  assert.ok(r.ok && r.value.domain === "www.example.com")
  for (const d of ["https://example.com", "example.com/", "example.com/path", "exa mple.com", "localhost", "example.com:8080", "-a.com"]) {
    const bad = validateSite({ name: "A", domain: d })
    assert.ok(!bad.ok && bad.errors.domain, d)
  }
})

test("site: ids get -2, -3 when taken", () => {
  assert.equal(uniqueSlug("shop", new Set()), "shop")
  assert.equal(uniqueSlug("shop", new Set(["shop"])), "shop-2")
  assert.equal(uniqueSlug("shop", new Set(["shop", "shop-2"])), "shop-3")
  assert.equal(uniqueSlug("", new Set()), "website")
})

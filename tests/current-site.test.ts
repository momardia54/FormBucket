import { test } from "node:test"
import assert from "node:assert/strict"
import { resolveCurrentSite } from "../app/lib/current-site"

const sites = [{ id: "default" }, { id: "shop" }, { id: "blog" }]
const forms = [
  { id: "contact", site_id: "default" },
  { id: "order", site_id: "shop" },
]

test("a form page belongs to its form's website", () => {
  assert.equal(resolveCurrentSite(sites, forms, { formId: "order", siteId: "blog", cookie: "blog" })?.id, "shop")
})

test("a website page uses its own id", () => {
  assert.equal(resolveCurrentSite(sites, forms, { siteId: "blog", cookie: "shop" })?.id, "blog")
})

test("other pages use the last visited website, then the cookie, then the first", () => {
  assert.equal(resolveCurrentSite(sites, forms, { last: "blog", cookie: "shop" })?.id, "blog")
  assert.equal(resolveCurrentSite(sites, forms, { cookie: "shop" })?.id, "shop")
  assert.equal(resolveCurrentSite(sites, forms, {})?.id, "default")
})

test("ids that no longer exist are skipped", () => {
  assert.equal(resolveCurrentSite(sites, forms, { last: "gone", cookie: "shop" })?.id, "shop")
  assert.equal(resolveCurrentSite(sites, forms, { siteId: "gone", cookie: "gone" })?.id, "default")
  assert.equal(resolveCurrentSite([], forms, {}), null)
})

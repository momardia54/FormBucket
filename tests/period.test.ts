import { test } from "node:test"
import assert from "node:assert/strict"
import { bucketFor, bucketsOf, bucketStart, isoDate, MAX_DAYS, parsePeriod } from "../app/lib/period.ts"

const now = Date.parse("2026-10-22T15:30:00Z")
const created = Date.parse("2025-03-10T08:00:00Z")
const p = (q: string) => parsePeriod(new URLSearchParams(q), now, created)

test("presets end now and start at UTC midnight", () => {
  const week = p("range=7")
  assert.equal(isoDate(week.from), "2026-10-16")
  assert.equal(week.to, now)
  assert.equal(week.days, 7)
  assert.equal(week.bucket, "day")
  assert.equal(p("range=365").bucket, "week")
  assert.equal(p("").key, "30", "default")
  assert.equal(p("range=nonsense").key, "30")
})

test("all time starts at the form's creation day and is grouped by month", () => {
  const all = p("range=all")
  assert.equal(isoDate(all.from), "2025-03-10")
  assert.equal(all.bucket, "month")
  assert.equal(all.query, "range=all")
})

test("custom ranges: inclusive, swapped if reversed, never in the future, capped", () => {
  const c = p("from=2026-10-08&to=2026-10-15")
  assert.equal(c.key, "custom")
  assert.equal(c.days, 8)
  assert.equal(isoDate(c.to), "2026-10-15")
  assert.equal(c.to, Date.parse("2026-10-15T23:59:59.999Z"))
  assert.equal(c.query, "from=2026-10-08&to=2026-10-15")
  assert.equal(p("from=2026-10-15&to=2026-10-08").days, 8)
  assert.equal(p("from=2026-10-20&to=2027-01-01").to, now, "clamped to now")
  assert.equal(p("from=2001-01-01&to=2026-10-22").days, MAX_DAYS)
  assert.equal(p("from=2026-02-30&to=2026-03-01").key, "30", "invalid dates fall back")
})

test("buckets: weeks start on Monday, months on the 1st, no gaps", () => {
  assert.equal(isoDate(bucketStart(Date.parse("2026-10-18T10:00:00Z"), "week")), "2026-10-12") // Sunday -> Monday before
  assert.equal(isoDate(bucketStart(Date.parse("2026-10-19T00:00:00Z"), "week")), "2026-10-19") // Monday
  assert.equal(isoDate(bucketStart(Date.parse("2026-10-22T10:00:00Z"), "month")), "2026-10-01")
  assert.equal(bucketsOf(p("range=7")).length, 7)
  const months = bucketsOf(p("range=all"))
  assert.equal(months[0].key, "2025-03-01")
  assert.equal(months.at(-1)!.key, "2026-10-01")
  assert.equal(months.length, 20)
  assert.equal(bucketFor(93), "day")
  assert.equal(bucketFor(94), "week")
  assert.equal(bucketFor(401), "month")
})

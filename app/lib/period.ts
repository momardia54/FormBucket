// The time window of the analytics page. Pure (no Workers APIs), all in UTC.
// Long windows are grouped by week or month so a chart never has hundreds of bars.

const DAY = 86_400_000

export type Bucket = "day" | "week" | "month"

export type Period = {
  /** "7", "30", "90", "180", "365", "all" or "custom" */
  key: string
  /** First millisecond included (UTC midnight). */
  from: number
  /** Last millisecond included. */
  to: number
  days: number
  bucket: Bucket
  label: string
  /** Query string that selects this period again (for links and the detail panels). */
  query: string
}

export const PRESETS = [
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "180", label: "Last 6 months", days: 182 },
  { key: "365", label: "Last 12 months", days: 365 },
] as const

/** The longest custom window; it is shown by month. */
export const MAX_DAYS = 366 * 5

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const startOfDay = (t: number) => Math.floor(t / DAY) * DAY
export const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10)

function parseDate(s: string | null): number | null {
  if (!s || !DATE_RE.test(s)) return null
  const t = Date.parse(`${s}T00:00:00Z`)
  return Number.isNaN(t) || isoDate(t) !== s ? null : t
}

export function bucketFor(days: number): Bucket {
  return days <= 93 ? "day" : days <= 400 ? "week" : "month"
}

const fmt = (t: number, opts: Intl.DateTimeFormatOptions) => new Date(t).toLocaleDateString("en-US", { timeZone: "UTC", ...opts })
export const formatDay = (t: number) => fmt(t, { day: "numeric", month: "short", year: "numeric" })

function make(key: string, from: number, to: number, label: string, query: string): Period {
  const days = Math.round((startOfDay(to) - from) / DAY) + 1
  return { key, from, to, days, bucket: bucketFor(days), label, query }
}

/**
 * Reads `?range=7|30|90|180|365|all` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`. Anything invalid falls back to the
 * last 30 days. `firstDay` is where "all" starts (the form's creation).
 */
export function parsePeriod(params: URLSearchParams, now: number, firstDay: number): Period {
  const today = startOfDay(now)
  const from = parseDate(params.get("from"))
  const to = parseDate(params.get("to"))
  if (from !== null && to !== null) {
    let a = Math.min(from, to)
    const b = Math.min(Math.max(from, to), today)
    if (a > b) a = b
    if ((b - a) / DAY + 1 > MAX_DAYS) a = b - (MAX_DAYS - 1) * DAY
    const end = b === today ? now : b + DAY - 1
    return make("custom", a, end, `${formatDay(a)} – ${formatDay(b)}`, `from=${isoDate(a)}&to=${isoDate(b)}`)
  }
  const range = params.get("range")
  if (range === "all") {
    const start = Math.max(Math.min(startOfDay(firstDay), today), today - (MAX_DAYS - 1) * DAY)
    return make("all", start, now, "All time", "range=all")
  }
  const preset = PRESETS.find((p) => p.key === range) ?? PRESETS[1]
  return make(preset.key, today - (preset.days - 1) * DAY, now, preset.label, `range=${preset.key}`)
}

/** Start of the bucket that contains `t`. Weeks start on Monday. */
export function bucketStart(t: number, bucket: Bucket): number {
  const day = startOfDay(t)
  if (bucket === "day") return day
  const d = new Date(day)
  if (bucket === "week") return day - ((d.getUTCDay() + 6) % 7) * DAY
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
}

/** Every bucket of the period, in order, so a chart has no gaps. Keys are ISO dates of the bucket start. */
export function bucketsOf(p: Period): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = []
  let t = bucketStart(p.from, p.bucket)
  while (t <= p.to) {
    const label =
      p.bucket === "month" ? fmt(t, { month: "short", year: "numeric" }) : p.days > 366 || p.bucket === "week" ? fmt(t, { month: "short", day: "numeric", year: "2-digit" }) : fmt(t, { month: "short", day: "numeric" })
    out.push({ key: isoDate(t), label })
    if (p.bucket === "month") {
      const d = new Date(t)
      t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
    } else t += (p.bucket === "week" ? 7 : 1) * DAY
  }
  return out
}

/** SQLite expression giving the same bucket key as `bucketStart` for a `created_at` column in ms. */
export function bucketSql(bucket: Bucket, column = "created_at"): string {
  const d = `${column} / 1000, 'unixepoch'`
  if (bucket === "day") return `date(${d})`
  if (bucket === "week") return `date(${d}, '-6 days', 'weekday 1')`
  return `date(${d}, 'start of month')`
}

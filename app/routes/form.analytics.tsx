import { useState } from "react"
import { Link, useLoaderData } from "react-router"
import { ChevronRight, Info } from "lucide-react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import type { Route } from "./+types/form.analytics"
import { Page } from "~/components/page-header"
import { FieldInsightsSheet } from "~/components/field-insights-sheet"
import { PeriodPicker } from "~/components/period-picker"
import { formatDay } from "~/lib/period"
import { BreakdownSheet } from "~/components/breakdown-sheet"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "~/components/ui/chart"
import { blockReasonLabel, countryLabel, deviceLabel, fieldTitle, rejectionLabel } from "~/lib/labels"
import { cn } from "~/lib/utils"
import { requireForm } from "~/server/dashboard.server"
import { getAnalytics, periodFrom, type BreakdownKind, type DimensionRow } from "~/server/analytics.server"

export const meta: Route.MetaFunction = () => [{ title: "Analytics | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const period = periodFrom(new URL(request.url), form)
  return { formId: form.id, originsSet: form.allowed_origins.length > 0, analytics: await getAnalytics(env, form, period) }
}

// Series colors in fixed order (see app.css): submitted, rejected, blocked.
const outcomeConfig = {
  submit: { label: "Submitted", color: "var(--chart-1)" },
  reject: { label: "Rejected", color: "var(--chart-2)" },
  blocked: { label: "Spam and blocked", color: "var(--chart-3)" },
} satisfies ChartConfig
const viewConfig = { view: { label: "Views", color: "var(--chart-1)" } } satisfies ChartConfig

const pct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 1000) / 10) : null)
const n = (v: number) => v.toLocaleString("en-US")

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Horizontal bars: one per row, scaled to the largest. */
function Bars({ rows, onSelect }: { rows: { key: string; label: string; value: number; detail?: string }[]; onSelect?: (key: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const inner = (
          <>
            <span className="flex justify-between gap-2 text-sm">
              <span className="truncate">{r.label}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">{r.detail ?? n(r.value)}</span>
            </span>
            <span className="mt-1 block h-1.5 rounded-full bg-muted">
              <span className="block h-1.5 rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
            </span>
          </>
        )
        return (
          <li key={r.key}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(r.key)} className="-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1 text-left hover:bg-accent">
                {inner}
              </button>
            ) : (
              inner
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Breakdown({ title, kind, data, tracking, onViewAll }: { title: string; kind: BreakdownKind; data: { rows: DimensionRow[]; more: boolean }; tracking: boolean; onViewAll: () => void }) {
  const label = (name: string) => (kind === "countries" ? countryLabel(name) : kind === "devices" ? deviceLabel(name) : name === "unknown" ? "Unknown" : name)
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>By submissions{tracking ? ", with views" : ""}</CardDescription>
        {data.more && (
          <CardAction>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onViewAll}>
              View all <ChevronRight className="size-3" />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No data in this period.</p>
        ) : (
          <Bars rows={data.rows.map((r) => ({ key: r.name, label: label(r.name), value: r.submit, detail: tracking ? `${n(r.submit)} submitted · ${n(r.view)} views` : n(r.submit) }))} />
        )}
      </CardContent>
    </Card>
  )
}

export default function AnalyticsPage() {
  const { formId, originsSet, analytics: a } = useLoaderData<typeof loader>()
  const [field, setField] = useState<string | null>(null)
  const [viewAll, setViewAll] = useState<BreakdownKind | null>(null)
  const [chart, setChart] = useState<"outcomes" | "views">("outcomes")

  const tracking = a.totals.view > 0
  const blocked = a.totals.spam + a.totals.blocked
  const attempts = a.totals.submit + a.totals.reject
  const conversion = pct(a.totals.submit, a.totals.view)
  const capped = a.blockReasons.some((b) => b.reason === "views_capped")
  const tickFormatter = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}K` : String(v))

  return (
    <Page wide>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {formatDay(a.period.from)} – {formatDay(a.period.to)} · {a.period.days.toLocaleString("en-US")} days, shown by {a.period.bucket}, in UTC
        </p>
        <PeriodPicker period={a.period} />
      </div>

      {a.eventsFrom !== null && (
        <Alert>
          <Info />
          <AlertTitle>Views, rejections and blocks only go back 180 days</AlertTitle>
          <AlertDescription>
            <p>Analytics events are deleted after 180 days, so before {formatDay(a.eventsFrom)} only submissions are counted. Submissions are kept for as long as the form's retention setting allows.</p>
          </AlertDescription>
        </Alert>
      )}

      {!tracking && (
        <Alert>
          <Info />
          <AlertTitle>Views and conversion need the tracking script</AlertTitle>
          <AlertDescription>
            <p>
              Add one script tag to the page that shows your form to see views, started forms and the conversion rate.{" "}
              <Link to="../connect" className="font-medium text-foreground underline underline-offset-2">
                Get the snippet
              </Link>
            </p>
          </AlertDescription>
        </Alert>
      )}
      {capped && (
        <Alert variant="destructive">
          <Info />
          <AlertTitle>Some views were not counted</AlertTitle>
          <AlertDescription>
            <p>Views went above 300 per minute at some point, and the extra ones were dropped to protect the database, so views and conversion are low for those minutes. If that was not real traffic, set the allowed websites under Protection.</p>
          </AlertDescription>
        </Alert>
      )}
      {tracking && !originsSet && (
        <Alert>
          <Info />
          <AlertTitle>Any website can report views for this form</AlertTitle>
          <AlertDescription>
            <p>
              Set the allowed websites under{" "}
              <Link to="../protection" className="font-medium text-foreground underline underline-offset-2">
                Protection
              </Link>{" "}
              so only your own pages count. That keeps views and conversion accurate.
            </p>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <Tile label="Submitted" value={n(a.totals.submit)} hint={`from ${n(a.visitors.submit)} ${a.visitors.submit === 1 ? "person" : "people"}`} />
        <Tile label="Views" value={tracking ? n(a.totals.view) : "–"} hint={tracking ? `${n(a.visitors.view)} visitors` : "tracking script not added"} />
        <Tile label="Conversion" value={conversion === null ? "–" : `${conversion}%`} hint="submitted per view" />
        <Tile label="Rejected" value={n(a.totals.reject)} hint={attempts > 0 ? `${pct(a.totals.reject, attempts)}% of attempts failed validation` : "failed validation"} />
        <Tile label="Spam and blocked" value={n(blocked)} hint="refused before validation" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {chart === "outcomes" ? "Submissions" : "Views"} per {a.period.bucket}
          </CardTitle>
          <CardDescription>{chart === "outcomes" ? "Every attempt, by what happened to it" : "Page views reported by the tracking script"}</CardDescription>
          {tracking && (
            <CardAction className="inline-flex rounded-md border p-0.5">
              {(["outcomes", "views"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setChart(c)}
                  aria-pressed={chart === c}
                  className={cn("rounded px-2.5 py-1 text-xs font-medium", chart === c ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {c === "outcomes" ? "Submissions" : "Views"}
                </button>
              ))}
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {chart === "outcomes" ? (
            <ChartContainer config={outcomeConfig} className="h-64 w-full">
              <BarChart accessibilityLayer data={a.daily} margin={{ left: -16, right: 4, top: 4 }} barCategoryGap="25%">
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={32} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} tickFormatter={tickFormatter} />
                <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="submit" stackId="a" fill="var(--color-submit)" maxBarSize={24} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="reject" stackId="a" fill="var(--color-reject)" maxBarSize={24} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="blocked" stackId="a" fill="var(--color-blocked)" maxBarSize={24} radius={[4, 4, 0, 0]} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
          ) : (
            <ChartContainer config={viewConfig} className="h-64 w-full">
              <AreaChart accessibilityLayer data={a.daily} margin={{ left: -16, right: 4, top: 4 }}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={32} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} tickFormatter={tickFormatter} />
                <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                <Area dataKey="view" type="monotone" stroke="var(--color-view)" strokeWidth={2} fill="var(--color-view)" fillOpacity={0.1} isAnimationActive={false} />
              </AreaChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        {tracking && (
          <Card className="gap-4">
            <CardHeader>
              <CardTitle className="text-base">Funnel</CardTitle>
              <CardDescription>Where people drop off, as a share of views</CardDescription>
            </CardHeader>
            <CardContent>
              <Bars
                rows={[
                  { key: "view", label: "Saw the form", value: a.totals.view, detail: n(a.totals.view) },
                  { key: "start", label: "Started filling it in", value: a.totals.start, detail: `${n(a.totals.start)} · ${pct(a.totals.start, a.totals.view)}%` },
                  { key: "submit", label: "Submitted", value: a.totals.submit, detail: `${n(a.totals.submit)} · ${conversion}%` },
                ]}
              />
            </CardContent>
          </Card>
        )}

        <Card className="gap-4">
          <CardHeader>
            <CardTitle className="text-base">Why submissions failed</CardTitle>
            <CardDescription>Fields that failed validation most. Click one for details.</CardDescription>
            {a.rejections.more && (
              <CardAction>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setViewAll("rejections")}>
                  View all <ChevronRight className="size-3" />
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {a.rejections.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing failed validation in this period.</p>
            ) : (
              <ul className="-mx-2 space-y-0.5">
                {a.rejections.rows.map((r) => (
                  <li key={`${r.field}-${r.code}`}>
                    <button type="button" onClick={() => setField(r.field)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-mono text-xs">{r.field}</span>
                        <Badge variant="outline">{rejectionLabel(r.code)}</Badge>
                      </span>
                      <span className="text-muted-foreground tabular-nums">{n(r.count)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {a.blockReasons.length > 0 && (
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Refused before validation</p>
                <ul className="space-y-1 text-sm">
                  {a.blockReasons.map((b) => (
                    <li key={b.reason} className="flex justify-between">
                      <span>{blockReasonLabel(b.reason)}</span>
                      <span className="text-muted-foreground tabular-nums">{n(b.count)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Breakdown title="Countries" kind="countries" data={a.countries} tracking={tracking} onViewAll={() => setViewAll("countries")} />
        <Breakdown title="Websites" kind="sites" data={a.sites} tracking={tracking} onViewAll={() => setViewAll("sites")} />
        <Breakdown title="Devices" kind="devices" data={a.devices} tracking={tracking} onViewAll={() => setViewAll("devices")} />
      </div>

      <Card className="gap-4">
        <CardHeader>
          <CardTitle className="text-base">Fields</CardTitle>
          <CardDescription>How often each field is filled in. Click one for its most common values.</CardDescription>
        </CardHeader>
        <CardContent>
          {a.fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">Describe fields or receive a submission to see them here.</p>
          ) : (
            <ul className="-mx-2 divide-y">
              {a.fields.map((f) => {
                const fill = f.total > 0 ? Math.round((f.filled / f.total) * 100) : 0
                return (
                  <li key={f.name}>
                    <button
                      type="button"
                      onClick={() => setField(f.name)}
                      className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 rounded-md px-2 py-2.5 text-left hover:bg-accent sm:grid-cols-[minmax(0,1fr)_7rem_10rem]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium" title={f.name}>
                          {fieldTitle(f.name)}
                        </span>
                        {f.required && <Badge variant="secondary">required</Badge>}
                        {!f.declared && <Badge variant="outline">not described</Badge>}
                      </span>
                      <span className="text-right text-sm text-muted-foreground tabular-nums sm:text-left">{fill}% filled</span>
                      <span className="col-span-2 h-1.5 rounded-full bg-muted sm:col-span-1">
                        <span className="block h-1.5 rounded-full bg-[var(--chart-1)]" style={{ width: `${fill}%` }} />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <BreakdownSheet formId={formId} kind={viewAll} period={a.period} showViews={tracking} onClose={() => setViewAll(null)} onSelectField={setField} />
      <FieldInsightsSheet formId={formId} field={field} period={a.period} onClose={() => setField(null)} />
    </Page>
  )
}

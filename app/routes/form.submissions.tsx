import { useEffect, useMemo, useState } from "react"
import { Form, Link, useFetcher, useLoaderData, useNavigation, useSearchParams, useSubmit } from "react-router"
import { format, formatDistanceToNow } from "date-fns"
import { ChevronLeft, ChevronRight, Download, Inbox, Loader2, Search, Trash2, X } from "lucide-react"
import type { Route } from "./+types/form.submissions"
import { Page } from "~/components/page-header"
import { SubmissionSheet } from "~/components/submission-sheet"
import { FieldInsightsSheet } from "~/components/field-insights-sheet"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { columnOrder } from "~/lib/csv"
import { fieldTitle, plural } from "~/lib/labels"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { deleteSubmissions, listSubmissions, MAX_BULK_DELETE, statsStatement, type SubmissionStats } from "~/server/submissions.server"

export const meta: Route.MetaFunction = () => [{ title: "Submissions | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const url = new URL(request.url)
  const q = url.searchParams.get("q") ?? ""
  const page = Math.max(0, Number(url.searchParams.get("page") ?? 1) - 1 || 0)
  const [list, stats] = await Promise.all([listSubmissions(env, form.id, { q, page }), statsStatement(env, form.id).first<SubmissionStats>()])
  return { formId: form.id, declared: form.fields.map((f) => f.name), q, list, stats: stats! }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const input = await formInput(request)
  if (input.intent !== "delete") return failed("Unknown action")
  const ids = (input.ids ?? "").split(",").filter(Boolean)
  if (ids.length === 0) return failed("Select at least one submission.")
  if (ids.length > MAX_BULK_DELETE) return failed(`Delete at most ${MAX_BULK_DELETE} at a time.`)
  const n = await deleteSubmissions(env, form.id, ids)
  return ok(`${plural(n, "submission")} deleted`)
}

function display(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (Array.isArray(value)) return value.map(display).join(", ")
  if (typeof value === "object") return JSON.stringify(value)
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return String(value)
}

function Stat({ label, value, now, before }: { label: string; value: number; now?: number; before?: number }) {
  const change = now !== undefined && before ? Math.round(((now - before) / before) * 100) : null
  return (
    <div className="min-w-0 flex-1 px-4 py-3 first:pl-0 sm:px-6">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums">{value.toLocaleString("en-US")}</span>
        {change !== null && change !== 0 && (
          <span className={change > 0 ? "text-xs text-green-600 dark:text-green-500" : "text-xs text-muted-foreground"} title="Compared with the period before">
            {change > 0 ? "+" : ""}
            {change}%
          </span>
        )}
      </p>
    </div>
  )
}

export default function SubmissionsPage() {
  const { formId, declared, q, list, stats } = useLoaderData<typeof loader>()
  const [params, setParams] = useSearchParams()
  const navigation = useNavigation()
  const submit = useSubmit()
  const remove = useFetcher<{ ok: boolean; message?: string; error?: string }>()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [field, setField] = useState<string | null>(null)
  const [query, setQuery] = useState(q)
  const { busy: deleting } = useActionFeedback(remove, {
    onSuccess: () => {
      setSelected(new Set())
      setConfirming(false)
    },
  })

  const open = params.get("s")
  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set("s", id)
    else next.delete("s")
    setParams(next, { preventScrollReset: true, replace: true })
  }

  // Clear the selection when the page of rows changes.
  const rowKey = list.rows.map((r) => r.id).join()
  useEffect(() => setSelected(new Set()), [rowKey])
  useEffect(() => setQuery(q), [q])

  // Search as you type, without flooding the server.
  useEffect(() => {
    if (query === q) return
    const t = setTimeout(() => {
      const next = new URLSearchParams()
      if (query.trim()) next.set("q", query.trim())
      submit(next, { method: "get", replace: true, preventScrollReset: true })
    }, 300)
    return () => clearTimeout(t)
  }, [query, q, submit])

  const columns = useMemo(() => columnOrder(declared, list.rows.map((r) => r.data)), [declared, list.rows])
  const shown = columns.slice(0, 8)
  const allSelected = list.rows.length > 0 && list.rows.every((r) => selected.has(r.id))
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const pages = Math.max(1, Math.ceil(list.total / list.pageSize))
  const pageLink = (p: number) => {
    const next = new URLSearchParams()
    if (q) next.set("q", q)
    if (p > 0) next.set("page", String(p + 1))
    return `?${next}`
  }
  const searching = navigation.state === "loading" && navigation.location?.pathname.endsWith("/submissions")
  const first = list.page * list.pageSize

  if (stats.total === 0) {
    return (
      <Page wide>
        <Empty className="border border-dashed py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Inbox />
            </EmptyMedia>
            <EmptyTitle>No submissions yet</EmptyTitle>
            <EmptyDescription>Add the form to your site or send a test submission. New entries appear here as soon as they arrive.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to={`/forms/${formId}/connect`}>Connect your form</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </Page>
    )
  }

  return (
    <Page wide>
      <div className="flex divide-x rounded-lg border bg-card px-4 sm:px-6">
        <Stat label="All time" value={stats.total} />
        <Stat label="Last 7 days" value={stats.last7} now={stats.last7} before={stats.prev7} />
        <Stat label="Last 30 days" value={stats.last30} now={stats.last30} before={stats.prev30} />
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Form role="search" className="relative w-full sm:w-72" onSubmit={(e) => e.preventDefault()}>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search submissions" aria-label="Search submissions" className="pr-8 pl-8" />
            {searching ? (
              <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            ) : (
              query && (
                <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label="Clear search">
                  <X className="size-4" />
                </button>
              )
            )}
          </Form>
          <div className="ml-auto flex items-center gap-2">
            {selected.size > 0 && (
              <Button variant="outline" size="sm" className="text-destructive" onClick={() => setConfirming(true)}>
                <Trash2 /> Delete {selected.size}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <a href={`/forms/${formId}/export?format=csv`} download>
                    CSV (spreadsheets)
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={`/forms/${formId}/export?format=json`} download>
                    JSON
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary align-middle"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(list.rows.map((r) => r.id)))}
                    aria-label="Select all on this page"
                  />
                </TableHead>
                <TableHead className="w-36">Received</TableHead>
                {shown.map((name) => (
                  <TableHead key={name}>
                    <button type="button" className="font-medium hover:text-foreground hover:underline" title={`${name}: open field insights`} onClick={() => setField(name)}>
                      {fieldTitle(name)}
                    </button>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody className={searching ? "opacity-60" : undefined}>
              {list.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={shown.length + 2} className="h-28 text-center text-muted-foreground">
                    No submissions match “{q}”.
                  </TableCell>
                </TableRow>
              ) : (
                list.rows.map((s) => (
                  <TableRow key={s.id} data-state={selected.has(s.id) ? "selected" : undefined} className="cursor-pointer" onClick={() => setOpen(s.id)}>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="size-4 accent-primary align-middle" checked={selected.has(s.id)} onChange={() => toggle(s.id)} aria-label="Select submission" />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span>{formatDistanceToNow(s.created_at, { addSuffix: true })}</span>
                        </TooltipTrigger>
                        <TooltipContent>{format(s.created_at, "PPpp")}</TooltipContent>
                      </Tooltip>
                    </TableCell>
                    {shown.map((name) => (
                      <TableCell key={name} className="max-w-64 truncate">
                        {display(s.data[name])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>
            {list.total === 0 ? "0 results" : `${(first + 1).toLocaleString("en-US")}–${(first + list.rows.length).toLocaleString("en-US")} of ${plural(list.total, q ? "match" : "submission", q ? "matches" : "submissions")}`}
            {columns.length > shown.length && ` · ${columns.length - shown.length} more fields in the detail view`}
          </span>
          {pages > 1 && (
            <div className="flex items-center gap-1">
              <Button asChild variant="outline" size="icon-sm" aria-disabled={list.page === 0} className={list.page === 0 ? "pointer-events-none opacity-50" : undefined}>
                <Link to={pageLink(list.page - 1)} preventScrollReset aria-label="Previous page">
                  <ChevronLeft />
                </Link>
              </Button>
              <span className="px-2 tabular-nums">
                Page {list.page + 1} of {pages}
              </span>
              <Button asChild variant="outline" size="icon-sm" aria-disabled={list.page + 1 >= pages} className={list.page + 1 >= pages ? "pointer-events-none opacity-50" : undefined}>
                <Link to={pageLink(list.page + 1)} preventScrollReset aria-label="Next page">
                  <ChevronRight />
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>

      <SubmissionSheet formId={formId} id={open} onNavigate={setOpen} onInspectField={setField} />
      <FieldInsightsSheet formId={formId} field={field} onClose={() => setField(null)} />

      <Dialog open={confirming} onOpenChange={(next) => !deleting && setConfirming(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {plural(selected.size, "submission")}?</DialogTitle>
            <DialogDescription>They are removed for good, including from exports and the pull API. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={() => remove.submit({ intent: "delete", ids: [...selected].join(",") }, { method: "post" })}>
              {deleting && <Loader2 className="animate-spin" />} Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}

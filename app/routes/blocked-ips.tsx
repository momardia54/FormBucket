import { useState } from "react"
import { Form, Link, useFetcher, useLoaderData } from "react-router"
import { formatDistanceToNow } from "date-fns"
import { Loader2, Plus, Search, ShieldBan } from "lucide-react"
import type { Route } from "./+types/blocked-ips"
import { Page, PageTitle, TopBar } from "~/components/page-header"
import { Field } from "~/components/field"
import { InlineCode } from "~/components/code-block"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { cidrContains, parseIp, validateBlockInput } from "~/lib/ip"
import { BLOCK_SOURCE_LABELS, plural } from "~/lib/labels"
import { requireAuth } from "~/server/auth.server"
import { addBlock, listBlocks, removeBlock, type BlockRow } from "~/server/blocks.server"
import { failed, formInput, ok } from "~/server/dashboard.server"
import { listForms } from "~/server/forms.server"
import { clientIp } from "~/server/util.server"

export const meta: Route.MetaFunction = () => [{ title: "Blocked IPs | FormBucket" }]

const DURATIONS: Record<string, { label: string; ms: number | null }> = {
  "1h": { label: "1 hour", ms: 3_600_000 },
  "24h": { label: "24 hours", ms: 86_400_000 },
  "7d": { label: "7 days", ms: 7 * 86_400_000 },
  "30d": { label: "30 days", ms: 30 * 86_400_000 },
  forever: { label: "Permanently", ms: null },
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const url = new URL(request.url)
  const q = url.searchParams.get("q") ?? ""
  const page = Math.max(0, Number(url.searchParams.get("page") ?? 1) - 1 || 0)
  const [, list, forms] = await Promise.all([requireAuth(request, env), listBlocks(env, q, page), listForms(env)])
  return { ...list, q, yourAddress: clientIp(request), formNames: Object.fromEntries(forms.map((f) => [f.id, f.name])) }
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  await requireAuth(request, env)
  const input = await formInput(request)

  if (input.intent === "remove") {
    return (await removeBlock(env, input.id ?? "")) ? ok("Unblocked. It takes effect everywhere within about 10 seconds.") : failed("That block no longer exists.", 404)
  }
  if (input.intent === "add") {
    const check = validateBlockInput(input.address ?? "")
    if (!check.ok) return failed("Check the address.", 400, { address: check.error })
    const duration = DURATIONS[input.duration ?? ""]
    if (!duration) return failed("Choose how long to block for.")
    // Blocks never affect this dashboard, but blocking yourself would stop you from testing your own forms.
    const me = parseIp(clientIp(request))
    if (me && cidrContains(check.parsed, me)) {
      return failed("Check the address.", 400, { address: `That range includes your own address (${clientIp(request)}), so you could no longer submit your own forms.` })
    }
    await addBlock(env, {
      cidr: check.cidr,
      reason: "manual",
      note: (input.note ?? "").trim().slice(0, 120) || null,
      expiresAt: duration.ms === null ? null : Date.now() + duration.ms,
      mode: "replace",
    })
    return ok(`Blocked ${check.cidr}. It takes effect everywhere within about 10 seconds.`, { added: check.cidr })
  }
  return failed("Unknown action")
}

const reasonVariant = { manual: "secondary", honeypot: "warning", turnstile: "destructive" } as const

export default function BlockedIpsPage() {
  const { rows, total, page, pageSize, q, yourAddress, formNames } = useLoaderData<typeof loader>()
  const add = useFetcher<typeof action>()
  const remove = useFetcher<typeof action>()
  const [address, setAddress] = useState("")
  const [note, setNote] = useState("")
  const [target, setTarget] = useState<BlockRow | null>(null)
  const { busy: adding, errors } = useActionFeedback(add, {
    onSuccess: () => {
      setAddress("")
      setNote("")
    },
  })
  const { busy: removing } = useActionFeedback(remove, { onSuccess: () => setTarget(null) })

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const link = (p: number) => `?${new URLSearchParams({ ...(q ? { q } : {}), ...(p > 0 ? { page: String(p + 1) } : {}) })}`

  return (
    <>
      <TopBar crumbs={[{ label: "Blocked IPs" }]} />
      <Page wide>
        <PageTitle
          title="Blocked IPs"
          description="Blocked addresses are refused by every form and by view tracking, before anything is read or written. The dashboard and the pull API are never affected. This is the only place FormBucket stores IP addresses."
        />

        <Card>
          <CardHeader>
            <CardTitle>Block an address</CardTitle>
            <CardDescription>
              One address, or a range such as <InlineCode>203.0.113.0/24</InlineCode> or <InlineCode>2001:db8::/48</InlineCode>. Ranges wider than /16 (IPv4) or /32 (IPv6) are refused. Your address is <span className="font-mono text-foreground">{yourAddress}</span>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <add.Form method="post" className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)_minmax(0,1.2fr)_auto] md:items-start">
              <input type="hidden" name="intent" value="add" />
              <Field id="address" label="Address or range" error={errors.address}>
                <Input id="address" name="address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="203.0.113.7" className="font-mono" required autoComplete="off" />
              </Field>
              <Field id="duration" label="For">
                <NativeSelect id="duration" name="duration" defaultValue="24h">
                  {Object.entries(DURATIONS).map(([value, d]) => (
                    <option key={value} value={value}>
                      {d.label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="note" label="Note">
                <Input id="note" name="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Optional, for example: scraper" />
              </Field>
              <Button type="submit" disabled={adding} className="md:mt-[1.375rem]">
                {adding ? <Loader2 className="animate-spin" /> : <Plus />} Block
              </Button>
            </add.Form>
          </CardContent>
        </Card>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">{plural(total, q ? "match" : "active block", q ? "matches" : "active blocks")}</h2>
            <Form method="get" role="search" className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={q} placeholder="Search address, reason or note" className="pl-8" aria-label="Search blocked addresses" />
            </Form>
          </div>
          {rows.length === 0 ? (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ShieldBan />
                </EmptyMedia>
                <EmptyTitle>{q ? "No blocks match" : "Nothing is blocked"}</EmptyTitle>
                <EmptyDescription>{q ? "Try another search." : "Addresses appear here when you block them, or when a form's automatic blocking (under Protection) triggers."}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Address</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead title="Blocks apply to every form. This is the form whose rule added it.">Triggered on</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Blocked</TableHead>
                    <TableHead>Until</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-sm">{r.cidr}</TableCell>
                      <TableCell>
                        <Badge variant={reasonVariant[r.reason]}>{BLOCK_SOURCE_LABELS[r.reason]}</Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{r.form_id ? (formNames[r.form_id] ?? r.form_id) : "—"}</TableCell>
                      <TableCell className="max-w-52 truncate text-sm text-muted-foreground">{r.note ?? ""}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{formatDistanceToNow(r.created_at, { addSuffix: true })}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{r.expires_at ? `in ${formatDistanceToNow(r.expires_at)}` : "Permanent"}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setTarget(r)}>
                          Unblock
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <span>
                Page {page + 1} of {pages}
              </span>
              <Button asChild variant="outline" size="sm" className={page === 0 ? "pointer-events-none opacity-50" : undefined}>
                <Link to={link(page - 1)}>Previous</Link>
              </Button>
              <Button asChild variant="outline" size="sm" className={page + 1 >= pages ? "pointer-events-none opacity-50" : undefined}>
                <Link to={link(page + 1)}>Next</Link>
              </Button>
            </div>
          )}
        </div>
      </Page>

      <Dialog open={target !== null} onOpenChange={(next) => !removing && !next && setTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Unblock {target?.cidr}?</DialogTitle>
            <DialogDescription>It can submit to your forms again within about 10 seconds. If it keeps misbehaving, automatic blocking will catch it again.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={removing}>
              Cancel
            </Button>
            <Button disabled={removing} onClick={() => target && remove.submit({ intent: "remove", id: target.id }, { method: "post" })}>
              {removing && <Loader2 className="animate-spin" />} Unblock
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

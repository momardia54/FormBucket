import { useEffect, useState } from "react"
import { useFetcher } from "react-router"
import { format, formatDistanceToNow } from "date-fns"
import { BarChart3, ChevronDown, ChevronUp, Loader2, RotateCw, Trash2 } from "lucide-react"
import { Button } from "~/components/ui/button"
import { Badge } from "~/components/ui/badge"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "~/components/ui/sheet"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { CopyButton } from "~/components/code-block"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { countryLabel, DELIVERY_STATUS_LABELS, deviceLabel, fieldTitle } from "~/lib/labels"
import type { loader } from "~/routes/form.submission"

const statusVariant = { success: "success", pending: "warning", failed: "destructive" } as const

function display(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "object") return JSON.stringify(value, null, 2)
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return String(value)
}

type Data = Awaited<ReturnType<typeof loader>>

/** Detail of one submission. `id` comes from the page URL (?s=), so the sheet can be linked and stepped through. */
export function SubmissionSheet({
  formId,
  id,
  onNavigate,
  onInspectField,
}: {
  formId: string
  id: string | null
  onNavigate: (id: string | null) => void
  onInspectField: (name: string) => void
}) {
  const details = useFetcher<Data>()
  const remove = useFetcher<{ ok: boolean; message?: string; error?: string }>()
  const resend = useFetcher<{ ok: boolean; message?: string; error?: string }>()
  const [confirming, setConfirming] = useState(false)
  const base = id ? `/forms/${formId}/submissions/${encodeURIComponent(id)}` : null

  useEffect(() => {
    if (base) details.load(base)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])

  useActionFeedback(resend, { onSuccess: () => base && details.load(base) })
  const { busy: deleting } = useActionFeedback(remove, {
    onSuccess: () => {
      setConfirming(false)
      onNavigate(details.data?.older ?? details.data?.newer ?? null)
    },
  })

  const data = details.data?.submission?.id === id ? details.data : null
  const s = data?.submission ?? null
  const deliveries = data?.deliveries ?? []
  const emails = data?.emails ?? []
  const missing = details.state === "idle" && details.data && !details.data.submission

  return (
    <>
      <Sheet open={id !== null} onOpenChange={(open) => !open && onNavigate(null)}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
          <SheetHeader className="border-b pr-12">
            <div className="flex items-center justify-between gap-2">
              <SheetTitle>Submission</SheetTitle>
              <div className="flex gap-1">
                <Button variant="ghost" size="icon-sm" disabled={!data?.newer} onClick={() => data?.newer && onNavigate(data.newer)} aria-label="Newer submission" title="Newer">
                  <ChevronUp />
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={!data?.older} onClick={() => data?.older && onNavigate(data.older)} aria-label="Older submission" title="Older">
                  <ChevronDown />
                </Button>
              </div>
            </div>
            <SheetDescription>{s ? `${format(s.created_at, "PPpp")} · ${formatDistanceToNow(s.created_at, { addSuffix: true })}` : missing ? "Not found" : "Loading..."}</SheetDescription>
          </SheetHeader>

          {missing ? (
            <p className="p-6 text-sm text-muted-foreground">This submission no longer exists.</p>
          ) : !s ? (
            <div className="flex justify-center p-10 text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : (
            <div className="space-y-6 p-4">
              <section className="divide-y rounded-lg border">
                {Object.keys(s.data).length === 0 && <p className="p-4 text-sm text-muted-foreground">This submission has no fields.</p>}
                {Object.entries(s.data).map(([key, value]) => (
                  <div key={key} className="group grid gap-1 px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground" title={key}>
                        {fieldTitle(key)}
                      </span>
                      <span className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" onClick={() => onInspectField(key)} aria-label={`Insights for ${key}`} title="Field insights">
                          <BarChart3 className="size-3.5" />
                        </Button>
                        <CopyButton text={display(value)} label={`Copy ${key}`} />
                      </span>
                    </div>
                    <p className="text-sm break-words whitespace-pre-wrap">{display(value) || <span className="text-muted-foreground">Empty</span>}</p>
                  </div>
                ))}
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-medium">Details</h3>
                <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-sm">
                  <dt className="text-muted-foreground">Country</dt>
                  <dd>{countryLabel(s.meta.country)}</dd>
                  <dt className="text-muted-foreground">Device</dt>
                  <dd>{deviceLabel(s.meta.device)}</dd>
                  <dt className="text-muted-foreground">Sent from</dt>
                  <dd className="break-all">{s.meta.referrer ?? "Unknown (no Origin header)"}</dd>
                  <dt className="text-muted-foreground">ID</dt>
                  <dd className="flex items-center gap-1 font-mono text-xs break-all">
                    {s.id} <CopyButton text={s.id} label="Copy ID" />
                  </dd>
                  <dt className="text-muted-foreground" title="Position used by the pull API">
                    Cursor
                  </dt>
                  <dd className="font-mono text-xs">{s.seq}</dd>
                </dl>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-medium">Webhook</h3>
                {deliveries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No webhook was sent for this submission.</p>
                ) : (
                  <ul className="space-y-2">
                    {deliveries.map((d) => (
                      <li key={d.id} className="rounded-lg border p-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <Badge variant={statusVariant[d.status]}>{DELIVERY_STATUS_LABELS[d.status]}</Badge>
                            <span className="text-xs text-muted-foreground">
                              {d.attempts} attempt{d.attempts === 1 ? "" : "s"}
                              {d.response_status ? ` · HTTP ${d.response_status}` : ""}
                            </span>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={resend.state !== "idle"}
                            onClick={() => base && resend.submit({ intent: "resend", delivery: d.id }, { method: "post", action: base })}
                          >
                            <RotateCw className="size-3" /> Send again
                          </Button>
                        </div>
                        <p className="mt-2 truncate font-mono text-xs text-muted-foreground" title={d.url}>
                          {d.url}
                        </p>
                        {d.error && <p className="mt-1 text-xs text-destructive">{d.error}</p>}
                        {d.status === "pending" && d.next_attempt_at && (
                          <p className="mt-1 text-xs text-muted-foreground">Next try {(d.next_attempt_at <= Date.now() ? "due now" : formatDistanceToNow(d.next_attempt_at, { addSuffix: true }))}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-medium">Email</h3>
                {emails.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No email was sent for this submission.</p>
                ) : (
                  <ul className="space-y-2">
                    {emails.map((d) => (
                      <li key={d.id} className="rounded-lg border p-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <Badge variant={statusVariant[d.status]}>{DELIVERY_STATUS_LABELS[d.status]}</Badge>
                            <span className="text-xs text-muted-foreground">
                              {d.attempts} attempt{d.attempts === 1 ? "" : "s"}
                              {d.smtp_code ? ` · SMTP ${d.smtp_code}` : ""}
                            </span>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={resend.state !== "idle"}
                            onClick={() => base && resend.submit({ intent: "resend_email", delivery: d.id }, { method: "post", action: base })}
                          >
                            <RotateCw className="size-3" /> Send again
                          </Button>
                        </div>
                        <p className="mt-2 truncate text-xs text-muted-foreground" title={d.recipients.join(", ")}>
                          {d.recipients.join(", ")}
                        </p>
                        {d.error && <p className="mt-1 text-xs text-destructive">{d.error}</p>}
                        {d.status === "pending" && d.next_attempt_at && (
                          <p className="mt-1 text-xs text-muted-foreground">Next try {(d.next_attempt_at <= Date.now() ? "due now" : formatDistanceToNow(d.next_attempt_at, { addSuffix: true }))}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {s && (
            <SheetFooter className="mt-auto border-t">
              <Button variant="outline" className="text-destructive" onClick={() => setConfirming(true)}>
                <Trash2 /> Delete submission
              </Button>
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={confirming} onOpenChange={(next) => !deleting && setConfirming(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this submission?</DialogTitle>
            <DialogDescription>It is removed for good, including from exports and the pull API. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={() => base && remove.submit({ intent: "delete" }, { method: "post", action: base })}>
              {deleting && <Loader2 className="animate-spin" />} Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

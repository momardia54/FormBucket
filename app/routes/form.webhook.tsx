import { useState } from "react"
import { Link, useFetcher, useLoaderData, useSearchParams } from "react-router"
import { formatDistanceToNow } from "date-fns"
import { Eye, EyeOff, Loader2, RefreshCw, RotateCw, Send } from "lucide-react"
import type { Route } from "./+types/form.webhook"
import { Page } from "~/components/page-header"
import { Field, SwitchRow } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { CodeBlock, CopyButton, InlineCode } from "~/components/code-block"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { Switch } from "~/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import { Textarea } from "~/components/ui/textarea"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { useDraft } from "~/hooks/use-draft"
import { DELIVERY_STATUS_LABELS } from "~/lib/labels"
import { headersToLines, parseHeaderLines, validateWebhookUrl } from "~/lib/webhook-config"
import { cn } from "~/lib/utils"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { setWebhookSecret, updateWebhook } from "~/server/forms.server"
import { listDeliveries, MAX_ATTEMPTS, newWebhookSecret, resendDelivery, sendTestWebhook, type DeliveryStatus } from "~/server/webhook.server"

export const meta: Route.MetaFunction = () => [{ title: "Webhook | FormBucket" }]

const STATUSES: DeliveryStatus[] = ["success", "pending", "failed"]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const status = new URL(request.url).searchParams.get("status") as DeliveryStatus | null
  const filter = status && STATUSES.includes(status) ? status : null
  const deliveries = await listDeliveries(env, form.id, filter)
  return {
    formId: form.id,
    formName: form.name,
    secret: form.webhook_secret ?? "",
    saved: { enabled: form.webhook_enabled, url: form.webhook_url ?? "", headers: headersToLines(form.webhook_headers) },
    deliveries,
    filter,
    maxAttempts: MAX_ATTEMPTS,
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const input = await formInput(request)
  const here = new URL(request.url)

  switch (input.intent) {
    case "save": {
      const enabled = input.enabled === "true"
      const url = (input.url ?? "").trim()
      if (enabled && !url) return failed("Some settings need fixing.", 400, { url: "Add the URL to send submissions to." })
      if (url) {
        // Local development may target a receiver on localhost; a deployed Worker may not.
        const problem = validateWebhookUrl(url, here.hostname === "localhost", here.host)
        if (problem) return failed("Some settings need fixing.", 400, { url: problem })
      }
      const headers = parseHeaderLines(input.headers ?? "")
      if (!headers.ok) return failed("Some settings need fixing.", 400, { headers: headers.error })
      await updateWebhook(env, form.id, { enabled, url: url || null, headers: headers.headers, secret: form.webhook_secret || newWebhookSecret() })
      return ok(enabled ? "Webhook saved. New submissions are sent to it." : "Webhook saved")
    }
    case "regenerate":
      await setWebhookSecret(env, form.id, newWebhookSecret())
      return ok("New signing secret created. Update your receiver.")
    case "test": {
      const result = await sendTestWebhook(env, form)
      return result.ok ? ok(`Test delivered: HTTP ${result.status} in ${result.ms} ms`) : failed(`Test failed: ${result.error ?? "no answer"}`)
    }
    case "resend":
      return (await resendDelivery(env, form.id, input.delivery ?? "")) ? ok("Sent again") : failed("That delivery no longer exists.", 404)
  }
  return failed("Unknown action")
}

const statusVariant = { success: "success", pending: "warning", failed: "destructive" } as const

const VERIFY_NODE = `import crypto from "node:crypto"

// rawBody: the request body exactly as received, before JSON.parse
export function verify(rawBody, headers, secret) {
  const timestamp = headers["x-formbucket-timestamp"]
  const signature = headers["x-formbucket-signature"] ?? ""
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(\`\${timestamp}.\${rawBody}\`).digest("hex")
  const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300 // refuse replays older than 5 minutes
  return fresh && signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
}`

const VERIFY_PYTHON = `import hashlib, hmac, time

def verify(raw_body: bytes, headers, secret: str) -> bool:
    timestamp = headers["X-FormBucket-Timestamp"]
    signature = headers.get("X-FormBucket-Signature", "")
    mac = hmac.new(secret.encode(), timestamp.encode() + b"." + raw_body, hashlib.sha256)
    fresh = abs(time.time() - int(timestamp)) < 300
    return fresh and hmac.compare_digest(signature, "sha256=" + mac.hexdigest())`

export default function WebhookPage() {
  const { formId, formName, secret, saved, deliveries, filter, maxAttempts } = useLoaderData<typeof loader>()
  const [params] = useSearchParams()
  const save = useFetcher<typeof action>()
  const test = useFetcher<typeof action>()
  const regen = useFetcher<typeof action>()
  const resend = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft(saved)
  const { busy, errors } = useActionFeedback(save)
  const { busy: testing } = useActionFeedback(test)
  const [regenOpen, setRegenOpen] = useState(false)
  const { busy: regenerating } = useActionFeedback(regen, { onSuccess: () => setRegenOpen(false) })
  useActionFeedback(resend)
  const [reveal, setReveal] = useState(false)

  const total = deliveries.counts.success + deliveries.counts.pending + deliveries.counts.failed
  const filterLink = (s: DeliveryStatus | null) => {
    const next = new URLSearchParams(params)
    if (s) next.set("status", s)
    else next.delete("status")
    return `?${next}`
  }

  const payload = JSON.stringify(
    {
      event: "submission.created",
      form: { id: formId, name: formName },
      submission: {
        id: "sub_0mf3k2x9a8h1b2c3d4e5",
        seq: 42,
        form_id: formId,
        created_at: "2026-01-31T10:15:30.000Z",
        data: { name: "Jane", email: "jane@example.com" },
        meta: { country: "CA", device: "desktop", referrer: "example.com" },
      },
    },
    null,
    2
  )

  return (
    <Page>
      <save.Form method="post" id="webhook" className="grid gap-6">
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="enabled" value={String(draft.enabled)} />
        <Card>
          <CardHeader>
            <CardTitle>Send submissions to a URL</CardTitle>
            <CardDescription>
              Each accepted submission is POSTed as JSON, for example to n8n, Zapier, Make or your own server. Failed deliveries are retried {maxAttempts - 1} more times over about 9 hours.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            <SwitchRow title="Send webhooks" description="Switch off to pause deliveries without losing the settings.">
              <Switch checked={draft.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Send webhooks" />
            </SwitchRow>
            <Field id="url" label="URL" error={errors.url}>
              <Input id="url" name="url" type="url" value={draft.url} onChange={(e) => set("url", e.target.value)} placeholder="https://example.com/hooks/formbucket" />
            </Field>
            <Field id="headers" label="Extra headers" hint="Optional. One per line as Name: value, for example an Authorization header for your receiver." error={errors.headers}>
              <Textarea id="headers" name="headers" rows={3} className="font-mono text-xs" value={draft.headers} onChange={(e) => set("headers", e.target.value)} placeholder="Authorization: Bearer my-token" />
            </Field>
            <div>
              <Button type="button" variant="outline" disabled={testing || !saved.url || dirty} onClick={() => test.submit({ intent: "test" }, { method: "post" })} title={dirty ? "Save your changes first" : undefined}>
                {testing ? <Loader2 className="animate-spin" /> : <Send />} Send a test event
              </Button>
            </div>
          </CardContent>
        </Card>
      </save.Form>

      <Card>
        <CardHeader>
          <CardTitle>Signing secret</CardTitle>
          <CardDescription>
            Every request carries <InlineCode>X-FormBucket-Signature</InlineCode>: <InlineCode>sha256=</InlineCode> plus the HMAC-SHA256 of <InlineCode>timestamp.body</InlineCode>. Check it to know the request came from here.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {secret ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1 rounded-md border bg-muted/50 py-1 pr-1 pl-3">
                <code className="min-w-0 flex-1 truncate font-mono text-xs">{reveal ? secret : "whsec_" + "•".repeat(24)}</code>
                <Button type="button" variant="ghost" size="icon-sm" className="size-7" onClick={() => setReveal((r) => !r)} aria-label={reveal ? "Hide secret" : "Show secret"}>
                  {reveal ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
                <CopyButton text={secret} label="Copy secret" />
              </div>
              <Button variant="outline" onClick={() => setRegenOpen(true)}>
                <RefreshCw /> Replace
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">A secret is created the first time you save the webhook.</p>
          )}
          <Tabs defaultValue="node">
            <TabsList>
              <TabsTrigger value="node">Node.js</TabsTrigger>
              <TabsTrigger value="python">Python</TabsTrigger>
            </TabsList>
            <TabsContent value="node" className="mt-2">
              <CodeBlock code={VERIFY_NODE} language="javascript" />
            </TabsContent>
            <TabsContent value="python" className="mt-2">
              <CodeBlock code={VERIFY_PYTHON} language="python" />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Deliveries</CardTitle>
          <CardDescription>The latest 50. Kept for 60 days.</CardDescription>
          {total > 0 && (
            <CardAction className="flex rounded-md border p-0.5">
              {[null, ...STATUSES].map((s) => (
                <Link
                  key={s ?? "all"}
                  to={filterLink(s)}
                  preventScrollReset
                  className={cn("rounded px-2.5 py-1 text-xs font-medium", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {s ? `${DELIVERY_STATUS_LABELS[s]} ${deliveries.counts[s]}` : `All ${total}`}
                </Link>
              ))}
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {deliveries.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{filter ? "No deliveries with this status." : "Nothing sent yet. Send a test event to check your receiver."}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Status</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Sent</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deliveries.rows.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <Badge variant={statusVariant[d.status]}>{DELIVERY_STATUS_LABELS[d.status]}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{d.event === "test" ? "test" : "submission"}</TableCell>
                      <TableCell className="max-w-md text-xs whitespace-normal text-muted-foreground">
                        <span className="line-clamp-2">
                          {d.response_status ? `HTTP ${d.response_status}` : ""}
                          {d.error ? `${d.response_status ? " · " : ""}${d.error}` : ""}
                          {d.attempts > 1 ? ` · ${d.attempts} attempts` : ""}
                          {d.status === "pending" && d.next_attempt_at ? ` · next try ${(d.next_attempt_at <= Date.now() ? "due now" : formatDistanceToNow(d.next_attempt_at, { addSuffix: true }))}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{formatDistanceToNow(d.created_at, { addSuffix: true })}</TableCell>
                      <TableCell className="text-right">
                        {d.event !== "test" && (
                          <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={resend.state !== "idle"} onClick={() => resend.submit({ intent: "resend", delivery: d.id }, { method: "post" })}>
                            <RotateCw className="size-3" /> Send again
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payload</CardTitle>
          <CardDescription>
            Headers: <InlineCode>X-FormBucket-Event</InlineCode>, <InlineCode>X-FormBucket-Delivery</InlineCode> (unique per delivery, use it to ignore duplicates), <InlineCode>X-FormBucket-Timestamp</InlineCode> and the signature. Answer with any 2xx within 10 seconds. Redirects are not followed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CodeBlock code={payload} language="json" />
        </CardContent>
      </Card>

      <Dialog open={regenOpen} onOpenChange={(next) => !regenerating && setRegenOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Replace the signing secret?</DialogTitle>
            <DialogDescription>The old secret stops working at once. Your receiver will reject deliveries until you give it the new one.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRegenOpen(false)} disabled={regenerating}>
              Cancel
            </Button>
            <Button onClick={() => regen.submit({ intent: "regenerate" }, { method: "post" })} disabled={regenerating}>
              {regenerating && <Loader2 className="animate-spin" />} Replace secret
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SaveBar form="webhook" dirty={dirty} busy={busy} onDiscard={reset} />
    </Page>
  )
}

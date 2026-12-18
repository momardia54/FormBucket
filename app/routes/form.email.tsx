import { Link, useFetcher, useLoaderData, useSearchParams } from "react-router"
import { formatDistanceToNow } from "date-fns"
import { Loader2, RotateCw, Send, TriangleAlert } from "lucide-react"
import type { Route } from "./+types/form.email"
import { Page, Section } from "~/components/page-header"
import { Field, SwitchRow } from "~/components/field"
import { choiceFrom, FieldSelector } from "~/components/field-selector"
import { effectiveSelection } from "~/lib/field-selection"
import { SaveBar } from "~/components/save-bar"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { Switch } from "~/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { Textarea } from "~/components/ui/textarea"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { useDraft } from "~/hooks/use-draft"
import { MAX_RECIPIENTS, validateFormEmail } from "~/lib/email-config"
import { DELIVERY_STATUS_LABELS } from "~/lib/labels"
import { cn } from "~/lib/utils"
import { fieldsFromInput, failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { emailConfigured, listEmailDeliveries, resendEmail, sendFormTestEmail, type EmailDeliveryStatus } from "~/server/email.server"
import { getSite, getSiteEmailSettings } from "~/server/sites.server"
import { updateEmail } from "~/server/forms.server"
import { MAX_ATTEMPTS } from "~/server/webhook.server"

export const meta: Route.MetaFunction = () => [{ title: "Email | FormBucket" }]

const STATUSES: EmailDeliveryStatus[] = ["success", "pending", "failed"]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const status = new URL(request.url).searchParams.get("status") as EmailDeliveryStatus | null
  const filter = status && STATUSES.includes(status) ? status : null
  const [settings, site, deliveries] = await Promise.all([getSiteEmailSettings(env, form.site_id), getSite(env, form.site_id), listEmailDeliveries(env, form.id, filter)])
  return {
    formId: form.id,
    site: { id: form.site_id, name: site?.name ?? form.site_id },
    fieldNames: form.fields.map((f) => f.name),
    enforced: form.schema_enforced,
    serverReady: settings ? emailConfigured(settings) : false,
    emailFields: form.fields.filter((f) => f.type === "email").map((f) => f.name),
    hasSchema: form.fields.length > 0,
    saved: { enabled: form.email_enabled, to: form.email_to.join("\n"), reply_to_field: form.email_reply_to_field, fields: choiceFrom(effectiveSelection(form, form.email_fields)) },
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
      const result = validateFormEmail({ enabled: input.enabled === "true", to: input.to ?? "", reply_to_field: input.reply_to_field ?? "" })
      if (!result.ok) return failed("Some settings need fixing.", 400, result.errors)
      if (result.value.enabled && !emailConfigured((await getSiteEmailSettings(env, form.site_id)) ?? { host: "", port: 0, from_address: "" })) return failed("Set up the mail server first.", 400, { enabled: "Set up this website's mail server first." })
      const fields = fieldsFromInput(input, form, form.email_fields)
      if (!fields.ok) return failed("Some settings need fixing.", 400, fields.errors)
      await updateEmail(env, form.id, { ...result.value, fields: fields.value })
      return ok(result.value.enabled ? "Email saved. New submissions are sent to the recipients." : "Email saved")
    }
    case "test": {
      const result = await sendFormTestEmail(env, form, here.origin)
      return result.ok ? ok("Test email sent") : failed(`Test failed: ${result.code ? `${result.code} ` : ""}${result.error ?? "no answer"}`)
    }
    case "resend":
      return (await resendEmail(env, form.id, input.delivery ?? "")) ? ok("Sent again") : failed("That email no longer exists.", 404)
  }
  return failed("Unknown action")
}

const statusVariant = { success: "success", pending: "warning", failed: "destructive" } as const

export default function FormEmailPage() {
  const { formId, site, fieldNames, enforced, serverReady, emailFields, hasSchema, saved, deliveries, filter, maxAttempts } = useLoaderData<typeof loader>()
  const [params] = useSearchParams()
  const save = useFetcher<typeof action>()
  const test = useFetcher<typeof action>()
  const resend = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft(saved)
  const { busy, errors } = useActionFeedback(save)
  const { busy: testing } = useActionFeedback(test)
  useActionFeedback(resend)

  const total = deliveries.counts.success + deliveries.counts.pending + deliveries.counts.failed
  const filterLink = (s: EmailDeliveryStatus | null) => {
    const next = new URLSearchParams(params)
    if (s) next.set("status", s)
    else next.delete("status")
    return `?${next}`
  }
  // A saved field name that is no longer an email field stays selectable, so saving does not silently drop it.
  const replyOptions = draft.reply_to_field && !emailFields.includes(draft.reply_to_field) ? [...emailFields, draft.reply_to_field] : emailFields

  return (
    <Page className="gap-0">
      {!serverReady && (
        <Alert className="mb-2">
          <TriangleAlert />
          <AlertTitle>The mail server is not set up</AlertTitle>
          <AlertDescription>
            <span>
              {site.name} sends from its own mail server. Add it in the <Link to={`/sites/${site.id}/settings`} className="underline underline-offset-4">settings of {site.name}</Link> before you switch this on.
            </span>
          </AlertDescription>
        </Alert>
      )}

      <save.Form method="post" id="email" className="grid">
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="enabled" value={String(draft.enabled)} />
        <Section title="Email each submission" description={<>Every accepted submission is sent as an HTML email with a table of its fields. Failed emails are retried {maxAttempts - 1} more times over about 9 hours.</>}>
          <SwitchRow title="Send emails" description="Switch off to pause emails without losing the settings.">
            <Switch checked={draft.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Send emails" />
          </SwitchRow>
          {errors.enabled && <p className="text-sm text-destructive">{errors.enabled}</p>}
          <Field id="to" label="Recipients" hint={`One address per line or separated by commas. Up to ${MAX_RECIPIENTS}.`} error={errors.to}>
            <Textarea id="to" name="to" rows={3} value={draft.to} onChange={(e) => set("to", e.target.value)} placeholder="you@example.com" />
          </Field>
          <Field id="reply_to_field" label="Reply-To" hint="Optional. Replying to the email then writes to the address the visitor entered." error={errors.reply_to_field}>
            {hasSchema ? (
              <NativeSelect id="reply_to_field" name="reply_to_field" value={draft.reply_to_field} onChange={(e) => set("reply_to_field", e.target.value)}>
                <option value="">None</option>
                {replyOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input id="reply_to_field" name="reply_to_field" value={draft.reply_to_field} onChange={(e) => set("reply_to_field", e.target.value)} placeholder="email" />
            )}
          </Field>
          <FieldSelector formId={formId} fieldNames={fieldNames} enforced={enforced} value={draft.fields} onChange={(v) => set("fields", v)} error={errors.fields} noun="email" showTime />
          <div>
            <Button type="button" variant="outline" disabled={testing || !serverReady || !saved.to || dirty} onClick={() => test.submit({ intent: "test" }, { method: "post" })} title={dirty ? "Save your changes first" : undefined}>
              {testing ? <Loader2 className="animate-spin" /> : <Send />} Send a test email
            </Button>
          </div>
        </Section>
      </save.Form>

      <Section
        title="Emails sent"
        description="The latest 50. Kept for 60 days."
        actions={
          <>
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
          </>
        }
      >
        {deliveries.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{filter ? "No emails with this status." : "Nothing sent yet. Send a test email to check your setup."}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Status</TableHead>
                  <TableHead>Recipients</TableHead>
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
                    <TableCell className="max-w-xs text-xs whitespace-normal">
                      <span className="line-clamp-2 break-all">{d.recipients.join(", ")}</span>
                      {d.event === "test" && <span className="ml-1 text-muted-foreground">(test)</span>}
                    </TableCell>
                    <TableCell className="max-w-md text-xs whitespace-normal text-muted-foreground">
                      <span className="line-clamp-2">
                        {d.smtp_code ? `SMTP ${d.smtp_code}` : ""}
                        {d.error ? `${d.smtp_code ? " · " : ""}${d.error}` : ""}
                        {d.attempts > 1 ? ` · ${d.attempts} attempts` : ""}
                        {d.status === "pending" && d.next_attempt_at ? ` · next try ${d.next_attempt_at <= Date.now() ? "due now" : formatDistanceToNow(d.next_attempt_at, { addSuffix: true })}` : ""}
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
      </Section>
      <SaveBar form="email" dirty={dirty} busy={busy} onDiscard={reset} />
    </Page>
  )
}

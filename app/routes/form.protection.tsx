import { Link, useFetcher, useLoaderData } from "react-router"
import type { Route } from "./+types/form.protection"
import { Page } from "~/components/page-header"
import { Field, SwitchRow } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { InlineCode } from "~/components/code-block"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { Switch } from "~/components/ui/switch"
import { Textarea } from "~/components/ui/textarea"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { useDraft } from "~/hooks/use-draft"
import { BLOCK_DURATION_CHOICES, durationLabel, parseProtectionSettings } from "~/lib/form-settings"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { updateProtection } from "~/server/forms.server"

export const meta: Route.MetaFunction = () => [{ title: "Protection | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const form = await requireForm(request, context.cloudflare.env, params.formId)
  return {
    hasSecret: Boolean(form.turnstile_secret), // the secret itself never leaves the server
    saved: {
      allowed_origins: form.allowed_origins.join("\n"),
      honeypot_field: form.honeypot_field,
      rate_limit_per_min: String(form.rate_limit_per_min),
      global_limit_per_min: String(form.global_limit_per_min),
      turnstile_enabled: form.turnstile_enabled,
      turnstile_site_key: form.turnstile_site_key ?? "",
      turnstile_secret: "",
      honeypot_block_after: String(form.honeypot_block_after),
      honeypot_block_hours: String(form.honeypot_block_hours),
      turnstile_block_after: String(form.turnstile_block_after),
      turnstile_block_hours: String(form.turnstile_block_hours),
    },
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const parsed = parseProtectionSettings(await formInput(request), Boolean(form.turnstile_secret))
  if (!parsed.ok) return failed("Some settings need fixing.", 400, parsed.errors)
  await updateProtection(env, form.id, parsed.values)
  return ok("Protection saved. It reaches every server within about 10 seconds.")
}

function BlockRule({
  prefix,
  title,
  after,
  hours,
  onAfter,
  onHours,
  errors,
}: {
  prefix: "honeypot" | "turnstile"
  title: string
  after: string
  hours: string
  onAfter: (v: string) => void
  onHours: (v: string) => void
  errors: Record<string, string>
}) {
  const off = after === "0" || after === ""
  const choices = [...new Set<number>([...BLOCK_DURATION_CHOICES, Number(hours)])]
  return (
    <div className="grid gap-3 rounded-lg border p-4">
      <p className="text-sm font-medium">{title}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${prefix}_block_after`} label="Block after" hint={off ? "0 = never block" : "attempts within one hour"} error={errors[`${prefix}_block_after`]}>
          <Input id={`${prefix}_block_after`} name={`${prefix}_block_after`} type="number" min={0} max={1000} value={after} onChange={(e) => onAfter(e.target.value)} />
        </Field>
        <Field id={`${prefix}_block_hours`} label="Block for" error={errors[`${prefix}_block_hours`]}>
          <NativeSelect id={`${prefix}_block_hours`} name={`${prefix}_block_hours`} value={hours} onChange={(e) => onHours(e.target.value)} disabled={off}>
            {choices.map((h) => (
              <option key={h} value={String(h)}>
                {durationLabel(h)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {off && <input type="hidden" name={`${prefix}_block_hours`} value={hours} />}
    </div>
  )
}

export default function ProtectionPage() {
  const { saved, hasSecret } = useLoaderData<typeof loader>()
  const save = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft(saved)
  const { busy, errors } = useActionFeedback(save)

  return (
    <Page>
      <save.Form method="post" id="protection" className="grid gap-6" autoComplete="off">
        <input type="hidden" name="turnstile_enabled" value={String(draft.turnstile_enabled)} />

        <Card>
          <CardHeader>
            <CardTitle>Allowed websites</CardTitle>
            <CardDescription>Which sites may post to this form and report views. Browsers enforce this; scripts can fake it, so treat it as a filter, not a lock.</CardDescription>
          </CardHeader>
          <CardContent>
            <Field
              id="allowed_origins"
              label="Allowed origins"
              hint={
                <>
                  One per line: <InlineCode>https://example.com</InlineCode>, <InlineCode>example.com</InlineCode> or <InlineCode>*.example.com</InlineCode> for subdomains. Leave empty to allow every site.
                </>
              }
              error={errors.allowed_origins}
            >
              <Textarea
                id="allowed_origins"
                name="allowed_origins"
                rows={3}
                className="font-mono text-xs"
                value={draft.allowed_origins}
                onChange={(e) => set("allowed_origins", e.target.value)}
                placeholder={"https://example.com\n*.example.com"}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Spam and rate limits</CardTitle>
            <CardDescription>Cheap checks that run on every submission.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field
              id="honeypot_field"
              label="Honeypot field"
              className="sm:col-span-2"
              hint="A hidden input real people never fill. A submission that fills it gets a normal success answer but is not stored. Leave empty to turn it off."
              error={errors.honeypot_field}
            >
              <Input id="honeypot_field" name="honeypot_field" className="max-w-xs font-mono" value={draft.honeypot_field} onChange={(e) => set("honeypot_field", e.target.value)} placeholder="_gotcha" />
            </Field>
            <Field id="rate_limit_per_min" label="Per visitor" hint="Submissions per minute from one address. 0 = no limit." error={errors.rate_limit_per_min}>
              <Input id="rate_limit_per_min" name="rate_limit_per_min" type="number" min={0} value={draft.rate_limit_per_min} onChange={(e) => set("rate_limit_per_min", e.target.value)} />
            </Field>
            <Field
              id="global_limit_per_min"
              label="Whole form"
              hint="Requests per minute from everyone together, a backstop against floods from many addresses. 0 = no limit."
              error={errors.global_limit_per_min}
            >
              <Input id="global_limit_per_min" name="global_limit_per_min" type="number" min={0} value={draft.global_limit_per_min} onChange={(e) => set("global_limit_per_min", e.target.value)} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cloudflare Turnstile</CardTitle>
            <CardDescription>
              A free, mostly invisible check that a real browser filled the form. Create a widget in the Cloudflare dashboard under Turnstile, then paste both keys here. The{" "}
              <Link to="../connect" className="underline underline-offset-2">
                Connect
              </Link>{" "}
              page shows the snippet for your page.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="turnstile_site_key" label="Site key" hint="Public. It goes in your page." error={errors.turnstile_site_key}>
                <Input id="turnstile_site_key" name="turnstile_site_key" className="font-mono" value={draft.turnstile_site_key} onChange={(e) => set("turnstile_site_key", e.target.value)} placeholder="0x4AAAAAAA..." />
              </Field>
              <Field id="turnstile_secret" label="Secret key" hint={hasSecret ? "Saved. Leave empty to keep it, or paste a new one to replace it." : "Private. Stored on your server and never shown again."} error={errors.turnstile_secret}>
                <Input
                  id="turnstile_secret"
                  name="turnstile_secret"
                  type="password"
                  className="font-mono"
                  value={draft.turnstile_secret}
                  onChange={(e) => set("turnstile_secret", e.target.value)}
                  placeholder={hasSecret ? "••••••••••••" : "0x4AAAAAAA..."}
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <SwitchRow
              title="Require Turnstile"
              description="Submissions without a valid check are refused with 403. Switch this on only after the widget is on your page. Server-to-server posts cannot pass it."
            >
              <Switch checked={draft.turnstile_enabled} onCheckedChange={(v) => set("turnstile_enabled", v)} aria-label="Require Turnstile" />
            </SwitchRow>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Automatic blocking</CardTitle>
            <CardDescription>
              Block addresses that keep tripping the traps. Blocks are listed on{" "}
              <Link to="/blocked-ips" className="underline underline-offset-2">
                Blocked IPs
              </Link>
              , where you can lift them. IPv6 visitors are blocked by their whole /64 network.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 lg:grid-cols-2">
            <BlockRule
              prefix="honeypot"
              title="Honeypot filled"
              after={draft.honeypot_block_after}
              hours={draft.honeypot_block_hours}
              onAfter={(v) => set("honeypot_block_after", v)}
              onHours={(v) => set("honeypot_block_hours", v)}
              errors={errors}
            />
            <BlockRule
              prefix="turnstile"
              title="Turnstile failed"
              after={draft.turnstile_block_after}
              hours={draft.turnstile_block_hours}
              onAfter={(v) => set("turnstile_block_after", v)}
              onHours={(v) => set("turnstile_block_hours", v)}
              errors={errors}
            />
          </CardContent>
        </Card>

        <SaveBar form="protection" dirty={dirty} busy={busy} onDiscard={reset} />
      </save.Form>
    </Page>
  )
}

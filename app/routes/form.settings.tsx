import { useState } from "react"
import { redirect, useFetcher, useLoaderData } from "react-router"
import { Loader2 } from "lucide-react"
import type { Route } from "./+types/form.settings"
import { Page, Section } from "~/components/page-header"
import { Field, SwitchRow } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { InlineCode } from "~/components/code-block"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { Switch } from "~/components/ui/switch"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { useDraft } from "~/hooks/use-draft"
import { parseGeneralSettings, RETENTION_CHOICES } from "~/lib/form-settings"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { deleteForm, updateGeneral } from "~/server/forms.server"
import { installInfo } from "~/server/meta.server"
import { getSite, listSites } from "~/server/sites.server"

export const meta: Route.MetaFunction = () => [{ title: "Settings | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [form, install, sites] = await Promise.all([requireForm(request, env, params.formId), installInfo(env), listSites(env)])
  return {
    id: form.id,
    saved: {
      name: form.name,
      description: form.description,
      enabled: form.enabled,
      redirect_url: form.redirect_url ?? "",
      retention_days: String(form.retention_days),
      site_id: form.site_id,
    },
    sites: sites.map((s) => ({ id: s.id, name: s.name, domain: s.domain })),
    install,
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const input = await formInput(request)

  if (input.intent === "delete") {
    if (input.confirm !== form.name) return failed("Type the form name exactly to confirm.")
    await deleteForm(env, form.id)
    return redirect(`/sites/${form.site_id}`)
  }
  if (input.intent !== "save") return failed("Unknown action")

  const parsed = parseGeneralSettings(input)
  if (!parsed.ok) return failed("Some settings need fixing.", 400, parsed.errors)
  const siteId = input.site_id ?? form.site_id
  if (siteId !== form.site_id && !(await getSite(env, siteId))) return failed("Some settings need fixing.", 400, { site_id: "Choose one of your websites." })
  await updateGeneral(env, form.id, parsed.values, siteId)
  return ok("Settings saved")
}

const retentionLabel = (d: number) => (d === 0 ? "Keep forever" : d % 365 === 0 ? `${d / 365} year${d === 365 ? "" : "s"}` : `${d} days`)

export default function SettingsPage() {
  const { id, saved, sites, install } = useLoaderData<typeof loader>()
  const save = useFetcher<typeof action>()
  const remove = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft(saved)
  const { busy, errors } = useActionFeedback(save)
  const { busy: deleting } = useActionFeedback(remove)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [confirm, setConfirm] = useState("")

  const retentionChoices = [...new Set<number>([...RETENTION_CHOICES, Number(saved.retention_days)])].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b))

  return (
    <Page className="gap-0">
      <save.Form method="post" id="settings" className="grid">
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="enabled" value={String(draft.enabled)} />

        <Section title="General" description={<>The form id <InlineCode>{id}</InlineCode> is part of the endpoint and never changes, so renaming is safe.</>}>
          <Field id="name" label="Name" error={errors.name}>
              <Input id="name" name="name" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required />
            </Field>
            <Field id="description" label="Description" hint="Optional. Shown on the forms overview." error={errors.description}>
              <Input id="description" name="description" value={draft.description} onChange={(e) => set("description", e.target.value)} maxLength={300} placeholder="Contact form on the homepage" />
            </Field>
            <SwitchRow
              title="Accept submissions"
              description="When this is off, the endpoint answers 403 and nothing is stored. Your existing data stays."
            >
              <Switch checked={draft.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Accept submissions" />
            </SwitchRow>
        </Section>

        <Section title="Website" description="Which website this form belongs to. The sidebar groups forms by website.">
          <Field id="site_id" label="Website" hint="The endpoint and all data stay the same. Emails sent from now on use the new website's mail server." error={errors.site_id}>
            <NativeSelect id="site_id" name="site_id" value={draft.site_id} onChange={(e) => set("site_id", e.target.value)}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.domain ? ` (${s.domain})` : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </Section>

        <Section title="After submitting" description="Where a browser goes after a plain HTML form post. Requests sent with fetch get a JSON answer instead.">
          <Field id="redirect_url" label="Redirect to" hint="Leave empty to show a simple thank-you page." error={errors.redirect_url}>
              <Input id="redirect_url" name="redirect_url" type="url" value={draft.redirect_url} onChange={(e) => set("redirect_url", e.target.value)} placeholder="https://example.com/thanks" />
            </Field>
        </Section>

        <Section title="Data retention" description="Older submissions are deleted automatically once an hour. Analytics events are kept for 180 days either way.">
          <Field id="retention_days" label="Keep submissions for" error={errors.retention_days} className="max-w-xs">
              <NativeSelect id="retention_days" name="retention_days" value={draft.retention_days} onChange={(e) => set("retention_days", e.target.value)}>
                {retentionChoices.map((d) => (
                  <option key={d} value={String(d)}>
                    {retentionLabel(d)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
        </Section>

      </save.Form>

      <Section title="About this install" description="Useful when you report a problem.">
        <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">FormBucket version</dt>
            <dd className="font-mono text-xs">{install.appVersion}</dd>
            <dt className="text-muted-foreground">Database schema</dt>
            <dd className="font-mono text-xs">{install.schemaVersion ?? "unknown"}</dd>
            <dt className="text-muted-foreground">Install id</dt>
            <dd className="font-mono text-xs">{install.installId ?? "unknown"}</dd>
          </dl>
      </Section>

      <Section title="Delete this form" description="Removes the form with all its submissions, analytics, webhook history and pull API consumers. This cannot be undone." tone="danger">
        <Button variant="destructive" className="justify-self-start" onClick={() => setDeleteOpen(true)}>
            Delete form
          </Button>
      </Section>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (deleting) return
          setDeleteOpen(next)
          setConfirm("")
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{saved.name}”?</DialogTitle>
            <DialogDescription>Every submission of this form is deleted with it. Type the form name to confirm.</DialogDescription>
          </DialogHeader>
          <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={saved.name} aria-label="Form name" autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting || confirm !== saved.name} onClick={() => remove.submit({ intent: "delete", confirm }, { method: "post" })}>
              {deleting && <Loader2 className="animate-spin" />} Delete form
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SaveBar form="settings" dirty={dirty} busy={busy} onDiscard={reset} />
    </Page>
  )
}

import { useState } from "react"
import { redirect, useFetcher, useLoaderData } from "react-router"
import { Loader2 } from "lucide-react"
import type { Route } from "./+types/form.settings"
import { Page } from "~/components/page-header"
import { Field, SwitchRow } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { InlineCode } from "~/components/code-block"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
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

export const meta: Route.MetaFunction = () => [{ title: "Settings | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [form, install] = await Promise.all([requireForm(request, env, params.formId), installInfo(env)])
  return {
    id: form.id,
    saved: {
      name: form.name,
      description: form.description,
      enabled: form.enabled,
      redirect_url: form.redirect_url ?? "",
      retention_days: String(form.retention_days),
    },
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
    return redirect("/forms")
  }
  if (input.intent !== "save") return failed("Unknown action")

  const parsed = parseGeneralSettings(input)
  if (!parsed.ok) return failed("Some settings need fixing.", 400, parsed.errors)
  await updateGeneral(env, form.id, parsed.values)
  return ok("Settings saved")
}

const retentionLabel = (d: number) => (d === 0 ? "Keep forever" : d % 365 === 0 ? `${d / 365} year${d === 365 ? "" : "s"}` : `${d} days`)

export default function SettingsPage() {
  const { id, saved, install } = useLoaderData<typeof loader>()
  const save = useFetcher<typeof action>()
  const remove = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft(saved)
  const { busy, errors } = useActionFeedback(save)
  const { busy: deleting } = useActionFeedback(remove)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [confirm, setConfirm] = useState("")

  const retentionChoices = [...new Set<number>([...RETENTION_CHOICES, Number(saved.retention_days)])].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b))

  return (
    <Page>
      <save.Form method="post" id="settings" className="grid gap-6">
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="enabled" value={String(draft.enabled)} />

        <Card>
          <CardHeader>
            <CardTitle>General</CardTitle>
            <CardDescription>
              The form id <InlineCode>{id}</InlineCode> is part of the endpoint and never changes, so renaming is safe.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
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
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>After submitting</CardTitle>
            <CardDescription>Where a browser goes after a plain HTML form post. Requests sent with fetch get a JSON answer instead.</CardDescription>
          </CardHeader>
          <CardContent>
            <Field id="redirect_url" label="Redirect to" hint="Leave empty to show a simple thank-you page." error={errors.redirect_url}>
              <Input id="redirect_url" name="redirect_url" type="url" value={draft.redirect_url} onChange={(e) => set("redirect_url", e.target.value)} placeholder="https://example.com/thanks" />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Data retention</CardTitle>
            <CardDescription>Older submissions are deleted automatically once an hour. Analytics events are kept for 180 days either way.</CardDescription>
          </CardHeader>
          <CardContent>
            <Field id="retention_days" label="Keep submissions for" error={errors.retention_days} className="max-w-xs">
              <NativeSelect id="retention_days" name="retention_days" value={draft.retention_days} onChange={(e) => set("retention_days", e.target.value)}>
                {retentionChoices.map((d) => (
                  <option key={d} value={String(d)}>
                    {retentionLabel(d)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </CardContent>
        </Card>

      </save.Form>

      <Card>
        <CardHeader>
          <CardTitle>About this install</CardTitle>
          <CardDescription>Useful when you report a problem.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">FormBucket version</dt>
            <dd className="font-mono text-xs">{install.appVersion}</dd>
            <dt className="text-muted-foreground">Database schema</dt>
            <dd className="font-mono text-xs">{install.schemaVersion ?? "unknown"}</dd>
            <dt className="text-muted-foreground">Install id</dt>
            <dd className="font-mono text-xs">{install.installId ?? "unknown"}</dd>
          </dl>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>Delete this form</CardTitle>
          <CardDescription>Removes the form with all its submissions, analytics, webhook history and pull API consumers. This cannot be undone.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
            Delete form
          </Button>
        </CardContent>
      </Card>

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

import { useState } from "react"
import { Link, data, redirect, useFetcher, useLoaderData } from "react-router"
import { Loader2, Send } from "lucide-react"
import type { Route } from "./+types/site.settings"
import { Page, PageTitle, Section, TopBar } from "~/components/page-header"
import { Field } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { useDraft } from "~/hooks/use-draft"
import { validateEmailSettings } from "~/lib/email-config"
import { plural } from "~/lib/labels"
import { validateSite } from "~/lib/site-settings"
import { requireAuth } from "~/server/auth.server"
import { failed, formInput, ok } from "~/server/dashboard.server"
import { emailConfigured, sendTestEmail } from "~/server/email.server"
import { siteCookieHeader } from "~/server/site-cookie.server"
import { deleteSite, getSiteEmailSettings, listSites, saveSiteEmailSettings, updateSite } from "~/server/sites.server"

export const meta: Route.MetaFunction = ({ data }) => [{ title: `${data?.site.name ?? "Website"} settings | FormBucket` }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [, sites, settings] = await Promise.all([requireAuth(request, env), listSites(env), getSiteEmailSettings(env, params.siteId)])
  const site = sites.find((s) => s.id === params.siteId)
  if (!site || !settings) throw new Response("Website not found", { status: 404 })
  const fresh = !emailConfigured(settings)
  const cookie = siteCookieHeader(request, site.id)
  return data(
    {
      site: { id: site.id, name: site.name, domain: site.domain, forms: site.forms, only: sites.length === 1 },
      general: { name: site.name, domain: site.domain },
      // The password is never sent to the browser, only whether one is stored.
      saved: {
        host: settings.host,
        port: fresh ? "465" : String(settings.port),
        security: fresh ? "tls" : settings.security,
        username: settings.username,
        from_address: settings.from_address,
        from_name: settings.from_name,
      },
      hasPassword: settings.has_password,
      configured: !fresh,
    },
    cookie ? { headers: { "Set-Cookie": cookie } } : undefined
  )
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  await requireAuth(request, env)
  const input = await formInput(request)
  const here = new URL(request.url)
  const siteId = params.siteId

  switch (input.intent) {
    case "save": {
      const current = await getSiteEmailSettings(env, siteId)
      if (!current) return failed("This website no longer exists.", 404)
      const general = validateSite({ name: input.name ?? "", domain: input.domain ?? "" })
      const text = (k: string) => (input[k] ?? "").trim()
      // A new website has no mail server yet: saving its name must not demand one.
      const skipMail = !emailConfigured(current) && !text("host") && !text("username") && !text("from_address") && !text("from_name") && !(input.password ?? "")
      // Local development may use a mail catcher on localhost; a deployed Worker may not.
      const mail = skipMail
        ? null
        : validateEmailSettings(
            {
              host: input.host ?? "",
              port: input.port ?? "",
              security: input.security ?? "",
              username: input.username ?? "",
              password: input.password ?? "",
              from_address: input.from_address ?? "",
              from_name: input.from_name ?? "",
            },
            here.hostname === "localhost"
          )
      const errors = { ...(general.ok ? {} : general.errors), ...(mail && !mail.ok ? mail.errors : {}) }
      if (!general.ok || (mail && !mail.ok)) return failed("Some settings need fixing.", 400, errors)
      await updateSite(env, siteId, general.value)
      if (mail?.ok) await saveSiteEmailSettings(env, siteId, mail.value)
      return ok("Website saved")
    }
    case "test": {
      const result = await sendTestEmail(env, siteId, input.to ?? "", here.origin)
      return result.ok ? ok(`Test email sent to ${(input.to ?? "").trim()}`) : failed(`Test failed: ${result.code ? `${result.code} ` : ""}${result.error ?? "no answer"}`)
    }
    case "delete": {
      const result = await deleteSite(env, siteId)
      if (result === "deleted") return redirect("/forms")
      if (result === "has_forms") return failed("Move or delete this website's forms first.", 409)
      if (result === "last_site") return failed("You need at least one website.", 409)
      return failed("This website no longer exists.", 404)
    }
  }
  return failed("Unknown action")
}

const SECURITY_LABELS = { tls: "SSL/TLS (port 465)", starttls: "STARTTLS (port 587)", none: "None (local development only)" } as const
const DEFAULT_PORT = { tls: "465", starttls: "587" } as const

export default function SiteSettingsPage() {
  const { site, general, saved, hasPassword, configured } = useLoaderData<typeof loader>()
  const save = useFetcher<typeof action>()
  const test = useFetcher<typeof action>()
  const remove = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft({ ...general, ...saved })
  const [password, setPassword] = useState("")
  const [to, setTo] = useState("")
  const [deleteOpen, setDeleteOpen] = useState(false)
  const { busy, errors } = useActionFeedback(save, { onSuccess: () => setPassword("") })
  const { busy: testing } = useActionFeedback(test)
  const { busy: deleting } = useActionFeedback(remove)
  const unsaved = dirty || password !== ""
  const blocker = site.forms > 0 ? `This website still has ${plural(site.forms, "form")}. Move them to another website or delete them first.` : site.only ? "FormBucket needs at least one website, so the only one cannot be deleted." : null

  const onSecurity = (value: string) => {
    set("security", value as typeof draft.security)
    // Follow the usual port while it still holds the other usual one.
    if (value in DEFAULT_PORT && (draft.port === "465" || draft.port === "587")) set("port", DEFAULT_PORT[value as keyof typeof DEFAULT_PORT])
  }

  return (
    <>
      <TopBar crumbs={[{ label: site.name, to: `/sites/${site.id}` }, { label: "Website settings" }]} />
      <Page className="gap-0">
        <PageTitle
          title="Website settings"
          description="A website groups forms and has its own mail server. Each form chooses its own recipients on its Email tab. Port 25 is blocked by Cloudflare, so use 465 or 587."
        />

        <save.Form method="post" id="site" className="grid">
          <input type="hidden" name="intent" value="save" />
          <Section title="Website" description="The name shows in the sidebar and the page header. The domain is only a label for you.">
            <Field id="name" label="Name" error={errors.name}>
              <Input id="name" name="name" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required />
            </Field>
            <Field id="domain" label="Domain" hint="Optional, for example example.com." error={errors.domain}>
              <Input id="domain" name="domain" value={draft.domain} onChange={(e) => set("domain", e.target.value)} placeholder="example.com" autoComplete="off" />
            </Field>
          </Section>

          <Section title="Mail server" description={<>The SMTP account this website's forms send from. Use the details your mail provider gives you, for example Fastmail, Brevo, Mailgun, Resend or a Gmail app password.{!configured && " Leave it empty until you want email notifications."}</>}>
            <div className="grid max-w-2xl gap-4 sm:grid-cols-[1fr_8rem]">
              <Field id="host" label="Host" error={errors.host}>
                <Input id="host" name="host" value={draft.host} onChange={(e) => set("host", e.target.value)} placeholder="smtp.example.com" autoComplete="off" />
              </Field>
              <Field id="port" label="Port" error={errors.port}>
                <Input id="port" name="port" inputMode="numeric" value={draft.port} onChange={(e) => set("port", e.target.value)} />
              </Field>
            </div>
            <Field id="security" label="Security" error={errors.security}>
              <NativeSelect id="security" name="security" value={draft.security} onChange={(e) => onSecurity(e.target.value)}>
                {Object.entries(SECURITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="username" label="Username" hint="Leave empty if the server needs no login." error={errors.username}>
              <Input id="username" name="username" value={draft.username} onChange={(e) => set("username", e.target.value)} autoComplete="off" />
            </Field>
            <Field
              id="password"
              label={
                <span className="flex items-center gap-2">
                  Password {hasPassword && <Badge variant="secondary">Saved</Badge>}
                </span>
              }
              hint="Leave blank to keep the current password. It is stored in your database and never shown again."
              error={errors.password}
            >
              <Input id="password" name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder={hasPassword ? "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" : ""} />
            </Field>
          </Section>

          <Section title="Sender" description="Shown as the sender of every notification from this website. Most providers only accept an address on a domain you verified with them.">
            <Field id="from_address" label="From address" error={errors.from_address}>
              <Input id="from_address" name="from_address" type="email" value={draft.from_address} onChange={(e) => set("from_address", e.target.value)} placeholder="forms@example.com" />
            </Field>
            <Field id="from_name" label="From name" hint="Optional." error={errors.from_name}>
              <Input id="from_name" name="from_name" value={draft.from_name} onChange={(e) => set("from_name", e.target.value)} placeholder="FormBucket" />
            </Field>
          </Section>
        </save.Form>

        <Section title="Send a test email" description="Checks the server, the login and the sender. Save your changes first.">
          <Field id="test_to" label="Send to">
            <Input id="test_to" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" />
          </Field>
          <div>
            <Button type="button" variant="outline" disabled={testing || !configured || unsaved || !to.trim()} title={unsaved ? "Save your changes first" : undefined} onClick={() => test.submit({ intent: "test", to }, { method: "post" })}>
              {testing ? <Loader2 className="animate-spin" /> : <Send />} Send a test email
            </Button>
          </div>
        </Section>

        <Section title="Delete website" description="Removes the website with its name and mail server. Forms are never deleted with it." tone="danger">
          {blocker && (
            <p className="max-w-2xl text-sm text-muted-foreground">
              {blocker}
              {site.forms > 0 && (
                <>
                  {" "}
                  Open a form from the <Link to={`/sites/${site.id}`} className="underline underline-offset-4">website overview</Link>, then its Settings tab, to move it.
                </>
              )}
            </p>
          )}
          <Button variant="destructive" className="justify-self-start" disabled={Boolean(blocker)} onClick={() => setDeleteOpen(true)}>
            Delete website
          </Button>
        </Section>

        <Dialog open={deleteOpen} onOpenChange={(next) => !deleting && setDeleteOpen(next)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete {"\u201C"}{site.name}{"\u201D"}?</DialogTitle>
              <DialogDescription>The website and its saved mail server are removed. This cannot be undone.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button variant="destructive" disabled={deleting} onClick={() => remove.submit({ intent: "delete" }, { method: "post" })}>
                {deleting && <Loader2 className="animate-spin" />} Delete website
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <SaveBar
          form="site"
          dirty={unsaved}
          busy={busy}
          onDiscard={() => {
            reset()
            setPassword("")
          }}
        />
      </Page>
    </>
  )
}

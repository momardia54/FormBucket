import { useState } from "react"
import { useFetcher, useLoaderData } from "react-router"
import { Loader2, Send } from "lucide-react"
import type { Route } from "./+types/email"
import { Page, PageTitle, Section, TopBar } from "~/components/page-header"
import { Field } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { useDraft } from "~/hooks/use-draft"
import { validateEmailSettings } from "~/lib/email-config"
import { requireAuth } from "~/server/auth.server"
import { failed, formInput, ok } from "~/server/dashboard.server"
import { emailConfigured, getEmailSettings, saveEmailSettings, sendTestEmail } from "~/server/email.server"

export const meta: Route.MetaFunction = () => [{ title: "Email | FormBucket" }]

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [, settings] = await Promise.all([requireAuth(request, env), getEmailSettings(env)])
  const fresh = !emailConfigured(settings)
  return {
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
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  await requireAuth(request, env)
  const input = await formInput(request)
  const here = new URL(request.url)

  switch (input.intent) {
    case "save": {
      // Local development may use a mail catcher on localhost; a deployed Worker may not.
      const result = validateEmailSettings(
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
      if (!result.ok) return failed("Some settings need fixing.", 400, result.errors)
      await saveEmailSettings(env, result.value)
      return ok("Mail server saved")
    }
    case "test": {
      const result = await sendTestEmail(env, input.to ?? "", here.origin)
      return result.ok ? ok(`Test email sent to ${(input.to ?? "").trim()}`) : failed(`Test failed: ${result.code ? `${result.code} ` : ""}${result.error ?? "no answer"}`)
    }
  }
  return failed("Unknown action")
}

const SECURITY_LABELS = { tls: "SSL/TLS (port 465)", starttls: "STARTTLS (port 587)", none: "None (local development only)" } as const
const DEFAULT_PORT = { tls: "465", starttls: "587" } as const

export default function EmailPage() {
  const { saved, hasPassword, configured } = useLoaderData<typeof loader>()
  const save = useFetcher<typeof action>()
  const test = useFetcher<typeof action>()
  const { draft, set, reset, dirty } = useDraft(saved)
  const [password, setPassword] = useState("")
  const [to, setTo] = useState("")
  const { busy, errors } = useActionFeedback(save, { onSuccess: () => setPassword("") })
  const { busy: testing } = useActionFeedback(test)
  const unsaved = dirty || password !== ""

  const onSecurity = (value: string) => {
    set("security", value as typeof draft.security)
    // Follow the usual port while it still holds the other usual one.
    if (value in DEFAULT_PORT && (draft.port === "465" || draft.port === "587")) set("port", DEFAULT_PORT[value as keyof typeof DEFAULT_PORT])
  }

  return (
    <>
      <TopBar crumbs={[{ label: "Email" }]} />
      <Page className="gap-0">
        <PageTitle
          title="Email"
          description="One mail server for the whole install. Each form chooses its own recipients on its Email tab. Port 25 is blocked by Cloudflare, so use 465 or 587."
        />

        <save.Form method="post" id="mail-server" className="grid">
          <input type="hidden" name="intent" value="save" />
          <Section title="Mail server" description="The SMTP account FormBucket sends from. Use the details your mail provider gives you, for example Fastmail, Brevo, Mailgun, Resend or a Gmail app password.">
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
              <Input id="password" name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder={hasPassword ? "••••••••" : ""} />
            </Field>
          </Section>

          <Section title="Sender" description="Shown as the sender of every notification. Most providers only accept an address on a domain you verified with them.">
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

        <SaveBar
          form="mail-server"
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

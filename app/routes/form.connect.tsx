import { useState } from "react"
import { Link, useLoaderData, useRevalidator } from "react-router"
import { CheckCircle2, Loader2, Send, XCircle } from "lucide-react"
import type { Route } from "./+types/form.connect"
import { Page } from "~/components/page-header"
import { CodeBlock, CopyField, InlineCode } from "~/components/code-block"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import { Textarea } from "~/components/ui/textarea"
import { fieldTitle } from "~/lib/labels"
import { originAllowed } from "~/lib/origins"
import type { FieldDef } from "~/lib/schema"
import { requireForm } from "~/server/dashboard.server"

export const meta: Route.MetaFunction = () => [{ title: "Connect | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const form = await requireForm(request, context.cloudflare.env, params.formId)
  const origin = new URL(request.url).origin
  return {
    formId: form.id,
    fields: form.fields,
    enabled: form.enabled,
    enforced: form.schema_enforced,
    honeypot: form.honeypot_field,
    turnstileSiteKey: form.turnstile_enabled ? form.turnstile_site_key : null,
    redirect: form.redirect_url,
    origins: form.allowed_origins,
    origin,
    dashboardAllowed: originAllowed(origin, form.allowed_origins),
  }
}

const INPUT_TYPE: Record<string, string> = { email: "email", number: "number", integer: "number", url: "url", phone: "tel", date: "date" }
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

function htmlInput(f: FieldDef): string {
  const req = f.required ? " required" : ""
  const label = attr(f.label || fieldTitle(f.name))
  const name = attr(f.name)
  if (f.type === "textarea") return `  <textarea name="${name}" placeholder="${label}"${req}></textarea>`
  if (f.type === "boolean") return `  <label><input type="checkbox" name="${name}" value="true" /> ${label}</label>`
  if (f.type === "select") {
    const opts = (f.options ?? []).map((o) => `    <option value="${attr(o)}">${attr(o)}</option>`).join("\n")
    return `  <select name="${name}"${f.multiple ? " multiple" : ""}${req}>\n${opts}\n  </select>`
  }
  const numeric = INPUT_TYPE[f.type] === "number"
  const extra = [
    f.type === "integer" ? ' step="1"' : "",
    f.min !== undefined ? (numeric ? ` min="${f.min}"` : ` minlength="${f.min}"`) : "",
    f.max !== undefined ? (numeric ? ` max="${f.max}"` : ` maxlength="${f.max}"`) : "",
    f.pattern ? ` pattern="${attr(f.pattern)}"` : "",
  ].join("")
  return `  <input type="${INPUT_TYPE[f.type] ?? "text"}" name="${name}" placeholder="${label}"${extra}${req} />`
}

function sampleValue(f: FieldDef): unknown {
  switch (f.type) {
    case "email":
      return "jane@example.com"
    case "boolean":
      return true
    case "number":
    case "integer":
      return f.min ?? 42
    case "select":
      return f.multiple ? (f.options ?? []).slice(0, 1) : (f.options?.[0] ?? "")
    case "url":
      return "https://example.com"
    case "phone":
      return "+1 555 010 0100"
    case "date":
      return "2026-01-31"
    default:
      return f.name.toLowerCase().includes("name") ? "Jane Doe" : "Hello!"
  }
}

const SAMPLE_FIELDS: FieldDef[] = [
  { name: "name", type: "text", required: true },
  { name: "email", type: "email", required: true },
  { name: "message", type: "textarea", required: false },
]

type TestResult = { status: number; body: string; ms: number } | { error: string }

/** Sends a real submission from this page, the same way a site would. */
function EndpointTester({ endpoint, initial, blockedHere }: { endpoint: string; initial: string; blockedHere: boolean }) {
  const [body, setBody] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<TestResult | null>(null)
  const revalidator = useRevalidator()

  const send = async () => {
    setBusy(true)
    setResult(null)
    const started = performance.now()
    try {
      JSON.parse(body)
    } catch {
      setBusy(false)
      setResult({ error: "The body is not valid JSON." })
      return
    }
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body })
      const text = await res.text()
      let pretty = text
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2)
      } catch {}
      setResult({ status: res.status, body: pretty, ms: Math.round(performance.now() - started) })
      if (res.ok) revalidator.revalidate()
    } catch (e) {
      setResult({ error: e instanceof Error ? e.message : "The request failed." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="grid gap-2">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="font-mono text-xs" spellCheck={false} aria-label="Test submission body" />
        <div className="flex items-center gap-3">
          <Button onClick={send} disabled={busy || blockedHere}>
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Send test submission
          </Button>
          <span className="text-xs text-muted-foreground">It is stored like any other submission.</span>
        </div>
        {blockedHere && <p className="text-xs text-muted-foreground">Testing from here is not possible: this dashboard's address is not in the form's allowed origins.</p>}
      </div>
      <div className="min-w-0 rounded-lg border p-3 text-sm">
        {!result ? (
          <p className="text-muted-foreground">The answer from the endpoint appears here.</p>
        ) : "error" in result ? (
          <p className="flex items-center gap-2 text-destructive">
            <XCircle className="size-4" /> {result.error}
          </p>
        ) : (
          <div className="space-y-2">
            <p className={`flex items-center gap-2 font-medium ${result.status < 300 ? "text-green-600 dark:text-green-500" : "text-destructive"}`}>
              {result.status < 300 ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
              HTTP {result.status} <span className="font-normal text-muted-foreground">· {result.ms} ms</span>
            </p>
            <pre className="max-h-56 overflow-auto rounded bg-muted p-2 text-xs">{result.body}</pre>
          </div>
        )}
      </div>
    </div>
  )
}

export default function ConnectPage() {
  const { formId, fields, enabled, enforced, honeypot, turnstileSiteKey, redirect, origins, origin, dashboardAllowed } = useLoaderData<typeof loader>()
  const endpoint = `${origin}/f/${formId}`
  const sampleFields = fields.length > 0 ? fields : SAMPLE_FIELDS
  const sampleData = Object.fromEntries(sampleFields.map((f) => [f.name, sampleValue(f)]))

  const html = `<form action="${endpoint}" method="POST">
${sampleFields.map(htmlInput).join("\n")}
${honeypot ? `  <!-- Spam trap: hidden from people, bots fill it -->\n  <input type="text" name="${attr(honeypot)}" style="display:none" tabindex="-1" autocomplete="off" />\n` : ""}${turnstileSiteKey ? `  <!-- Cloudflare Turnstile adds the "cf-turnstile-response" field by itself -->\n  <div class="cf-turnstile" data-sitekey="${attr(turnstileSiteKey)}"></div>\n` : ""}  <button type="submit">Send</button>
</form>${turnstileSiteKey ? `\n<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : ""}`

  const jsBody = turnstileSiteKey ? { ...sampleData, "cf-turnstile-response": "<token from turnstile.getResponse()>" } : sampleData
  const js = `const res = await fetch("${endpoint}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${JSON.stringify(jsBody, null, 2).replace(/\n/g, "\n  ")}),
})
const result = await res.json()

if (res.ok) {
  console.log("Saved as", result.id)
} else {
  // 422: result.errors is a list of { field, code, message }
  console.error(result.error, result.errors)
}`

  const curl = `curl -X POST "${endpoint}" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(sampleData).replace(/'/g, "'\\''")}'`

  const tracker = `<script src="${origin}/f/${formId}/track.js" defer></script>`

  return (
    <Page>
      {!enabled && (
        <Alert>
          <XCircle />
          <AlertTitle>This form is switched off</AlertTitle>
          <AlertDescription>
            <p>
              Every submission is refused with 403 until you switch it on in{" "}
              <Link to="../settings" className="underline underline-offset-2">
                Settings
              </Link>
              .
            </p>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>1. Point your form at the endpoint</CardTitle>
          <CardDescription>Use it as the action of an HTML form, or POST JSON to it from a script or a server.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <CopyField value={endpoint} label="Copy endpoint" />
          <Tabs defaultValue="html">
            <TabsList>
              <TabsTrigger value="html">HTML form</TabsTrigger>
              <TabsTrigger value="js">JavaScript</TabsTrigger>
              <TabsTrigger value="curl">cURL</TabsTrigger>
            </TabsList>
            <TabsContent value="html" className="mt-2">
              <CodeBlock code={html} language="markup" />
            </TabsContent>
            <TabsContent value="js" className="mt-2">
              <CodeBlock code={js} language="javascript" />
            </TabsContent>
            <TabsContent value="curl" className="mt-2">
              <CodeBlock code={curl} language="bash" />
            </TabsContent>
          </Tabs>
          <ul className="grid gap-1 text-sm text-muted-foreground">
            <li>
              {fields.length === 0
                ? "The examples use sample fields. Describe your fields on the Fields page and they are generated from those."
                : enforced
                  ? "The examples follow your fields. Enforcement is on, so a submission that doesn't match is rejected."
                  : "The examples follow your fields. Enforcement is off, so every submission is accepted."}
            </li>
            <li>{redirect ? `After a plain HTML post, the browser goes to ${redirect}.` : "After a plain HTML post, the browser sees a short thank-you page. Set a redirect in Settings to send people to your own page."}</li>
            <li>{origins.length > 0 ? `Only these sites may post: ${origins.join(", ")}.` : "Any website may post to it. Limit that under Protection."}</li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Send a test</CardTitle>
          <CardDescription>Check the endpoint from here before you change your site.</CardDescription>
        </CardHeader>
        <CardContent>
          <EndpointTester endpoint={endpoint} initial={JSON.stringify(sampleData, null, 2)} blockedHere={!dashboardAllowed || !enabled || Boolean(turnstileSiteKey)} />
          {turnstileSiteKey && <p className="mt-2 text-xs text-muted-foreground">Turnstile is required for this form, so a test from here would be refused. Test from your page instead.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Count views (optional)</CardTitle>
          <CardDescription>Add this to the page that shows the form to see views, started forms and the conversion rate under Analytics. No cookies, and no IP addresses are stored.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          <CodeBlock code={tracker} language="markup" />
          <p className="text-xs text-muted-foreground">
            A form counts as started when someone clicks into a field of a form that posts here, or of any form with a <InlineCode>data-formbucket</InlineCode> attribute.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Answers</CardTitle>
          <CardDescription>What the endpoint returns to a script. A plain HTML post gets a page or your redirect instead.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[4rem_1fr] gap-x-4 gap-y-2 text-sm">
            {[
              ["200", <>Saved. <InlineCode>{"{ ok: true, id }"}</InlineCode></>],
              ["422", <>Fields missing or invalid. <InlineCode>{"{ ok: false, error, errors: [{ field, code, message }] }"}</InlineCode></>],
              ["403", "The form is switched off, the website is not allowed, the address is blocked, or Turnstile failed."],
              ["413", "The body is larger than 1 MB."],
              ["429", "Too many submissions. Retry after the number of seconds in the Retry-After header."],
              ["503", "Turnstile could not be checked. Not the visitor's fault; try again."],
            ].map(([code, text]) => (
              <div key={code as string} className="contents">
                <dt className="font-mono text-xs leading-5">{code}</dt>
                <dd className="text-muted-foreground">{text}</dd>
              </div>
            ))}
          </dl>
          {turnstileSiteKey && (
            <p className="mt-4 text-sm text-muted-foreground">
              With <InlineCode>fetch</InlineCode>, read the Turnstile token with <InlineCode>turnstile.getResponse()</InlineCode>, send it as <InlineCode>cf-turnstile-response</InlineCode> and reset the widget after each submission: a token works once.
            </p>
          )}
        </CardContent>
      </Card>
    </Page>
  )
}

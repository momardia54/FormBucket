import { useState } from "react"
import { Link, data, redirect, useLoaderData } from "react-router"
import { formatDistanceToNow } from "date-fns"
import { ArrowRight, Inbox, Plus, Webhook } from "lucide-react"
import type { Route } from "./+types/site"
import { Page, PageTitle, TopBar } from "~/components/page-header"
import { NewFormDialog } from "~/components/new-form-dialog"
import { Button } from "~/components/ui/button"
import { Badge } from "~/components/ui/badge"
import { Card } from "~/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty"
import { FORM_ID_RE, slugify } from "~/lib/form-settings"
import { plural } from "~/lib/labels"
import { requireAuth } from "~/server/auth.server"
import { failed, formInput } from "~/server/dashboard.server"
import { createForm, listFormsWithStats, RESERVED_FORM_IDS } from "~/server/forms.server"
import { siteCookieHeader } from "~/server/site-cookie.server"
import { getSite } from "~/server/sites.server"

export const meta: Route.MetaFunction = ({ data }) => [{ title: `${data?.site.name ?? "Forms"} | FormBucket` }]

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [, site, forms] = await Promise.all([requireAuth(request, env), getSite(env, params.siteId), listFormsWithStats(env, params.siteId)])
  if (!site) throw new Response("Website not found", { status: 404 })
  const cookie = siteCookieHeader(request, site.id)
  return data({ site: { id: site.id, name: site.name, domain: site.domain }, forms }, cookie ? { headers: { "Set-Cookie": cookie } } : undefined)
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const [, site] = await Promise.all([requireAuth(request, env), getSite(env, params.siteId)])
  if (!site) return failed("This website no longer exists.", 404)
  const input = await formInput(request)
  if (input.intent !== "create") return failed("Unknown action")

  const name = (input.name ?? "").trim().slice(0, 80)
  if (!name) return failed("Give the form a name.")
  const id = slugify(name)
  if (!FORM_ID_RE.test(id)) return failed("The name needs at least one letter or number.")
  if (RESERVED_FORM_IDS.has(id)) return failed(`"${id}" is reserved. Pick another name.`)
  if ((await createForm(env, id, name, site.id)) === "exists") return failed(`A form with the id "${id}" already exists. Pick another name.`)
  return redirect(`/forms/${id}/connect`)
}

function Trend({ now, before }: { now: number; before: number }) {
  if (now === 0 && before === 0) return <span className="text-muted-foreground">No submissions this week</span>
  const diff = now - before
  return (
    <span className="text-muted-foreground">
      <span className="font-medium text-foreground tabular-nums">{plural(now, "submission")}</span> in the last 7 days
      {before > 0 && diff !== 0 && <span className={diff > 0 ? "text-green-600 dark:text-green-500" : ""}> ({diff > 0 ? "+" : ""}{Math.round((diff / before) * 100)}%)</span>}
    </span>
  )
}

export default function FormsOverview() {
  const { site, forms } = useLoaderData<typeof loader>()
  const [creating, setCreating] = useState(false)

  return (
    <>
      <TopBar crumbs={[{ label: site.name }, { label: "Forms" }]} />
      <Page wide>
        <PageTitle
          title={site.name}
          description={<>{site.domain && <span className="font-mono">{site.domain}. </span>}Every form has its own endpoint. Point an HTML form or a script at it and the submissions show up here.</>}
          actions={
            forms.length > 0 && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> New form
              </Button>
            )
          }
        />

        {forms.length === 0 ? (
          <Empty className="border border-dashed py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox />
              </EmptyMedia>
              <EmptyTitle>Create your first form</EmptyTitle>
              <EmptyDescription>You get an endpoint to post to, a code snippet for your site and a place to read what people send.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => setCreating(true)}>
                <Plus /> New form
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {forms.map((f) => (
              <Card key={f.id} className="group relative gap-0 p-0 transition-colors hover:border-foreground/20">
                <Link to={`/forms/${f.id}/submissions`} className="flex h-full flex-col gap-4 p-5" prefetch="intent">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold">{f.name}</h2>
                      <p className="truncate font-mono text-xs text-muted-foreground">/f/{f.id}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {!f.enabled && <Badge variant="secondary">Off</Badge>}
                      {f.webhook && (
                        <Badge variant="outline" title="Sends a webhook">
                          <Webhook className="size-3" />
                        </Badge>
                      )}
                    </div>
                  </div>
                  {f.description && <p className="line-clamp-2 text-sm text-muted-foreground">{f.description}</p>}
                  <div className="mt-auto flex items-end justify-between gap-3">
                    <div>
                      <p className="text-2xl font-semibold tabular-nums">{f.total.toLocaleString("en-US")}</p>
                      <p className="text-xs text-muted-foreground">
                        {f.last_at ? `Last one ${formatDistanceToNow(f.last_at, { addSuffix: true })}` : "No submissions yet"}
                      </p>
                    </div>
                    <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <p className="border-t pt-3 text-xs">
                    <Trend now={f.last7} before={f.prev7} />
                  </p>
                </Link>
              </Card>
            ))}
          </div>
        )}
      </Page>
      <NewFormDialog open={creating} onOpenChange={setCreating} siteId={site.id} />
    </>
  )
}

import { NavLink, Outlet, redirect, useLoaderData, useLocation, useRouteLoaderData, type ShouldRevalidateFunctionArgs } from "react-router"
import type { Route } from "./+types/form"
import type { loader as dashboardLoader } from "./dashboard"
import { TopBar } from "~/components/page-header"
import { CopyButton } from "~/components/code-block"
import { Badge } from "~/components/ui/badge"
import { cn } from "~/lib/utils"
import { requireForm } from "~/server/dashboard.server"

const TABS = [
  { path: "submissions", label: "Submissions" },
  { path: "analytics", label: "Analytics" },
  { path: "fields", label: "Fields" },
  { path: "connect", label: "Connect" },
  { path: "webhook", label: "Webhook" },
  { path: "email", label: "Email" },
  { path: "api", label: "Pull API" },
  { path: "protection", label: "Protection" },
  { path: "settings", label: "Settings" },
] as const

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const url = new URL(request.url)
  if (url.pathname.replace(/\/$/, "") === `/forms/${params.formId}`) throw redirect(`/forms/${params.formId}/submissions`)
  const form = await requireForm(request, context.cloudflare.env, params.formId)
  return {
    form: {
      id: form.id,
      name: form.name,
      site_id: form.site_id,
      enabled: form.enabled,
      enforced: form.schema_enforced,
      webhook: form.webhook_enabled && Boolean(form.webhook_url),
      turnstile: form.turnstile_enabled,
    },
    endpoint: `${url.origin}/f/${form.id}`,
  }
}

/** The header only changes when another form is opened or a settings page of this form is saved. */
export function shouldRevalidate({ formAction, currentParams, nextParams, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (currentParams.formId !== nextParams.formId) return true
  if (nextUrl.pathname.replace(/\/$/, "") === `/forms/${nextParams.formId}`) return true
  if (formAction && /\/(settings|protection|fields|webhook|email)(\?.*)?$/.test(formAction)) return defaultShouldRevalidate
  return false
}

export default function FormLayout() {
  const { form, endpoint } = useLoaderData<typeof loader>()
  const { pathname } = useLocation()
  const sites = useRouteLoaderData<typeof dashboardLoader>("routes/dashboard")?.sites ?? []
  const site = sites.find((s) => s.id === form.site_id)
  const tab = TABS.find((t) => pathname.startsWith(`/forms/${form.id}/${t.path}`)) ?? TABS[0]

  return (
    <>
      <TopBar crumbs={[{ label: site?.name ?? "Website", to: `/sites/${form.site_id}` }, { label: form.name, to: `/forms/${form.id}/submissions` }, { label: tab.label }]} />
      <div className="border-b">
        <div className="w-full px-4 pt-5 md:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="truncate text-xl font-semibold tracking-tight">{form.name}</h1>
            {form.enabled ? (
              <Badge variant="success">Accepting submissions</Badge>
            ) : (
              <Badge variant="secondary" title="Switch it on under Settings">
                Switched off
              </Badge>
            )}
          </div>
          <div className="mt-1.5 flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
            <span className="shrink-0">Endpoint</span>
            <code className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{endpoint}</code>
            <CopyButton text={endpoint} label="Copy endpoint" />
          </div>
          <nav aria-label="Form" className="-mb-px mt-4 flex gap-1 overflow-x-auto [scrollbar-width:none]">
            {TABS.map((t) => (
              <NavLink
                key={t.path}
                to={`/forms/${form.id}/${t.path}`}
                prefetch="intent"
                className={({ isActive }) =>
                  cn(
                    "shrink-0 border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium whitespace-nowrap transition-colors",
                    isActive ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                  )
                }
              >
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </div>
      <Outlet />
    </>
  )
}

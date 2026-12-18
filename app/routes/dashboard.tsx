import { Outlet, useLoaderData, type ShouldRevalidateFunctionArgs } from "react-router"
import { ShieldAlert } from "lucide-react"
import type { Route } from "./+types/dashboard"
import { AppSidebar } from "~/components/app-sidebar"
import { NavigationProgress } from "~/components/navigation-progress"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar"
import { Toaster } from "~/components/ui/sonner"
import { requireAuth, securityWarnings } from "~/server/auth.server"
import { listForms } from "~/server/forms.server"
import { readSiteCookie } from "~/server/site-cookie.server"
import { listSites } from "~/server/sites.server"

export async function loader({ context, request }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [session, forms, sites] = await Promise.all([requireAuth(request, env), listForms(env), listSites(env)])
  return { forms, sites, siteCookie: readSiteCookie(request), username: session.username, warnings: securityWarnings(env) }
}

/**
 * The sidebar (websites, form list, user) only changes when a website or a form is created, renamed, moved,
 * switched on or off, or deleted.
 * React Router re-runs every parent loader on each navigation unless told otherwise, so this skips a
 * database round trip on ordinary clicks.
 */
export function shouldRevalidate({ formAction, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (!formAction) return false
  const path = formAction.split("?")[0].replace(/\/$/, "")
  // /sites (create), /sites/:id (create a form), /sites/:id/settings (rename, delete), form settings (rename, move, delete)
  if (/^\/sites(\/[^/]+(\/settings)?)?$/.test(path) || /^\/forms\/[^/]+\/settings$/.test(path)) return defaultShouldRevalidate
  return false
}

export default function Dashboard() {
  const { forms, sites, siteCookie, username, warnings } = useLoaderData<typeof loader>()
  return (
    <SidebarProvider>
      <NavigationProgress />
      <AppSidebar forms={forms} sites={sites} siteCookie={siteCookie} username={username} />
      <SidebarInset className="min-w-0">
        {warnings.length > 0 && (
          <Alert variant="destructive" className="mx-4 mt-4 w-auto md:mx-6">
            <ShieldAlert />
            <AlertTitle>Security recommendation</AlertTitle>
            <AlertDescription>{warnings.join(" ")}</AlertDescription>
          </Alert>
        )}
        <Outlet />
      </SidebarInset>
      <Toaster />
    </SidebarProvider>
  )
}

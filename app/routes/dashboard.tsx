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

export async function loader({ context, request }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [session, forms] = await Promise.all([requireAuth(request, env), listForms(env)])
  return { forms, username: session.username, warnings: securityWarnings(env) }
}

/**
 * The sidebar (form list, user) only changes when a form is created, renamed, switched on or off, or deleted.
 * React Router re-runs every parent loader on each navigation unless told otherwise, so this skips a
 * database round trip on ordinary clicks.
 */
export function shouldRevalidate({ formAction, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (!formAction) return false
  const path = formAction.split("?")[0].replace(/\/$/, "")
  if (path === "/forms" || /^\/forms\/[^/]+\/settings$/.test(path)) return defaultShouldRevalidate
  return false
}

export default function Dashboard() {
  const { forms, username, warnings } = useLoaderData<typeof loader>()
  return (
    <SidebarProvider>
      <NavigationProgress />
      <AppSidebar forms={forms} username={username} />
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

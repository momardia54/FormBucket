import { redirect } from "react-router"
import type { Route } from "./+types/to-site"
import { validateSite } from "~/lib/site-settings"
import { requireAuth } from "~/server/auth.server"
import { failed, formInput } from "~/server/dashboard.server"
import { currentSiteFromCookie } from "~/server/site-cookie.server"
import { createSite } from "~/server/sites.server"

/** The 0.4.0 addresses /forms and /email, and /sites itself, lead to the current website. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  await requireAuth(request, env)
  const site = await currentSiteFromCookie(request, env)
  if (!site) throw new Response("No website", { status: 404 })
  const path = new URL(request.url).pathname.replace(/\/$/, "")
  return redirect(path === "/email" ? `/sites/${site.id}/settings` : `/sites/${site.id}`)
}

/** POST /sites: create a website, then open it. */
export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  await requireAuth(request, env)
  const input = await formInput(request)
  if (input.intent !== "create") return failed("Unknown action")
  const result = validateSite({ name: input.name ?? "", domain: input.domain ?? "" })
  if (!result.ok) return failed("Some settings need fixing.", 400, result.errors)
  const id = await createSite(env, result.value.name, result.value.domain)
  return redirect(`/sites/${id}`)
}

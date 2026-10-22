// Resource route behind the "View all" panels on the analytics page.
import type { Route } from "./+types/form.analytics-breakdown"
import { requireForm } from "~/server/dashboard.server"
import { BREAKDOWN_KINDS, getBreakdownPage, parseRange, type BreakdownKind } from "~/server/analytics.server"

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const kind = params.kind as BreakdownKind
  if (!BREAKDOWN_KINDS.includes(kind)) throw new Response("Not found", { status: 404 })
  const form = await requireForm(request, env, params.formId)
  const url = new URL(request.url)
  return getBreakdownPage(env, form.id, parseRange(url.searchParams.get("range")), kind, url.searchParams.get("q") ?? "", Number(url.searchParams.get("offset") ?? 0) || 0)
}

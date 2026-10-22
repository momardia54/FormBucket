// Resource route behind the field insights sheet.
import type { Route } from "./+types/form.field-insights"
import { requireForm } from "~/server/dashboard.server"
import { getFieldInsights, parseRange } from "~/server/analytics.server"

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const range = parseRange(new URL(request.url).searchParams.get("range"))
  return { insights: await getFieldInsights(env, form, params.field, range) }
}

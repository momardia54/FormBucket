import { redirect } from "react-router"
import type { Route } from "./+types/legacy"

/** Dashboard addresses from before 0.4.0, sent to where the page lives now. */
export function loader({ request, params }: Route.LoaderArgs) {
  const path = new URL(request.url).pathname.replace(/\/$/, "")
  if (path === "/forms/keys") return redirect("/keys", 301)
  if (path === "/forms/blocked-ips") return redirect("/blocked-ips", 301)
  if (params.formId && path.endsWith("/integration")) return redirect(`/forms/${encodeURIComponent(params.formId)}/connect`, 301)
  return redirect("/forms")
}

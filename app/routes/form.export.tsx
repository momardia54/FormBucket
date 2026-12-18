// GET /forms/:id/export?format=csv|json — downloads every submission (up to MAX_ROWS), oldest first.
import type { Route } from "./+types/form.export"
import { columnOrder, csvLine } from "~/lib/csv"
import { requireForm } from "~/server/dashboard.server"
import { iterateSubmissions, publicSubmission, type Submission } from "~/server/submissions.server"

const MAX_ROWS = 100_000

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const format = new URL(request.url).searchParams.get("format") === "json" ? "json" : "csv"

  const rows: Submission[] = []
  for await (const chunk of iterateSubmissions(env, form.id, MAX_ROWS)) rows.push(...chunk)
  const filename = `${form.id}-${new Date().toISOString().slice(0, 10)}.${format}`
  const headers = { "content-disposition": `attachment; filename="${filename}"`, "cache-control": "no-store" }

  if (format === "json") {
    return new Response(JSON.stringify(rows.map(publicSubmission), null, 2), { headers: { ...headers, "content-type": "application/json; charset=utf-8" } })
  }

  const columns = columnOrder(
    form.fields.map((f) => f.name),
    rows.map((r) => r.data)
  )
  const lines = [csvLine(["id", "created_at", ...columns, "country", "device", "referrer"])]
  for (const r of rows) {
    const values = columns.map((c) => (Object.hasOwn(r.data, c) ? r.data[c] : undefined))
    lines.push(csvLine([r.id, new Date(r.created_at).toISOString(), ...values, r.meta.country, r.meta.device, r.meta.referrer]))
  }
  // The byte order mark makes Excel read the file as UTF-8.
  return new Response("\uFEFF" + lines.join("\r\n"), { headers: { ...headers, "content-type": "text/csv; charset=utf-8" } })
}

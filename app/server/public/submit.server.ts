// POST /f/:id — the form endpoint. The order of the checks matters: the cheapest refusals come first,
// and nothing is written for a request that is refused before the body is read (except one event).
import { deviceFromUserAgent } from "~/lib/device"
import { originAllowed } from "~/lib/origins"
import { validateSubmission, type FieldError } from "~/lib/schema"
import { getFormCached } from "../forms.server"
import { insertStatement, type Submission } from "../submissions.server"
import { attemptDelivery, deliveryInsert } from "../webhook.server"
import { attemptEmail, emailDeliveryInsert } from "../email.server"
import { parseBody } from "../body.server"
import { isBlocked, maybeAutoBlock } from "../blocks.server"
import { verifyTurnstile } from "../turnstile.server"
import { clientIp, json, newId } from "../util.server"
import { corsHeaders, fail, hostOf, requestOrigin, succeed } from "./respond.server"
import { country, eventStatement, identities } from "./events.server"

export const TURNSTILE_FIELD = "cf-turnstile-response"

export async function handleSubmit(request: Request, env: Env, ctx: ExecutionContext, formId: string): Promise<Response> {
  const origin = requestOrigin(request)

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin, await getFormCached(env, formId)) })
  if (request.method !== "POST") {
    return json({ ok: false, error: "Method not allowed. POST your data to this URL." }, { status: 405, headers: corsHeaders(origin, null) })
  }

  // Blocked addresses are refused before anything else and without touching the database:
  // the list is held in memory, so a flood from a blocked address costs nothing.
  const address = clientIp(request)
  if (await isBlocked(env, address)) return fail(request, corsHeaders(origin, null), 403, "Submissions from your address are blocked.")

  const form = await getFormCached(env, formId)
  const cors = corsHeaders(origin, form)
  if (!form) return fail(request, cors, 404, "This form does not exist.")

  const ids = await identities(request, env)

  // One read answers both limits: the form-wide backstop (bounds how many rows a flood can write, even when
  // every request looks like a new visitor) and the per-visitor limit.
  let recentMine = 0
  if (form.global_limit_per_min > 0 || form.rate_limit_per_min > 0) {
    const recent = await env.DB.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(ip_hash = ?), 0) AS mine FROM events
       WHERE form_id = ? AND created_at > ? AND type IN ('submit', 'reject', 'spam', 'blocked')`
    )
      .bind(ids.ip, form.id, Date.now() - 60_000)
      .first<{ total: number; mine: number }>()
    recentMine = recent?.mine ?? 0
    if (form.global_limit_per_min > 0 && (recent?.total ?? 0) >= form.global_limit_per_min) {
      cors.set("retry-after", "30")
      return fail(request, cors, 429, "This form is receiving too many submissions right now. Please try again in a moment.")
    }
  }

  const blocked = (reason: string) => ctx.waitUntil(eventStatement(env, form.id, "blocked", request, ids, { reason }).run())

  if (!form.enabled) {
    blocked("form_disabled")
    return fail(request, cors, 403, "This form is not accepting submissions.")
  }
  if (!originAllowed(origin, form.allowed_origins)) {
    blocked("origin_not_allowed")
    return fail(request, cors, 403, "Submissions from this website are not allowed.")
  }
  if (form.rate_limit_per_min > 0 && recentMine >= form.rate_limit_per_min) {
    // Log only the first overflow of the window so a flood cannot flood our own table.
    if (recentMine === form.rate_limit_per_min) blocked("rate_limited")
    cors.set("retry-after", "60")
    return fail(request, cors, 429, "Too many submissions. Please try again in a minute.")
  }

  const body = await parseBody(request)
  if (!body.ok) return fail(request, cors, body.status, body.message)

  // The Turnstile widget adds this field. It is never part of the stored data.
  const turnstileToken = body.data[TURNSTILE_FIELD]
  delete body.data[TURNSTILE_FIELD]

  // Honeypot: bots fill hidden fields. Pretend it worked and store nothing. The event is written before
  // responding (not in the background) so the automatic-block count below can see it.
  const trap = form.honeypot_field ? body.data[form.honeypot_field] : undefined
  if (trap !== undefined && String(trap).trim() !== "") {
    await eventStatement(env, form.id, "spam", request, ids, { reason: "honeypot" }).run()
    await maybeAutoBlock(env, form, "honeypot", address, ids.ip)
    return succeed(request, cors, form, null)
  }

  if (form.turnstile_enabled && form.turnstile_secret) {
    const check = await verifyTurnstile(form.turnstile_secret, turnstileToken)
    if (!check.ok && check.reason === "invalid") {
      await eventStatement(env, form.id, "blocked", request, ids, { reason: "turnstile_failed" }).run()
      await maybeAutoBlock(env, form, "turnstile", address, ids.ip)
      return fail(request, cors, 403, "The verification failed. Please reload the page and try again.")
    }
    if (!check.ok) {
      // Our secret is wrong or Cloudflare is unreachable: not the visitor's fault, so never counted against them.
      blocked(check.reason === "misconfigured" ? "turnstile_misconfigured" : "turnstile_unavailable")
      return fail(request, cors, 503, "Verification is unavailable right now. Please try again shortly.")
    }
  }

  // Without enforcement the schema is only documentation: everything is accepted.
  const result = validateSubmission(form.schema_enforced ? form.fields : [], form.unknown_fields, body.data)
  const errors: FieldError[] = result.ok ? [] : [...result.errors]
  for (const name of body.fileFields) {
    errors.push({ field: name, code: "file_not_supported", message: `File uploads are not supported (${name})` })
  }
  if (!result.ok || errors.length > 0) {
    ctx.waitUntil(eventStatement(env, form.id, "reject", request, ids, errors).run())
    return fail(request, cors, 422, "Some fields are missing or invalid.", errors)
  }

  const submission: Submission = {
    seq: 0,
    id: newId("sub"),
    form_id: form.id,
    data: result.data,
    meta: { country: country(request), device: deviceFromUserAgent(request.headers.get("user-agent")), referrer: hostOf(origin) },
    created_at: Date.now(),
  }
  const [inserted] = await env.DB.batch([insertStatement(env, submission), eventStatement(env, form.id, "submit", request, ids)])
  submission.seq = (inserted.results[0] as { seq: number }).seq

  // The delivery rows are written before answering so a crash cannot lose them (one batch when both apply).
  // The HTTP call and the mail run after the response; the cron trigger retries failures.
  const webhook = form.webhook_enabled && form.webhook_url ? deliveryInsert(env, form, submission) : null
  const email = form.email_enabled && form.email_to.length > 0 ? emailDeliveryInsert(env, form, submission, new URL(request.url).origin) : null
  const pending = [webhook, email].filter((d) => d !== null)
  if (pending.length === 1) await pending[0].stmt.run()
  else if (pending.length > 1) await env.DB.batch(pending.map((d) => d.stmt))
  if (webhook) ctx.waitUntil(attemptDelivery(env, webhook.id))
  if (email) ctx.waitUntil(attemptEmail(env, email.id))

  return succeed(request, cors, form, submission.id)
}

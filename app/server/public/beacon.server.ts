// POST /f/:id/view and /f/:id/start (sent by the tracking script) and GET /f/:id/track.js.
import { deviceFromUserAgent } from "~/lib/device"
import { originAllowed } from "~/lib/origins"
import { getFormCached } from "../forms.server"
import { isBlocked } from "../blocks.server"
import { clientIp } from "../util.server"
import { corsHeaders, requestOrigin } from "./respond.server"
import { eventStatement, identities, type Identities } from "./events.server"

export const BEACON_LIMIT_PER_MIN = 300
const DEDUPE_MS = 30 * 60_000
const lastDropNote = new Map<string, number>() // per instance: at most one marker check per form per minute

async function noteDroppedViews(env: Env, formId: string, request: Request, ids: Identities) {
  const now = Date.now()
  if (now - (lastDropNote.get(formId) ?? 0) < 60_000) return
  lastDropNote.set(formId, now)
  const marker = await env.DB.prepare(
    "SELECT 1 FROM events WHERE form_id = ? AND type = 'blocked' AND created_at > ? AND json_extract(detail, '$.reason') = 'views_capped' LIMIT 1"
  )
    .bind(formId, now - 60_000)
    .first()
  if (!marker) await eventStatement(env, formId, "blocked", request, ids, { reason: "views_capped" }).run()
}

/** Always answers 204: a beacon never explains why it was ignored. */
export async function handleBeacon(request: Request, env: Env, ctx: ExecutionContext, formId: string, type: "view" | "start"): Promise<Response> {
  const form = await getFormCached(env, formId)
  const origin = requestOrigin(request)
  const done = () => new Response(null, { status: 204, headers: corsHeaders(origin, form) })
  if (request.method !== "POST" || !form || !originAllowed(origin, form.allowed_origins)) return done()

  // A real browser always sends Origin (or at least Referer) with a beacon. curl and most scripts do not,
  // and they rarely pretend to be a browser, so these checks stop most view spam before the database.
  if (!origin) return done()
  if (deviceFromUserAgent(request.headers.get("user-agent")) === "bot") return done()
  if (await isBlocked(env, clientIp(request))) return done()

  // Form-wide backstop: an attacker cannot grow the events table without limit.
  const recent = await env.DB.prepare("SELECT COUNT(*) AS c FROM events WHERE form_id = ? AND type IN ('view', 'start') AND created_at > ?")
    .bind(form.id, Date.now() - 60_000)
    .first<{ c: number }>()
  const ids = await identities(request, env)
  if ((recent?.c ?? 0) >= BEACON_LIMIT_PER_MIN) {
    // Real views are being dropped: leave one marker per minute so Analytics can say the numbers are low.
    ctx.waitUntil(noteDroppedViews(env, form.id, request, ids))
    return done()
  }

  // One view / start per IP per 30 minutes. The IP-only hash means a new User-Agent is not a new view.
  const seen = await env.DB.prepare("SELECT 1 FROM events WHERE form_id = ? AND type = ? AND ip_hash = ? AND created_at > ? LIMIT 1")
    .bind(form.id, type, ids.ip, Date.now() - DEDUPE_MS)
    .first()
  if (!seen) ctx.waitUntil(eventStatement(env, form.id, type, request, ids).run())
  return done()
}

export function trackerScript(request: Request, formId: string): Response {
  const base = new URL(request.url).origin
  const js = `(function(){var B=${JSON.stringify(base)},I=${JSON.stringify(formId)},sent={};
function ping(t){if(sent[t])return;sent[t]=1;try{var u=B+"/f/"+encodeURIComponent(I)+"/"+t;if(navigator.sendBeacon)navigator.sendBeacon(u,"");else fetch(u,{method:"POST",mode:"no-cors",keepalive:true})}catch(e){}}
function mine(f){return f&&(f.hasAttribute("data-formbucket")||(f.action||"").indexOf("/f/"+I)>-1)}
ping("view");
document.addEventListener("focusin",function(e){var f=e.target&&e.target.closest&&e.target.closest("form");if(mine(f))ping("start")});
})();`
  return new Response(js, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  })
}

// Work done by the cron trigger (every minute).
import { processDueDeliveries } from "./webhook.server"
import { processDueEmails } from "./email.server"
import { pruneExpiredBlocks } from "./blocks.server"

const DAY = 86_400_000
export const EVENT_RETENTION_DAYS = 180
export const DELIVERY_RETENTION_DAYS = 60
/** Per form and per run, so one huge backlog cannot exceed the Worker's time budget. */
const RETENTION_BATCH = 5000

export async function runScheduled(env: Env, ctx: ExecutionContext, now = new Date()) {
  ctx.waitUntil(processDueDeliveries(env))
  ctx.waitUntil(processDueEmails(env))
  // Housekeeping once an hour.
  if (now.getUTCMinutes() === 0) {
    ctx.waitUntil(pruneOldData(env))
    ctx.waitUntil(pruneExpiredBlocks(env))
    ctx.waitUntil(applyRetention(env))
  }
}

export async function pruneOldData(env: Env): Promise<void> {
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare("DELETE FROM events WHERE created_at < ?").bind(now - EVENT_RETENTION_DAYS * DAY),
    env.DB.prepare("DELETE FROM login_attempts WHERE created_at < ?").bind(now - DAY),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    env.DB.prepare("DELETE FROM webhook_deliveries WHERE status != 'pending' AND created_at < ?").bind(now - DELIVERY_RETENTION_DAYS * DAY),
    env.DB.prepare("DELETE FROM email_deliveries WHERE status != 'pending' AND created_at < ?").bind(now - DELIVERY_RETENTION_DAYS * DAY),
  ])
}

/** Deletes submissions older than each form's retention setting. Returns how many were deleted. */
export async function applyRetention(env: Env): Promise<number> {
  const forms = await env.DB.prepare("SELECT id, retention_days FROM forms WHERE retention_days > 0").all<{ id: string; retention_days: number }>()
  if (forms.results.length === 0) return 0
  const now = Date.now()
  const res = await env.DB.batch(
    forms.results.map((f) =>
      env.DB.prepare(
        "DELETE FROM submissions WHERE seq IN (SELECT seq FROM submissions WHERE form_id = ? AND created_at < ? ORDER BY seq LIMIT ?)"
      ).bind(f.id, now - f.retention_days * DAY, RETENTION_BATCH)
    )
  )
  return res.reduce((n, r) => n + r.meta.changes, 0)
}

// Websites: a name, an optional domain and one mail server. All site SQL lives here.
import type { EmailSettingsValue } from "~/lib/email-config"
import { slugify } from "../lib/form-settings"
import { uniqueSlug, type SiteValue } from "../lib/site-settings"

/** A website as the dashboard sees it. The mail password never leaves the server. */
export type Site = { id: string; name: string; domain: string; created_at: number; updated_at: number }
export type SiteWithCount = Site & { forms: number }
export type SiteEmailSettings = Omit<EmailSettingsValue, "password"> & { has_password: boolean; updated_at: number }
/** Server-only: includes the password. */
export type StoredSiteEmail = Omit<EmailSettingsValue, "password"> & { password: string }

export const DEFAULT_SITE_ID = "default"

export async function listSites(env: Env): Promise<SiteWithCount[]> {
  const res = await env.DB.prepare(
    `SELECT s.id, s.name, s.domain, s.created_at, s.updated_at, (SELECT COUNT(*) FROM forms f WHERE f.site_id = s.id) AS forms
     FROM sites s ORDER BY s.created_at ASC, s.id ASC`
  ).all<SiteWithCount>()
  return res.results
}

export async function getSite(env: Env, id: string): Promise<Site | null> {
  return env.DB.prepare("SELECT id, name, domain, created_at, updated_at FROM sites WHERE id = ?").bind(id).first<Site>()
}

/** Returns the new id (slug of the name, with -2, -3... when taken). */
export async function createSite(env: Env, name: string, domain: string): Promise<string> {
  const base = slugify(name)
  for (let attempt = 0; attempt < 5; attempt++) {
    const rows = await env.DB.prepare("SELECT id FROM sites WHERE id = ?1 OR id LIKE ?1 || '-%'").bind(base || "website").all<{ id: string }>()
    const id = uniqueSlug(base, new Set(rows.results.map((r) => r.id)))
    const now = Date.now()
    // OR IGNORE: if a parallel request took the id, look again.
    const res = await env.DB.prepare("INSERT OR IGNORE INTO sites (id, name, domain, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, name, domain, now, now).run()
    if (res.meta.changes > 0) return id
  }
  throw new Error("Could not pick a free website id")
}

export async function updateSite(env: Env, id: string, s: SiteValue): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE sites SET name = ?, domain = ?, updated_at = ? WHERE id = ?").bind(s.name, s.domain, Date.now(), id).run()
  return res.meta.changes > 0
}

export type DeleteSiteResult = "deleted" | "has_forms" | "last_site" | "not_found"

/** Refused while the site holds forms and for the last site. The delete itself re-checks both in SQL. */
export async function deleteSite(env: Env, id: string): Promise<DeleteSiteResult> {
  const info = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM sites) AS sites, (SELECT COUNT(*) FROM sites WHERE id = ?1) AS found, (SELECT COUNT(*) FROM forms WHERE site_id = ?1) AS forms"
  )
    .bind(id)
    .first<{ sites: number; found: number; forms: number }>()
  if (!info || info.found === 0) return "not_found"
  if (info.forms > 0) return "has_forms"
  if (info.sites <= 1) return "last_site"
  const res = await env.DB.prepare(
    "DELETE FROM sites WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM forms WHERE site_id = ?1) AND (SELECT COUNT(*) FROM sites) > 1"
  )
    .bind(id)
    .run()
  return res.meta.changes > 0 ? "deleted" : "has_forms"
}

const EMAIL_COLUMNS =
  "smtp_host AS host, smtp_port AS port, smtp_security AS security, smtp_username AS username, smtp_password AS password, from_address, from_name, updated_at"

/** Server-side read including the password; used for sending. Null when the site does not exist. */
export async function loadSiteEmail(env: Env, siteId: string): Promise<(StoredSiteEmail & { updated_at: number }) | null> {
  return env.DB.prepare(`SELECT ${EMAIL_COLUMNS} FROM sites WHERE id = ?`).bind(siteId).first()
}

/** For the dashboard: only whether a password is stored. */
export async function getSiteEmailSettings(env: Env, siteId: string): Promise<SiteEmailSettings | null> {
  const row = await loadSiteEmail(env, siteId)
  if (!row) return null
  const { password, ...rest } = row
  return { ...rest, has_password: password !== "" }
}

/** A blank password keeps the stored one. */
export async function saveSiteEmailSettings(env: Env, siteId: string, s: EmailSettingsValue): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE sites SET smtp_host = ?, smtp_port = ?, smtp_security = ?, smtp_username = ?,
       smtp_password = CASE WHEN ? = '' THEN smtp_password ELSE ? END, from_address = ?, from_name = ?, updated_at = ? WHERE id = ?`
  )
    .bind(s.host, s.port, s.security, s.username, s.password, s.password, s.from_address, s.from_name, Date.now(), siteId)
    .run()
  return res.meta.changes > 0
}

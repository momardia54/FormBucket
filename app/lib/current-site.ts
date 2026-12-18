// Which website the dashboard is "in". Pure, so the sidebar and the tests share it.
type SiteRef = { id: string }
type FormRef = { id: string; site_id: string }

/**
 * A form page belongs to its form's website, a website page to its own id. Anywhere else (API keys,
 * Blocked IPs) the last website visited applies, then the cookie, then the first website. Ids that
 * no longer exist are skipped.
 */
export function resolveCurrentSite<S extends SiteRef>(
  sites: S[],
  forms: FormRef[],
  where: { formId?: string; siteId?: string; last?: string | null; cookie?: string | null }
): S | null {
  const find = (id: string | null | undefined) => (id ? (sites.find((s) => s.id === id) ?? null) : null)
  const formSite = where.formId ? forms.find((f) => f.id === where.formId)?.site_id : undefined
  return find(formSite) ?? find(where.siteId) ?? find(where.last) ?? find(where.cookie) ?? sites[0] ?? null
}

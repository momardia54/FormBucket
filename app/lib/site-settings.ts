// Website name and domain validation. Pure.
import type { Validated } from "./email-config"

export type SiteInput = { name: string; domain: string }
export type SiteValue = { name: string; domain: string }

const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export function validateSite(input: SiteInput): Validated<SiteValue> {
  const errors: Record<string, string> = {}
  const name = input.name.replace(/\s+/g, " ").trim()
  const domain = input.domain.trim().toLowerCase()
  if (!name) errors.name = "Give the website a name"
  else if (name.length > 80) errors.name = "At most 80 characters"
  if (domain && (domain.length > 253 || !DOMAIN.test(domain))) errors.domain = "Enter only the domain, for example example.com (no https:// or path)"
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { name, domain } }
}

/** First free id for `base`: base, base-2, base-3... `taken` is checked in memory. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  const root = base || "website"
  if (!taken.has(root)) return root
  for (let n = 2; ; n++) {
    const candidate = `${root.slice(0, 44)}-${n}`
    if (!taken.has(candidate)) return candidate
  }
}

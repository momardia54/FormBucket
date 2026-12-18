// Which submission fields go into a webhook or an email. Pure, shared by the server and the dashboard.
import type { FieldDef } from "./schema"
import type { Validated } from "./email-config"

/**
 * Submission details (not form fields) live in the same stored list as reserved entries: "meta:" + name.
 * A field name must start with a letter and may not contain ":" (FIELD_NAME_RE), so these can never clash.
 */
export const DETAIL_PREFIX = "meta:"
export const DETAIL_NAMES = ["time", "country", "device", "referrer"] as const
export type DetailName = (typeof DETAIL_NAMES)[number]
export const detailKey = (name: DetailName) => `${DETAIL_PREFIX}${name}`
export const isDetailKey = (key: string) => (DETAIL_NAMES as readonly string[]).some((n) => key === detailKey(n as DetailName))

/** The details a selection includes. Null selection = all of them. */
export function selectedDetails(selection: string[] | null): DetailName[] {
  return DETAIL_NAMES.filter((n) => !selection || selection.includes(detailKey(n)))
}

/** The submission meta (country, device, referrer) reduced to the ticked details. Null = unchanged. */
export function pickMeta<T extends { country?: unknown; device?: unknown; referrer?: unknown }>(meta: T, selection: string[] | null): Partial<T> {
  if (!selection) return meta
  const out: Partial<T> = {}
  for (const n of ["country", "device", "referrer"] as const) if (selection.includes(detailKey(n)) && n in meta) out[n] = meta[n]
  return out
}

/** Stored as "" (all fields) or a JSON array of names. Anything unreadable means all fields. */
export function parseSelection(raw: string | null | undefined): string[] | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string") ? v : null
  } catch {
    return null
  }
}

export const serializeSelection = (selection: string[] | null): string => (selection && selection.length > 0 ? JSON.stringify(selection) : "")

/** Keeps only the selected field names (detail entries never match data keys), in the submission's own order. Null = everything. */
export function pickFields(data: Record<string, unknown>, selection: string[] | null): Record<string, unknown> {
  if (!selection) return data
  const wanted = new Set(selection.filter((k) => !isDetailKey(k)))
  const out: Record<string, unknown> = Object.create(null)
  for (const [k, v] of Object.entries(data)) if (wanted.has(k)) out[k] = v
  return out
}

/** The selection that actually applies: only with an enforced schema, and only names still in it. */
export function effectiveSelection(form: { schema_enforced: boolean; fields: Pick<FieldDef, "name">[] }, selection: string[] | null): string[] | null {
  if (!selection || selection.length === 0 || !form.schema_enforced || form.fields.length === 0) return null
  const known = new Set(form.fields.map((f) => f.name))
  const kept = selection.filter((n) => known.has(n) || isDetailKey(n))
  return kept.length > 0 ? kept : null
}

/** `raw` is the list the dashboard sent. Empty means "all fields" (null). */
export function validateSelection(raw: string[], fieldNames: string[]): Validated<string[] | null> {
  const picked = [...new Set(raw.map((s) => s.trim()).filter(Boolean))]
  if (picked.length === 0) return { ok: true, value: null }
  const known = new Set(fieldNames)
  const unknown = picked.find((n) => !known.has(n) && !isDetailKey(n))
  if (unknown) return { ok: false, errors: { fields: `"${unknown.slice(0, 60)}" is not a field of this form` } }
  return { ok: true, value: picked }
}

// Which submission fields go into a webhook or an email. Pure, shared by the server and the dashboard.
import type { FieldDef } from "./schema"
import type { Validated } from "./email-config"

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

/** Keeps only the selected keys, in the submission's own order. Null = everything. */
export function pickFields(data: Record<string, unknown>, selection: string[] | null): Record<string, unknown> {
  if (!selection) return data
  const wanted = new Set(selection)
  const out: Record<string, unknown> = Object.create(null)
  for (const [k, v] of Object.entries(data)) if (wanted.has(k)) out[k] = v
  return out
}

/** The selection that actually applies: only with an enforced schema, and only names still in it. */
export function effectiveSelection(form: { schema_enforced: boolean; fields: Pick<FieldDef, "name">[] }, selection: string[] | null): string[] | null {
  if (!selection || selection.length === 0 || !form.schema_enforced || form.fields.length === 0) return null
  const known = new Set(form.fields.map((f) => f.name))
  const kept = selection.filter((n) => known.has(n))
  return kept.length > 0 ? kept : null
}

/** `raw` is the list the dashboard sent. Empty means "all fields" (null). */
export function validateSelection(raw: string[], fieldNames: string[]): Validated<string[] | null> {
  const picked = [...new Set(raw.map((s) => s.trim()).filter(Boolean))]
  if (picked.length === 0) return { ok: true, value: null }
  const known = new Set(fieldNames)
  const unknown = picked.find((n) => !known.has(n))
  if (unknown) return { ok: false, errors: { fields: `"${unknown.slice(0, 60)}" is not a field of this form` } }
  return { ok: true, value: picked }
}

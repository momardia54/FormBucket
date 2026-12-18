// Helpers shared by the dashboard routes.
import { data } from "react-router"
import { requireAuth } from "./auth.server"
import { validateSelection } from "../lib/field-selection"
import type { Validated } from "../lib/email-config"
import { getForm, type FormConfig } from "./forms.server"

/**
 * Session check and form lookup in parallel: two D1 round trips at the same time instead of one after the
 * other. Nothing is returned unless the session is valid. Throws a 404 when the form does not exist.
 */
export async function requireForm(request: Request, env: Env, formId: string): Promise<FormConfig> {
  const [, form] = await Promise.all([requireAuth(request, env), getForm(env, formId)])
  if (!form) throw new Response("Form not found", { status: 404 })
  return form
}

/** Form fields as a plain object of strings. */
export async function formInput(request: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = Object.create(null)
  for (const [k, v] of await request.formData()) if (typeof v === "string") out[k] = v
  return out
}

/** The result every dashboard action returns, so pages can show a toast or inline errors the same way. */
export type ActionResult = { ok: true; message?: string; [key: string]: unknown } | { ok: false; error: string; errors?: Record<string, string> }

export const ok = (message?: string, extra: Record<string, unknown> = {}) => ({ ok: true as const, message, ...extra })
export const failed = (error: string, status = 400, errors?: Record<string, string>) => data({ ok: false as const, error, errors }, { status })

/**
 * The "Fields to include" choice of a webhook or email save. Without enforced fields the dashboard offers no
 * choice, so the stored one (`current`) is kept. "Only these" needs at least one field.
 */
export function fieldsFromInput(input: Record<string, string>, form: FormConfig, current: string[] | null): Validated<string[] | null> {
  if (!form.schema_enforced || form.fields.length === 0 || input.fields_mode === undefined) return { ok: true, value: current }
  if (input.fields_mode !== "only") return { ok: true, value: null }
  let list: unknown = []
  try {
    list = JSON.parse(input.fields ?? "[]")
  } catch {
    // treated as empty below
  }
  const names = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []
  if (names.length === 0) return { ok: false, errors: { fields: "Tick at least one field, or choose All fields." } }
  return validateSelection(names, form.fields.map((f) => f.name))
}

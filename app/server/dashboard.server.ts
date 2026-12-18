// Helpers shared by the dashboard routes.
import { data } from "react-router"
import { requireAuth } from "./auth.server"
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

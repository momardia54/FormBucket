import { createRequestHandler } from "react-router"
import { handleApi } from "../app/server/api.server"
import { handleSubmit } from "../app/server/public/submit.server"
import { handleBeacon, trackerScript } from "../app/server/public/beacon.server"
import { runScheduled } from "../app/server/cron.server"
import { withDashboardHeaders } from "../app/server/headers.server"
import { initRequestCache } from "../app/server/request-cache.server"
import { ensureMigrated, migrationFailureResponse, type Migration } from "../app/server/migrate.server"

// Migration files are bundled so the Worker can bring an older database up to date by itself.
const migrations: Migration[] = Object.entries(
  import.meta.glob("../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>
).map(([path, sql]) => ({ name: path.split("/").pop()!, sql }))

declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      env: Env
      ctx: ExecutionContext
      /** Per-request CSP nonce for inline scripts. */
      nonce: string
    }
  }
}

const requestHandler = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE)

/** Public routes. Everything else is the dashboard. `/api/forms/:id/submissions` is the FormZero-compatible alias. */
const SUBMIT = /^\/(?:f|api\/forms)\/([^/]+?)(?:\/submissions)?\/?$/
const BEACON = /^\/f\/([^/]+)\/(view|start)$/
const TRACKER = /^\/f\/([^/]+)\/track\.js$/

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname

    try {
      await ensureMigrated(env.DB, migrations)
    } catch (error) {
      return migrationFailureResponse(request, error)
    }

    let m: RegExpMatchArray | null
    if ((m = path.match(SUBMIT))) {
      const id = decode(m[1])
      if (id !== null) return handleSubmit(request, env, ctx, id)
    }
    if ((m = path.match(BEACON))) {
      const id = decode(m[1])
      if (id !== null) return handleBeacon(request, env, ctx, id, m[2] as "view" | "start")
    }
    if ((m = path.match(TRACKER))) {
      const id = decode(m[1])
      if (id !== null) return trackerScript(request, id)
    }
    if (path === "/api/v1" || path.startsWith("/api/v1/")) return handleApi(request, env, ctx)

    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    // A per-request copy of env: it is the key of the request-scoped cache (see request-cache.server.ts).
    const requestEnv = { ...env } as Env
    initRequestCache(requestEnv, request)
    const response = await requestHandler(request, { cloudflare: { env: requestEnv, ctx, nonce } })
    return withDashboardHeaders(response, request)
  },

  async scheduled(_controller, env, ctx) {
    await runScheduled(env, ctx)
  },
} satisfies ExportedHandler<Env>

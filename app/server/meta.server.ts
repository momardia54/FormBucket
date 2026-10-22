// Facts about this install, shown in Settings.

export type InstallInfo = { installId: string | null; schemaVersion: string | null; appVersion: string }

declare const __APP_VERSION__: string

export async function installInfo(env: Env): Promise<InstallInfo> {
  const [meta, migration] = await env.DB.batch([
    env.DB.prepare("SELECT value FROM app_meta WHERE key = 'install_id'"),
    env.DB.prepare("SELECT name FROM d1_migrations ORDER BY name DESC LIMIT 1"),
  ])
  const name = (migration.results[0] as { name: string } | undefined)?.name ?? null
  return {
    installId: (meta.results[0] as { value: string } | undefined)?.value ?? null,
    schemaVersion: name ? name.replace(/\.sql$/, "") : null,
    appVersion: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
  }
}

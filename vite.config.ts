import { readFileSync } from "node:fs"
import { reactRouter } from "@react-router/dev/vite"
import { cloudflare } from "@cloudflare/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"
import tsconfigPaths from "vite-tsconfig-paths"

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"))

// The end-to-end tests run against their own throwaway local database.
const persistDir = process.env.FORMBUCKET_PERSIST_DIR

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" }, persistState: persistDir ? { path: persistDir } : true }),
    tailwindcss(),
    reactRouter(),
    tsconfigPaths(),
  ],
})

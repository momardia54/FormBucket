// The guides are read on GitHub and copied into the documentation site, so their relative links and anchors must
// resolve. This replaces a docs build in this repository.
import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const root = path.join(import.meta.dirname, "..")
const files = ["README.md", "CHANGELOG.md", "Roadmap.md", "CONTRIBUTING.md", "SECURITY.md", ...fs.readdirSync(path.join(root, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)]

/** Heading anchors the way GitHub creates them. */
function anchors(markdown: string): Set<string> {
  const out = new Set<string>()
  const seen = new Map<string, number>()
  const text = markdown.replace(/^```[\s\S]*?^```/gm, "")
  for (const [, heading] of text.matchAll(/^#{1,6} (.+)$/gm)) {
    const base = heading
      .replace(/`/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .replace(/ /g, "-")
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    out.add(n ? `${base}-${n}` : base)
  }
  return out
}

test("relative links and anchors in the documentation resolve", () => {
  const problems: string[] = []
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8").replace(/^```[\s\S]*?^```/gm, "")
    for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/i.test(href)) continue
      const [target, anchor] = href.split("#")
      const resolved = target ? path.join(path.dirname(path.join(root, file)), target) : path.join(root, file)
      if (!fs.existsSync(resolved)) {
        problems.push(`${file}: ${href} (missing file)`)
        continue
      }
      if (anchor && resolved.endsWith(".md") && !anchors(fs.readFileSync(resolved, "utf8")).has(anchor)) problems.push(`${file}: ${href} (missing anchor)`)
    }
  }
  assert.deepEqual(problems, [])
})

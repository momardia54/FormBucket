---
title: Development
description: Run FormBucket locally, run the tests, and find your way around the code.
sidebar:
  order: 4
---

```bash
cp .dev.vars.example .dev.vars      # set ADMIN_USERNAME / ADMIN_PASSWORD
npm install
npm run dev                         # applies migrations to a local D1, starts Vite on :5173
npm run check                       # typecheck and unit tests
npm run test:e2e                    # builds, runs the Worker locally and drives it over HTTP
npm run build && npm run preview    # production build against local D1
```

Use Node 22. The end-to-end tests use their own throwaway credentials and a temporary database, so they never touch your `.dev.vars` or local data. GitHub Actions runs the typecheck, the unit tests, the end-to-end tests, `npm audit` and the docs build on every push and pull request to `develop` and `main`.

| Path | Contents |
|---|---|
| `workers/app.ts` | Worker entry: runs pending migrations, routes the public endpoints, `/api/v1` and the dashboard, and the cron trigger. |
| `app/server/public/` | The public endpoints: `submit` (`POST /f/:id`), `beacon` (views, starts and the tracking script), `events` (analytics rows and visitor hashes), `respond` (CORS, JSON or HTML answers). |
| `app/server/` | Everything else that runs only on the server. One file per area, and the only place SQL is written: `forms`, `submissions`, `keys`, `consumers`, `blocks`, `webhook`, `analytics`, `auth` (login and sessions), `api` (the pull API router), `cron`, `migrate`, `meta` (install info), `dashboard` (helpers for routes), `headers` (CSP), `body` (capped body parsing), `turnstile`, `request-cache`. |
| `app/lib/` | Pure code shared by the server and the browser, unit-tested: `schema` (field validation), `form-settings` (settings validation), `origins`, `webhook-config`, `csv`, `ip`, `device`, `labels` (every user-facing name for a stored code), `api-keys`, `worker-name`. |
| `app/routes/` | Dashboard pages. `dashboard.tsx` is the sidebar layout, `form.tsx` the form header and tabs, `form.<tab>.tsx` one file per tab. Routes read and write through `app/server/` and contain no SQL. |
| `app/components/` | Shared pieces (page header, save bar, sheets, code blocks) and `ui/` (shadcn/ui). |
| `migrations/` | D1 migrations, applied in order. |
| `scripts/` | Build helpers: `set-database-suffix.mjs` (the optional `DB_SUFFIX` variable). |
| `tests/` | Unit tests (`npm test`) and `tests/e2e/` (`npm run test:e2e`). |
| `CHANGELOG.md` | What changed in each version. |

To exercise the cron locally, request `/cdn-cgi/handler/scheduled` on the dev server.

## Documentation is part of the change

When you add or change a feature, update its page in the same commit: the pages live in `website/src/content/docs/`, one per topic, and the sidebar builds itself. Add a line to `CHANGELOG.md` too. The docs build fails on broken internal links, so renaming a heading you link to is caught immediately. How to run, edit and deploy the docs site: [Documentation site](/more/docs-site/).

| You changed | Update |
|---|---|
| A setting, endpoint or behaviour | The matching page under **Guides** or **Reference**. |
| Something that can go wrong | [Troubleshooting](/more/troubleshooting/). |
| The database schema | A new migration, the migrations table in [Architecture](/more/architecture/), and the changelog. |
| Anything a user must do when upgrading | The "Upgrading" notes in the changelog. |

## Branches and releases

| Branch | Purpose | Rule |
|---|---|---|
| **`main`** (GitHub default) | What people install, and where stable releases come from. | Should always work. It only changes when `develop` is merged into it after testing and approval. |
| **`develop`** | Where all day-to-day work is pushed. | Can be a bit rough, but it should build and pass the tests. |
| Feature branches (optional) | Bigger or riskier work. | Branch from `develop`, merge back into `develop`. |

The **Deploy to Cloudflare** button installs from the default branch, so `main` needs to stay stable. Don't push to `main` directly, apart from maybe a typo fix.

### Day to day

1. Work and push on `develop`.
2. Test it: `npm run check`, `npm run test:e2e`, build the docs and try out the behaviour you changed in a browser (see [Documentation is part of the change](#documentation-is-part-of-the-change)).
3. When it is approved, merge `develop` into `main` (a merge commit or fast-forward, **not a squash**, so the two branches keep the same history).
4. After a hotfix that landed on `main`, merge `main` back into `develop`.

### Version tags

- **Beta** builds are tagged from `develop` with a SemVer pre-release label, for example `v0.4.0-beta.1`, `v0.4.0-beta.2`. They sort before the real `v0.4.0`. Publish them as GitHub **pre-releases**.
- **Stable** releases are tagged from `main` after the merge: `v0.4.0`. Bump `package.json` (root and `website/`) and add the section to `CHANGELOG.md` when you cut the stable release; beta tags carry their label in the tag only.
- Don't move or reuse a tag. If something is wrong, release the next number. What the numbers mean is explained in the [changelog](/more/changelog/) and follows [Semantic Versioning](https://semver.org).

The docs site and the app are deployed separately; connect the app's Workers Builds project to `main` as its production branch. Builds of `develop` are previews, so you get a preview address to try before merging. See [Documentation site](/more/docs-site/).


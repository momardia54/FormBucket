# Changelog

All notable changes to FormBucket. Newest first. Each version lists what was added, what changed, what was fixed and how to upgrade. The full behaviour of every feature is documented in the [documentation](https://github.com/momardia54/FormBucket-docs/blob/main/docs/getting-started.md).

## 0.5.1

### Fixed
- **"Only these" now also leaves out the details.** On the *Email* and *Webhook* tabs, *Fields to include* = *Only these* filtered only the submitted fields: the email still showed Time (UTC), Country, Device and Source site, and the webhook still carried `submission.meta`. The selector now has a *Details* group (Time for email only, Country, Device, Source site). Only the ticked fields and details are sent. An email with no detail ticked has no details table (the *Open in FormBucket* button stays); a webhook's `submission.meta` is `{}`. `id`, `seq`, `form_id` and `created_at` are always in the webhook. *All fields* is unchanged. See [Email notifications](docs/email.md#fields-to-include) and [Webhooks](docs/webhooks.md#fields-to-include).

### Upgrade
Selections saved with 0.5.0 contain fields only, so they now send no details (email without details table, webhook `meta` `{}`) until you tick the details you want on the Email or Webhook tab. No migration. Emails already queued keep the content they were created with.

## 0.5.0

### Added
- **Websites.** One install can now serve several websites. A website has a name, an optional domain and its own mail server, and every form belongs to one website. Switch websites with the switcher in the sidebar header, add one with *New website*, and manage it on the *Website settings* page. A form can be moved to another website in its *Settings* tab; its endpoint, submissions and webhook stay the same. A website cannot be deleted while it has forms, nor if it is the only one. API keys and Blocked IPs stay install-wide. See [Websites](docs/dashboard.md#websites).
- **A mail server per website** (host, port, security, login, sender, test email). A form sends with the mail server of its website. See [Email notifications](docs/email.md).
- **Choose which fields go to the webhook and to email.** On a form's *Webhook* and *Email* tabs, *Fields to include* sends *All fields* or *Only these*. It is offered while the form's fields are enforced, filters only `submission.data`, and is applied when the delivery is created, so retries resend the same content. The pull API and exports always return every field. See [Webhooks](docs/webhooks.md#fields-to-include) and [Email notifications](docs/email.md#fields-to-include).

### Changed
- The *Email* page moved into *Website settings*. `/email` and `/forms` redirect to the current website; form addresses (`/forms/<id>/...`) are unchanged.
- The forms overview is per website, at `/sites/<id>`.
- Form objects of the pull API gain `site_id` (additive; nothing was removed).
- The password of a mail server is stored per website and stays write-only.

### Upgrade
Automatic: migration `0007` runs on the first request after the deploy. Existing forms go to a "Default website", which inherits the mail server set in 0.4.0, so emails keep working. Webhooks and email send all fields until you choose otherwise. The old `email_settings` table is kept but no longer used. No action needed.

## 0.4.1

### Fixed
- **"Database upgrade failed" page that stayed until a hard reload.** The check that brings the database up to date was shared between requests; when the first request ended early (for example a cancelled link prefetch), the others failed with *"This promise was created by a request that has since ended"*, and that Worker instance kept failing. Each request now checks for itself until the first success. The blocked-address list on the public endpoint had the same pattern and is fixed too. No action needed: deploy the new version.

## 0.4.0

A rebuild of the dashboard and of the code behind it. The public endpoint, the pull API and the webhook keep their formats, and existing data is kept.

### Added
- **Email notifications** over SMTP. Set one mail server on the new *Email* page (host, port, SSL/TLS or STARTTLS, login, sender; the password is write-only), then switch email on per form with up to 5 recipients and an optional Reply-To field. Every accepted submission is sent as an HTML table with its context (plus a plain-text copy), retried like webhooks and logged with *Send again* on the form's new *Email* tab and in the submission panel. Port 25 is blocked by Cloudflare and refused. Migration `0006` adds the tables and columns automatically. See [Email notifications](docs/email.md).
- **Flexible analytics period**: the last 7, 30 or 90 days, 6 or 12 months, all time, or a custom range of dates (up to 5 years). Long periods are grouped by week or month, and the address keeps the period so it can be shared. *Submitted* now counts stored submissions, so it is complete beyond the 180 days that analytics events are kept; a notice says when older views and rejections are missing. See [Analytics](docs/analytics.md).
- **Forms overview** at `/forms`: every form with its total, the last 7 days compared with the 7 before, and when the last submission arrived. New forms open on their *Connect* tab. See [The dashboard](docs/dashboard.md).
- **Test sender** on the *Connect* tab: posts a real submission from the dashboard and shows the status and the answer.
- **Data retention** per form (*Settings*): delete submissions after 30, 90, 180 or 365 days, run once an hour. The default stays *Keep forever*. See [Data retention](docs/dashboard.md#data-retention).
- **API key permissions.** *Read and consume* keys (as before) or *Read only* keys, which can list forms, submissions and consumers but get `403 insufficient_permission` on pull, ack, reset and delete. See [Pull API](docs/pull-api.md#authentication).
- **Compare-and-set for cursors.** `ack` and `reset` accept `expect`; when the stored cursor differs the answer is `409 cursor_conflict` and nothing moves. See [Several workers on one consumer](docs/pull-api.md#several-workers-on-one-consumer).
- `GET …/consumers` returns each consumer's `pending` count.
- **Bulk delete** of up to 100 submissions, and previous/next buttons in the submission panel, whose address (`?s=<id>`) can be shared.
- **Install details** in *Settings*: FormBucket version, database schema version and an install id.
- **End-to-end tests** (`npm run test:e2e`) that build the Worker, run it locally and check login, submit, validation, honeypot and automatic blocking, manual blocks, signed webhook delivery, the pull API with permissions and compare-and-set, export, bulk delete and form deletion.
- **Documentation moved.** The guides are Markdown files in `docs/` (readable on GitHub), the screenshots in `docs/screenshots/` and the roadmap in `Roadmap.md`. The documentation website is now its own repository, [FormBucket-docs](https://github.com/momardia54/FormBucket-docs) (VitePress), which copies those files in with `npm run sync`. The `website/` folder is gone, so a copy made with the Deploy button no longer contains the docs site.
- **GitHub Actions** (typecheck, unit tests, end-to-end tests, `npm audit`), **Dependabot**, `SECURITY.md`, `CONTRIBUTING.md` and issue templates.

### Changed
- **New dashboard layout.** The sidebar lists your forms and the workspace pages; each form has a header with its status and endpoint, and tabs: *Submissions, Analytics, Fields, Connect, Webhook, Email, Pull API, Protection, Settings*. *Integration* is now *Connect*. Spam and limit settings moved from *Settings* to the new *Protection* tab. Pages use the full width of the window, and settings-style tabs are sections separated by lines instead of boxes.
- **Submissions are paged and searched on the server**, 50 per page, instead of the latest 1,000 loaded into the browser. Search also finds a submission by its id.
- **Settings pages** show a *Save changes* / *Discard* bar while something is unsaved, errors next to the field concerned, and a short confirmation after each save. Replacing the webhook secret and resetting a consumer now ask for confirmation.
- **Wording** across the dashboard and the docs: one name per thing (for example *Submitted*, *Rejected*, *Spam and blocked*; *Send again* instead of *Resend*; country names instead of codes; field names shown as titles).
- **Analytics**: a stacked daily chart of every attempt by outcome, or of views, with colours checked for colour-blind separation in both themes; five headline numbers instead of four.
- **Pull API pages stop growing past about 5 MB** of submission data (always at least one entry) and report `has_more: true`.
- Dashboard pages look up the session and the form at the same time instead of one after the other.
- The thank-you and error pages of plain HTML posts link back to the page the visitor came from.
- Old dashboard addresses redirect: `/forms/keys` to `/keys`, `/forms/blocked-ips` to `/blocked-ips`, `/forms/<id>/integration` to `/forms/<id>/connect`.
- Code: one module per area in `app/server/` holds all SQL (routes have none), the public endpoints live in `app/server/public/`, settings validation is pure and unit-tested in `app/lib/`, and the import alias is `~/` only. `@tanstack/react-table` was removed; `sonner` was added for the confirmations.

### Fixed
- **Security:** react-router updated to 7.18.8 for two high-severity advisories in 7.0.0 to 7.18.4 (GHSA-2rq8-3rm6-2w8f, an unauthenticated denial of service during server rendering, and GHSA-qhgm-jj2j-75wj, prototype pollution in the turbo-stream decoder).
- Renaming a form or switching it on or off did not update the sidebar until a full reload.
- Analytics notices broke into one word per line.
- Long code examples and the webhook secret could push past the edge of their section.
- The client IP fallback (local tools only) used the whole `X-Forwarded-For` list instead of its first entry.
- Random ids and keys had a slight bias towards some characters.
- A `3xx` answer from a webhook receiver now says that redirects are not followed.

### Upgrading from 0.3
- Deploy as usual. Migration `0005_retention_permissions_meta.sql` is applied automatically on the first request: it adds `retention_days` (0, keep forever), the key `permission` (existing keys become *consume*, so nothing changes for them) and the `app_meta` table.
- If the Worker is bound to a database that holds another app's tables and none of FormBucket's, it now refuses to start with *This is not FormBucket's database* instead of adding its tables.
- Bookmarks to the old dashboard addresses keep working through redirects.

## 0.3.1

Documentation and branding only. The app itself behaves exactly like 0.3.0.

### Added
- **Roadmap to 1.0.0**: a public checklist of what is left before the API can be frozen, with a release plan. See [Road to 1.0.0](Roadmap.md).
- **Branching and release notes** in the development guide: `main` is stable, `develop` is where work happens, and pre-release builds are tagged from `develop` as `v0.4.0-beta.1` and so on. See [Branches and releases](https://github.com/momardia54/FormBucket-docs/blob/main/docs/local-development.md#branches-and-releases).
- **The `website/` folder in your copy**: the Deploy page now explains that the button copies the docs source too, that it doesn't affect the app, and how to remove it or exclude it from build watch paths.
- **GitHub star count** next to the GitHub link in the docs site header. It is loaded in the visitor's browser, cached for an hour, and hidden if GitHub can't be reached.

### Changed
- **New logo**: a form wireframe (a card with two input fields and a submit button) on the black square, in black, gray and white. It replaces the old cup icon in the README, the dashboard favicon and form switcher, and the docs site.
- **README rewritten** to describe every feature with examples: one endpoint per form, the optional schema, the pull API with cursors (acknowledge, long polling, replay, unread counts), cookie-free analytics, signed webhooks, bot protection and blocking, the dashboard, and security.
- **Docs wording**: the roadmap, quickstart, documentation site page and branching section were rewritten in plainer language.
- **Pre-release tags are called beta**, not canary.

### Removed
- The **Edit page** link at the bottom of every docs page.

### Upgrading from 0.3.0
- Nothing to do. There are no code changes that affect behaviour and no new migration.

## 0.3.0

### Added
- **Cloudflare Turnstile** (optional, per form). Site key and secret in *Settings → Bot protection*; the Integration tab shows the widget snippet. Failed checks return `403`; a wrong secret or a Cloudflare outage returns `503` and is never counted against the visitor. See [Cloudflare Turnstile](docs/spam-protection.md#cloudflare-turnstile-optional-per-form).
- **Automatic blocking** (per form): block a visitor after N honeypot hits or failed Turnstile checks within an hour, for hours, days or permanently. IPv4 exact address, IPv6 whole `/64`. See [Automatic blocking](docs/spam-protection.md#automatic-blocking).
- **Blocked IPs page**: block IPv4, IPv6 or CIDR ranges manually, list and search every active block with its reason, unblock with one click. Ranges broader than `/16` (IPv4) or `/32` (IPv6) and ranges containing your own address are refused. Blocked requests are refused before any database access. See [Blocked IPs](docs/spam-protection.md#blocked-ips).
- **Cursor reset with `back`**: `POST …/consumers/:name/reset` accepts `{ "back": N }` to replay the last N entries of a form (correct even though cursor numbers are shared by all forms and have gaps). See [Moving a cursor](docs/pull-api.md#moving-a-cursor).
- **View spam protection.** Views and starts are ignored when the request has no `Origin`/`Referer`, comes from a script or crawler user agent, or the IP was already counted in the last 30 minutes (changing the `User-Agent` no longer creates a second view). Analytics warns when a flood made views drop (over 300 per minute) and when *Allowed origins* is empty. Recipe for counting only new visitors with your own cookie. See [How views are counted](docs/analytics.md#how-views-are-counted).
- **View all panels** on the Analytics cards (countries, sites, devices, rejected fields): searchable, loaded 50 at a time. Field insights can show up to 50 top values.
- **Setup screen.** When `ADMIN_USERNAME` / `ADMIN_PASSWORD` are not set, the login page explains what is missing and shows both ways to add them (dashboard steps, and `wrangler secret put` commands filled in with the real Worker name). Deploying without them never fails.
- **Automatic database migrations.** The migrations are bundled into the Worker and applied on the first request after a deploy, so installs made from the Cloudflare dashboard need no commands. Shares `d1_migrations` with Wrangler.
- **Optional `DB_SUFFIX` build variable**: names the database `<worker-name>-<suffix>` (for example `formbucket-x7k2`). See [Databases and multiple installs](https://github.com/momardia54/FormBucket-docs/blob/main/docs/configuration.md#databases-and-multiple-installs).
- **Loading feedback**: a progress bar, pending styling on sidebar links, prefetch on hover.
- **Documentation website** (`website/`, built with Astro Starlight): the README split into one page per topic with a sidebar built from the folders, full-text search, dark mode and a build that fails on broken internal links. New pages: Quickstart and Documentation site. It is a separate Cloudflare Worker (`formbucket-docs`) from the app, deployed independently; see `website/README.md`.
- Documentation in the README: Architecture (request flow, tables, migrations, performance), a table of every dashboard page, and this changelog.

### Changed
- **The database is no longer named with a fixed name.** `wrangler.jsonc` has no `database_name`, so Wrangler creates `<worker-name>-db`. A fixed name made every install silently reuse any existing database with that name. Existing installs keep their current database.
- **The deploy script is now `build` + `wrangler deploy`.** It no longer migrates before deploying (a first deploy has no database yet); the Worker migrates itself.
- **Faster dashboard.** Analytics, submissions and field insights send their queries as one D1 batch (analytics 17 → 5 queries). The session and form are looked up once per request. Sidebar and form layouts no longer reload on every click or save. Measured on a real deployment: analytics server time about 132 → 85 ms.
- The public endpoint keeps a form's settings and the active block list in memory for 10 seconds. A settings change or block can take up to that long to reach every running instance.
- One database read instead of two for the per-visitor and form-wide limits.
- `reset` refuses a cursor higher than the latest entry (`400`). Before, it silently skipped every submission that arrived before the counter caught up.
- API key wording: keys can read submissions **and manage consumer cursors** (acknowledge, reset, delete); they cannot change or delete submissions, forms or settings. Earlier documentation called them "read-only".
- The "infer fields" button is now *Add fields found in submissions* with a neutral icon and an explanation (it is pattern matching, not AI).

### Fixed
- A Turnstile wrong-secret response (HTTP 400 from Cloudflare) was reported as "unavailable" instead of "misconfigured".
- Site names in Analytics were capitalised (`Acme.Dev`).

### Upgrading from 0.2
- Deploy as usual. Migration `0004_blocking_and_turnstile.sql` is applied automatically on the first request.
- Turnstile is off and automatic blocking is off (0 attempts) by default, so nothing changes until you enable them.
- The database name only matters for new installs; an existing Worker keeps its bound database.
- If you set *Allowed origins*, beacons from other sites were already ignored; now beacons without `Origin`/`Referer` and from script user agents are ignored too, so view counts may drop to the real number.

## 0.2.0

### Added
- **Opt-in schema enforcement.** A form with fields accepts everything until you switch on *Enforce this schema*; the tester shows what would be rejected. Migration `0002` keeps enforcement on for forms that already had a schema.
- **Server-side sessions.** The login cookie is a random token; only its hash is stored. Logging out revokes it, and changing `ADMIN_PASSWORD` invalidates every session.
- **Security headers and a nonce-based Content-Security-Policy** on the dashboard, `no-store` caching, HSTS on HTTPS.
- **Form-wide limit** (default 120 events per minute): once reached, further requests get `429` and nothing more is written. Per-visitor limits now use an IP-only hash.
- Global login slowdown when many failures pile up across IPs, and a dashboard warning while the admin password is shorter than 12 characters.
- Security regression tests for every fix below.
- MIT license declared in `package.json`.
- README rewritten as the full documentation, with screenshots.

### Changed
- The 1 MB request-size limit is enforced while reading the body, for every content type (chunked bodies used to bypass it).
- The User-Agent is no longer stored with submissions (only the derived device class).
- Webhook URL validation also refuses IPv6-mapped loopback addresses, DNS names that resolve to loopback (`localtest.me`, `nip.io`, …) and this FormBucket itself.
- Keys such as `__proto__` are dropped and names such as `constructor` are stored like any other field.

### Fixed
- The webhook page nested a form inside another form (invalid HTML, hydration error).
- Deleting a submission turned the whole page into a 404.
- API key revocation used a native browser `confirm()`; it is now an in-app dialog.
- Conversion and funnel percentages above 100% are capped; chart animation no longer stalls in background tabs.

### Upgrading from 0.1
- You will be signed out once (sessions moved from signed cookies to server-side sessions).
- Run or let the Worker apply migrations `0002` and `0003`.

## 0.1.0

First release.

### Added
- **Form buckets**: one endpoint per form (`POST /f/:formId`, also `/api/forms/:id/submissions`) accepting HTML form posts, urlencoded, multipart and JSON.
- **Field schema** with types, required, min/max, patterns, choices, custom messages, and rules for unknown fields; a validation tester and field inference.
- **Analytics**: views, starts, submissions, conversion, rejections by field and reason, countries, sites, devices, per-field insights, and an optional tracking snippet. No cookies, no stored IPs.
- **Webhooks**: HMAC-signed JSON, custom headers, delivery log, manual resend, six attempts with backoff driven by a cron trigger.
- **Pull API**: API keys, named consumers with server-side cursors, acknowledge, long polling, stateless listing.
- **Spam control**: honeypot, origin allowlist, per-visitor rate limit, on/off switch.
- **Dashboard** using the FormZero UI kit (MIT): submissions table with detail panel, CSV/JSON export, dark and light themes; login from Worker secrets.
- Deploy to Cloudflare button, MIT license.

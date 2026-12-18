<p align="center"><img src="assets/logo.svg" alt="FormBucket logo" width="96" height="96"></p>

<h1 align="center">FormBucket</h1>

<p align="center">
A self-hosted form backend that runs on Cloudflare Workers and D1.<br>
Point any form at it and collect the submissions, check them against a schema, see where visitors drop off,<br>
forward them to a webhook, or let your own apps pull only the entries they haven't seen yet.
</p>

<p align="center">
<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/momardia54/FormBucket"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare"></a>
</p>

![Analytics of a contact form](docs/screenshots/analytics.jpg)

> **Status: pre-1.0 (0.4.0).** It works and is documented, but the public API can still change between 0.x versions. What is left before 1.0.0 is in the [Roadmap](Roadmap.md).

## Why FormBucket

You want somewhere to send form submissions without running a server, paying per submission or handing your visitors' data to a third party. FormBucket lives in your own Cloudflare account, fits in the free plan and needs no database setup: it creates and upgrades its own tables the first time it runs.

It also does more than store entries. It tells you how many people saw a form and how many finished it, lets your apps read new entries with a cursor kept on the server, and has bot protection built in.

## Features

### Forms and submissions

Every form gets its own endpoint, `POST /f/<form-id>`. It accepts a normal HTML form post, JSON, urlencoded or multipart bodies, so it works from a static site, `fetch`, cURL or another server. Any field name works and nothing has to be declared first.

```html
<form action="https://your-worker.workers.dev/f/contact" method="POST">
  <input name="email" type="email" required>
  <textarea name="message"></textarea>
  <button>Send</button>
</form>
```

One install can hold several **websites**, switched from the sidebar, each with its own forms and mail server. The dashboard starts with an overview of the current website's forms. Each form has a header with its status and endpoint and one tab per job. Submissions are paged and searched on the server, open in a detail panel you can link to, and export to CSV or JSON. The **Connect** tab generates the HTML, JavaScript and cURL code for your fields and sends a test submission from the dashboard.

![All forms](docs/screenshots/forms.jpg)

![Submissions of a form](docs/screenshots/submissions.jpg)

### A schema when you want one

A new form accepts everything. When you're ready, describe your fields (type, required, length or value limits, a pattern, choices, a custom message) and decide what happens to fields you didn't list. Nothing is rejected until you switch on **Reject submissions that don't match**, and a tester shows what would be rejected before you do. FormBucket can also propose the fields it finds in your latest submissions.

![Fields of a form](docs/screenshots/fields.jpg)

### Pull API with cursors

Your apps (n8n, a cron job, a reporting script) can ask "what is new since I last looked" without keeping track of anything themselves. Each named consumer has a cursor stored on the server.

```bash
# the entries after this consumer's cursor
curl -H "Authorization: Bearer $KEY" \
  "https://your-worker.workers.dev/api/v1/forms/contact/consumers/n8n-crm/pull?limit=100"

# process them, then confirm up to the cursor you were given
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"cursor":"42"}' \
  "https://your-worker.workers.dev/api/v1/forms/contact/consumers/n8n-crm/ack"
```

- Pulling doesn't move the cursor. If your app crashes before it acknowledges, the next pull returns the same entries, so nothing is lost. `?ack=true` pulls and acknowledges in one call.
- `?wait=25` holds the request open and answers as soon as a submission arrives (long polling).
- A cursor can move back to replay entries: from the start, to a given position, or just the last N. `expect` makes acknowledging and resetting compare-and-set, so two workers sharing a consumer can't overwrite each other.
- Keys are *read and consume* or *read only*, for all forms or one. No key can change or delete submissions, forms or settings.

![Consumers of a form](docs/screenshots/api-consumers.jpg)

### Email and webhooks

Each form can email every submission to up to 5 people as an HTML table, through your own SMTP account (Gmail, Fastmail, Resend, Brevo, Mailgun, SES). Each website has its own mail server (set under **Website settings**), then you switch email on per form. Group forms into websites with the switcher in the sidebar, and choose which fields go into emails and webhooks. Failed sends retry like webhooks and are logged with *Send again*. A form can also post each submission, signed, to a webhook URL. See [Email notifications](docs/email.md) and [Webhooks](docs/webhooks.md).

### Analytics without cookies

Add the tracking snippet to get views, form starts, submissions and conversion, a funnel, the countries, websites and devices your visitors come from, and which fields fail validation and why. Pick the last 7 days to 12 months, all time or any range of dates. Click a field for its fill rate and most common values. There are no cookies, and visitor IP addresses are never stored.

![Funnel, failed validation and breakdowns](docs/screenshots/analytics-breakdown.jpg)

### Signed webhooks

Each accepted submission is sent as JSON with an HMAC signature. Deliveries are logged, failed ones are retried automatically for about nine hours, and you can send one again or send a test event from the dashboard. Addresses on private networks, and FormBucket itself, are refused.

![Webhook deliveries](docs/screenshots/webhook-deliveries.jpg)

### Bot protection and blocking

- A honeypot field that quietly accepts and discards what bots send.
- **Cloudflare Turnstile**, per form. A failed check is refused; a wrong secret or a Cloudflare outage is never blamed on the visitor.
- Allowed websites, a per-visitor and a whole-form rate limit, and an on/off switch per form.
- **Automatic blocking** after repeated honeypot hits or failed Turnstile checks, and a **Blocked IPs** page for addresses and ranges. Blocked requests are refused without touching the database.

![Protection settings](docs/screenshots/protection.jpg)

### Security and running it

Server-side sessions that end on sign-out or a password change, login throttling, a strict Content-Security-Policy and a request size limit. Optional data retention deletes old submissions automatically. The Worker migrates its own database, refuses a database that belongs to another app, and shows its version and install id in Settings. Details are in [Security](docs/security.md).

What FormBucket leaves out on purpose: file uploads and multiple users.

## Quick start

1. **Deploy:** select **Deploy to Cloudflare** above. It creates the Worker and a D1 database named `<worker-name>-db`. If you install more than one copy in an account, give each Worker a different name.
2. **Sign in:** open your Worker's address. Until you add the admin login as secrets, the sign-in page shows what is missing and how to add it.

   | Name | Type | Required |
   |---|---|---|
   | `ADMIN_USERNAME` | secret | yes |
   | `ADMIN_PASSWORD` | secret (12+ characters) | yes |
   | `SESSION_SECRET` | secret | recommended |
   | `DB_SUFFIX` | *build* variable | optional (custom database name) |

3. **Create a form**, then send a test submission from its **Connect** tab, or:

   ```bash
   curl -X POST https://<your-worker>/f/contact \
     -H 'Content-Type: application/json' \
     -d '{"name":"Ada","email":"ada@example.com"}'
   ```

## Documentation

The guides are in [`docs/`](docs) and read fine on GitHub. The documentation website, with getting started, deployment, configuration, upgrading and the architecture, is a separate repository: [FormBucket-docs](https://github.com/momardia54/FormBucket-docs). It copies the guides from here.

| | |
|---|---|
| **Guides** | [Sending data](docs/sending-data.md) · [Schema and validation](docs/schema.md) · [Spam protection](docs/spam-protection.md) · [Analytics](docs/analytics.md) · [Webhooks](docs/webhooks.md) · [Pull API](docs/pull-api.md) · [The dashboard](docs/dashboard.md) |
| **Reference** | [API endpoints](docs/api.md) · [Limits](docs/limits.md) · [Troubleshooting](docs/troubleshooting.md) |
| **Project** | [Security](docs/security.md) · [Reporting a vulnerability](SECURITY.md) · [Road to 1.0.0](Roadmap.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) |

## Development

Requires Node 22.

```bash
cp .dev.vars.example .dev.vars   # set ADMIN_USERNAME / ADMIN_PASSWORD
npm install
npm run dev                      # local D1 and Vite on :5173
npm run check                    # typecheck and unit tests
npm run test:e2e                 # end-to-end tests against a local Worker
```

Work happens on `develop`; `main` is what the Deploy button installs. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. The dashboard UI kit is derived from [FormZero](https://github.com/BohdanPetryshyn/formzero) (MIT). See [LICENSE](LICENSE).

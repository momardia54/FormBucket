# Troubleshooting

| Symptom | Fix |
|---|---|
| Login page shows *One last step* | `ADMIN_USERNAME` and/or `ADMIN_PASSWORD` are not set on the deployed Worker. Add them as described in [Configuration](https://github.com/momardia54/FormBucket-docs/blob/main/docs/configuration.md), then press *check again*. |
| `no such table` / `no such column` errors, or a 500 right after logging in | The database is older than the code. Current versions upgrade it automatically on the first request: deploy the latest version and reload. If the *Database upgrade failed* page appears, run `npx wrangler d1 migrations apply <worker-name>-db --remote` once. |
| Browser shows a CORS error | Check *Allowed origins* on the form's **Protection** tab; the request must come from a listed site. Read the response of the failing request for `403`. |
| `403` from `curl` on a form with allowed origins | Server calls carry no `Origin` header. Clear the allowlist or send a matching `Origin` header. |
| `403` "Submissions from your address are blocked" | The address is on the Blocked IPs list (manually or by an automatic rule). Unblock it there. Changes reach every instance within about 10 seconds. |
| Every submission is rejected with "Verification failed" | *Require Turnstile* is on but the form page does not include the widget, or it uses a different site key. Add the snippet from the **Connect** tab, or switch Turnstile off. |
| `503` "Verification is temporarily unavailable" | The Turnstile secret key on the **Protection** tab is wrong (Analytics shows `turnstile misconfigured`) or Cloudflare could not be reached. |
| `429` while testing | Either the per-visitor limit or the form-wide limit was reached. Both are on the form's **Protection** tab; raise them, or set them to 0 while testing. |
| Everything is accepted even though I defined fields | *Reject submissions that don't match* is off (the default). Turn it on in **Fields**. |
| A consumer receives nothing new although entries exist | Its cursor is at or past the latest entry (for example after an `ack` of the newest cursor). Reset it: `{ "cursor": "beginning" }` to replay everything or `{ "back": N }` for the last N entries. |
| Views stay at 0 | The tracking snippet is not on the page, the page is not in *Allowed origins*, or the visits were ignored (no `Origin`/`Referer`, a script user agent, or an IP already counted in the last 30 minutes). See [How views are counted](analytics.md#how-views-are-counted). |
| Webhook shows `failed` | Open the delivery on the Webhook page for the HTTP status or error, fix the endpoint and press *Send again*. |
| Email shows `failed` or `535` | Open the delivery on the form's Email tab for the server's answer. Wrong login: see [Authentication failed](email.md#authentication-failed-535). Fix the settings and press *Send again*. |
| Email: port 25, STARTTLS or timeout errors | Use port 465 (SSL/TLS) or 587 (STARTTLS), never 25. See [STARTTLS is not offered](email.md#starttls-is-not-offered) and [Timeout or connection refused](email.md#timeout-or-connection-refused). |
| Notification emails land in spam | Set up SPF and DKIM at your mail provider. See [Mail lands in spam](email.md#mail-lands-in-spam). |
| Pull API returns `401` | Missing `Authorization: Bearer fbk_…`, or the key was revoked. |
| Pull API returns `403` | The key is limited to another form (`forbidden`), or it is a *Read only* key calling pull, ack, reset or delete (`insufficient_permission`). |
| Pull API returns `409 cursor_conflict` | You sent `expect` and another worker moved the cursor first. Pull again. |
| *This is not FormBucket's database* page | The `DB` binding points at a database that holds another app's tables. FormBucket refuses to add its tables to it. Bind an empty database, or the `<worker-name>-db` it created. |
| Old submissions disappeared | Check *Data retention* in the form's **Settings**: submissions older than the chosen period are deleted once an hour. |

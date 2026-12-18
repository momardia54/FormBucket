# Email notifications

Each form can send an email for every accepted submission: an HTML table of the fields plus the submission's context, with a plain-text copy. Email works next to [webhooks](webhooks.md); you can use either or both.

FormBucket talks SMTP directly from the Worker, so you need an SMTP account at a mail provider. One mail server is set up for the whole install; the recipients are set per form.

## Set up the mail server

Open **Email** in the sidebar (`/email`).

| Field | Meaning |
|---|---|
| **Host** | Your provider's SMTP host, for example `smtp.fastmail.com`. Private, loopback and link-local hosts are refused. |
| **Port** | `465` for SSL/TLS, `587` for STARTTLS. Port `25` is refused. |
| **Security** | *SSL/TLS (465)*: encrypted from the first byte. *STARTTLS (587)*: starts plain and upgrades; the server must offer STARTTLS or the send fails. *None (local only)*: no encryption, accepted only when the dashboard itself runs on localhost. |
| **Username**, **Password** | Your SMTP login. The password is write-only: once saved it is never shown again, and leaving the field blank keeps the saved one. A *Saved* badge shows that one is stored. Leave the username empty for a server without login. |
| **From address**, **From name** | The sender shown to recipients. The address must be one your provider lets you send as. |

Press **Save changes**, then **Send a test email** to an address of your own. The test is sent once, with the saved settings, and shows the server's answer if it fails.

### Providers

| Provider | Host | Port | Login |
|---|---|---|---|
| Gmail / Google Workspace | `smtp.gmail.com` | 465 (SSL/TLS) or 587 (STARTTLS) | Your address and an [app password](https://support.google.com/accounts/answer/185833) (needs 2-step verification). |
| Fastmail | `smtp.fastmail.com` | 465 (SSL/TLS) | Your address and an app password. |
| Resend | `smtp.resend.com` | 465 (SSL/TLS) | Username `resend`, password is your API key. Send from a verified domain. |
| Brevo | `smtp-relay.brevo.com` | 587 (STARTTLS) | The login and SMTP key shown in your Brevo SMTP settings. |
| Mailgun | `smtp.mailgun.org` | 587 (STARTTLS) | The SMTP credentials of your sending domain. |
| Amazon SES | `email-smtp.<region>.amazonaws.com` | 587 (STARTTLS) | SMTP credentials created in SES (not your AWS keys). The From address must be verified. |

Check the provider's own page for the current host and login rules.

### Port 25

Cloudflare Workers cannot open connections to port 25, so FormBucket refuses it when you save. Use 465 or 587. Workers also cannot connect to addresses that are proxied by Cloudflare, so a host that sits behind the orange cloud will not work.

## Per form

Open the form's **Email** tab.

| Setting | Meaning |
|---|---|
| **Send email notifications** | The switch. It cannot be turned on until the mail server is set up. |
| **Recipients** | Up to 5 addresses, one per line or separated by commas. |
| **Reply-To** | Optional. Pick a form field (the fields of your schema that are email addresses), and *Reply* in your mail client answers the visitor. Without a schema, type the field name. If the value of that field in a submission is not a valid address, no Reply-To is set. |
| **Send a test email** | Sends a sample to the recipients and logs it. |
| **Deliveries** | The latest 50 emails, filterable by *Delivered*, *Retrying* and *Failed*, with attempts, the server's answer and **Send again**. Test emails are logged but cannot be sent again. |

The panel of each submission shows its email deliveries too, with *Send again*.

## What the email contains

| Part | Content |
|---|---|
| Subject | `New submission: <form name>` |
| Table | One row per field: the field name and its value. Values that are not text are shown as JSON. Each value is cut at 5,000 characters, and at most 100 fields are listed, followed by a note with the number of further fields. |
| Context | Time (UTC), country, device and source site, when known. |
| Button | **Open in FormBucket**, linking to the submission in the dashboard. |
| Plain text | The same content as a `text/plain` alternative. |

All values are escaped, so a submission cannot inject markup into the email.

## Delivery and retries

The delivery row is written before the visitor gets their response and the first attempt runs right after it. The cron trigger retries failures with the same schedule as webhooks:

| Attempt | Delay after the previous failure |
|---|---|
| 1 | immediately |
| 2 | 1 minute |
| 3 | 5 minutes |
| 4 | 30 minutes |
| 5 | 2 hours |
| 6 | 6 hours, then the delivery is marked `failed` |

The mail server settings are read at send time, so fixing a wrong password makes the next retry succeed. Delivery rows are kept 60 days. "Delivered" means your provider accepted the message; whether it reaches the inbox is up to the provider and the recipient's server.

## Limits

- At most 5 recipients per form.
- One connection per email, 15 seconds in total.
- At most 10 due emails are retried per minute (3 at a time), so a long outage clears over several minutes.
- No attachments: file uploads are not supported.

## Troubleshooting

### Authentication failed (535)

The username or password is wrong, or the provider wants an app password or API key instead of your normal password (Gmail, Fastmail). Enter the password again on the **Email** page; a blank field keeps the old one. Failed deliveries retry on their own once the settings are fixed, or use *Send again*.

### STARTTLS is not offered

*STARTTLS (587)* needs a server that advertises it. Use *SSL/TLS* with port 465, or check the host and port. FormBucket never falls back to sending the password unencrypted.

### Timeout or connection refused

Check host and port, and that the port is not 25. Hosts behind Cloudflare's proxy cannot be reached from a Worker. The whole send, from connect to the end of the message, must finish within 15 seconds.

### The sender is rejected

The **From address** must be an address or domain your provider lets you send as (a verified domain at Resend, Brevo, Mailgun and SES; your own address at Gmail).

### Mail lands in spam

Set up SPF and DKIM for the sending domain at your provider, and send from that domain. FormBucket cannot fix this from its side.

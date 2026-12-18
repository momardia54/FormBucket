# The dashboard

![Forms overview](screenshots/forms.jpg)

The sidebar header holds the website switcher. Below it are the current website's forms, its overview and settings, and the workspace pages. A form has a header with its name, status and endpoint, and one tab per page.

## Websites

One install can serve several websites. A **website** groups forms and has its own name, optional domain and mail server. Every form belongs to exactly one website. API keys and Blocked IPs stay install-wide.

| Action | How |
|---|---|
| **Switch website** | The switcher at the top of the sidebar shows the current website's name and domain. Pick another one to see its forms. The choice is remembered in a dashboard-only cookie (`fb_site`); visitors still get no cookies. |
| **New website** | *New website* in the switcher: a name and an optional domain (a hostname without `https://`). A new website has no mail server until you set one. |
| **Website settings** | `/sites/<id>/settings`: name, domain, [mail server, sender and test email](email.md#set-up-the-mail-server), and deleting the website. The mail server password is write-only. |
| **Delete website** | Confirmed in a dialog. Refused while the website still has forms, and refused for the only website. Move or delete its forms first. |
| **Move a form** | The form's *Settings* tab has a **Website** selector. The endpoint, submissions and webhook stay the same; later emails use the new website's mail server. |

The forms overview of a website is at `/sites/<id>`. `/forms` and `/email` redirect to the current website's overview and settings, and form addresses (`/forms/<id>/...`) are unchanged.


## Workspace

| Page | Address | What it does |
|---|---|---|
| **Forms** (overview) | `/sites/<id>` | The current website's forms with their total, last 7 days compared with the 7 before, and when the last submission arrived. **New form** creates one in this website and opens its *Connect* tab. `/forms` redirects here. |
| **Website settings** | `/sites/<id>/settings` | See [Websites](#websites). |
| **API keys** | `/keys` | Create, list and revoke keys for the [pull API](pull-api.md). Each key is limited to all forms or one, and is *Read and consume* or *Read only*. |
| **Blocked IPs** | `/blocked-ips` | Block or unblock addresses and ranges, search active blocks. See [Blocked IPs](spam-protection.md#blocked-ips). |

## Form tabs

![Submissions](screenshots/submissions.jpg)

![Submission detail](screenshots/submission-detail.jpg)

| Tab | What it does |
|---|---|
| **Submissions** | Counts for all time, the last 7 and the last 30 days. A table of 50 rows per page, newest first, searched on the server (any text in the data, or a submission id). Columns follow the schema order, then other keys found on the page (up to 8; the rest are in the detail panel). Select rows to **delete** up to 100 at a time. **Export** downloads CSV or JSON of everything (up to 100,000 rows). Click a row for the **detail panel**: every value with copy and field-insight buttons, country, device, sending site, id, cursor, webhook and email deliveries with *Send again*, and delete. The panel's address (`?s=<id>`) can be shared, and the arrows step to the newer or older submission. |
| **Analytics** | Submitted, views, conversion, rejected, spam and blocked for a preset period (7 days to 12 months), all time or a custom range of dates. A daily chart of every attempt by outcome (or of views), the funnel, why submissions failed, countries, websites, devices and how often each field is filled. Cards show the top entries and offer **View all**. See [Analytics](analytics.md). |
| **Fields** | Describe fields, switch on **Reject submissions that don't match**, choose what happens to unlisted fields, and try a JSON body against the unsaved fields. *Add … found in submissions* proposes the field names of your latest 50 entries. See [Schema and validation](schema.md). |
| **Connect** | The endpoint, HTML / JavaScript / cURL examples generated from your fields (with the honeypot and the Turnstile widget when they are on), a **test sender** that posts a real submission from the dashboard and shows the answer, the tracking snippet, and the list of status codes. |
| **Webhook** | On/off, URL, extra headers, [fields to include](webhooks.md#fields-to-include), *Send a test event*, the signing secret (show, copy, replace) with verification code, the delivery log filtered by status with *Send again*, and the payload format. See [Webhooks](webhooks.md). |
| **Email** | On/off, up to 5 recipients, the Reply-To field, *Send a test email*, and the delivery log filtered by status with *Send again*. Needs the mail server of the form's website (*Website settings*), and offers [fields to include](email.md#fields-to-include). See [Email notifications](email.md). |
| **Pull API** | The base URL, examples, every consumer with its unread count (*Replay all*, *Mark all as read*, *Delete*), and every endpoint. See [Pull API](pull-api.md). |
| **Protection** | Allowed websites, honeypot, per-visitor and whole-form limits, [Turnstile](spam-protection.md#cloudflare-turnstile-optional-per-form) keys and switch, and [automatic blocking](spam-protection.md#automatic-blocking). |
| **Settings** | Name, website, description, *Accept submissions*, the redirect after a plain HTML post, [data retention](#data-retention), install details (version, database schema, install id), and deleting the form. |

The content uses the full width of the window. Settings-style tabs are a list of sections separated by lines, with the title and explanation on the left and the controls on the right (stacked on narrow screens).

Settings pages save together: a bar with **Save changes** and **Discard** appears at the bottom while something is unsaved. Problems are shown next to the field they concern, and a short message confirms each save.

Addresses from before 0.5.0 (`/forms`, `/email`) redirect to the current website. Addresses from before 0.4.0 (`/forms/keys`, `/forms/blocked-ips`, `/forms/<id>/integration`) redirect to the new ones.

## Data retention

*Settings → Data retention* deletes a form's submissions older than 30, 90, 180 or 365 days. The default is **Keep forever**. Deletion runs once an hour with the cron trigger, up to 5,000 submissions per form per run, and also removes them from exports and the pull API. Analytics events are kept for 180 days whatever this setting says.

## Theme and loading

Light, dark or system theme: user menu, bottom left. A thin bar at the top shows while a page or a background request loads, and hovering a link starts loading its page before you click. How the dashboard keeps database round trips low is described under [Architecture](https://github.com/momardia54/FormBucket-docs/blob/main/docs/reference/architecture.md).

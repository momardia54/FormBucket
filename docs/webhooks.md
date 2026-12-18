# Webhooks

![Webhook](screenshots/webhook.jpg)

![Webhook Deliveries](screenshots/webhook-deliveries.jpg)

Each form can post every accepted submission to one URL (n8n, Zapier, Make, your own server).

Configure it on the **Webhook** tab: switch on *Send webhooks*, set the URL, add optional extra headers (one `Name: value` per line, for example `Authorization: Bearer …`), save, then use **Send a test event** to check it. The secret is created on the first save; *Replace* creates a new one after a confirmation, and the old one stops working at once.

## Request

`POST` with `Content-Type: application/json`:

```json
{
  "event": "submission.created",
  "form": { "id": "contact", "name": "Contact" },
  "submission": {
    "id": "sub_0mf3k2x9a8h1b2c3d4e5",
    "seq": 42,
    "form_id": "contact",
    "created_at": "2026-01-31T10:15:30.000Z",
    "data": { "name": "Jane", "email": "jane@example.com" },
    "meta": { "country": "CA", "device": "desktop", "referrer": "example.com" }
  }
}
```

| Header | Value |
|---|---|
| `X-FormBucket-Event` | `submission.created` or `test` |
| `X-FormBucket-Delivery` | Unique delivery id |
| `X-FormBucket-Timestamp` | Unix seconds |
| `X-FormBucket-Signature` | `sha256=` + hex `HMAC_SHA256(secret, timestamp + "." + rawBody)` |
| `User-Agent` | `FormBucket-Webhook/1.0` |

Your endpoint must answer with any `2xx` within 10 seconds. Redirects are not followed and count as failures. Custom headers cannot override `Content-Type`, `Host`, `Content-Length`, `User-Agent` or any `X-FormBucket-*` header.

## Fields to include

On the **Webhook** tab, *Fields to include* chooses what `submission.data` and `submission.meta` contain.

| Choice | Result |
|---|---|
| **All fields** (default) | Every field of the submission. |
| **Only these** | One checkbox per field of the schema plus a **Details** group (Country, Device, Source site). Only what is checked is sent. At least one box must be checked. |

- Offered only while the form's fields are enforced (*Fields → Reject submissions that don't match*). Otherwise everything is sent.
- `submission.data` keeps only the checked fields. `submission.meta` keeps only the checked details (`country`, `device`, `referrer`); with none checked it is `{}`. `id`, `seq`, `form_id`, `created_at` and the signature scheme are always sent.
- Selections saved before 0.5.1 contain no details, so their `meta` is `{}` until you tick them.
- Fields kept by the *keep unknown fields* mode are left out with *Only these*. Selected fields missing from a submission are skipped; a field later removed from the schema drops out of the selection.
- The selection is applied when the delivery is created, so retries and *Send again* resend the same content. The test event uses it too.
- It does not affect the dashboard, exports or the [pull API](pull-api.md), which always return all fields.

## Verifying the signature

The secret (`whsec_…`) is created the first time you save the webhook and shown on the Webhook page. Verify against the **raw** body, before parsing JSON.

```js
import crypto from 'node:crypto'

export function verify(rawBody, headers, secret) {
  const timestamp = headers['x-formbucket-timestamp']
  const signature = headers['x-formbucket-signature']
  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
  return signature?.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
}
```

```python
import hmac, hashlib

def verify(raw_body: bytes, headers, secret: str) -> bool:
    ts = headers["X-FormBucket-Timestamp"]
    expected = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(headers["X-FormBucket-Signature"], expected)
```

Reject requests whose timestamp is more than a few minutes old to prevent replays.

## Delivery and retries

The delivery row is written before the visitor gets their response, the first attempt runs right after it, and the cron trigger retries what fails:

| Attempt | Delay after the previous failure |
|---|---|
| 1 | immediately |
| 2 | 1 minute |
| 3 | 5 minutes |
| 4 | 30 minutes |
| 5 | 2 hours |
| 6 | 6 hours, then the delivery is marked `failed` |

The **Deliveries** list on the Webhook tab (the latest 50, filterable by *Delivered*, *Retrying* and *Failed*) and the panel of each submission show status, attempts, HTTP status and error. **Send again** resets a delivery and tries it immediately. Test events are logged but cannot be sent again. Redirects are not followed: a `3xx` answer counts as a failure, so use the final URL. The webhook URL must be a public `http(s)` address. Localhost, private and link-local ranges, IPv6 loopback and IPv4-mapped addresses, DNS names that resolve to loopback (`localtest.me`, `nip.io`, `sslip.io` and similar) and this FormBucket itself (which would loop) are refused when you save it.

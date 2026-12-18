# Limits

Approximate; check Cloudflare's current limits for your plan.

- Free plan Workers: 100,000 requests/day. D1 free: 100,000 row writes/day, 5 million row reads/day, 5 GB storage. Each accepted submission is roughly 2 writes (submission + event), plus about 2 more with a webhook and about 2 more with email (delivery row + result). Rejections and views write one event row each.
- A request body is capped at 1 MB by FormBucket. Each form also stops writing after its *form-wide limit* (default 120 events per minute), which keeps a flood well inside D1's free write quota.
- The submissions table shows 50 rows per page and searches on the server; exports cover up to 100,000. Bulk delete takes up to 100 at a time.
- A pull API page holds up to 500 entries and stops growing past about 5 MB of submission data (it always contains at least one entry), with `has_more: true`.
- Data retention deletes up to 5,000 submissions per form per hour.
- Analytics events are kept 180 days, webhook and email delivery logs 60 days. The analytics period can be up to 5 years (custom range); submission counts are complete for the whole period, event-based numbers for the last 180 days.
- Email: up to 5 recipients per form, 15 seconds per send, at most 10 due emails retried per minute, port 25 and Cloudflare-proxied hosts unreachable. The mail server is set per website. See [Email notifications](email.md#limits).
- Long polling holds a Worker request open for up to 25 seconds.

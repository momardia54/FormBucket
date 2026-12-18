# API endpoints

| Method | Path | Description | Key |
|---|---|---|---|
| `GET` | `/forms` | Forms the key can see, with schema, `schema_enforced` and submission counts. | read |
| `GET` | `/forms/:id` | One form and its `latest_cursor`. | read |
| `GET` | `/forms/:id/submissions` | Stateless listing, oldest first. Query: `after` (cursor), `limit` (1-500, default 100), `since` (ISO date), `wait` (0-25 s). | read |
| `GET` | `/forms/:id/submissions/:submissionId` | One submission. | read |
| `GET` | `/forms/:id/consumers` | All consumers of the form, each with `pending` (entries after its cursor). | read |
| `GET` | `/forms/:id/consumers/:name` | One consumer with its cursor and `latest_cursor`. | read |
| `GET` / `POST` | `/forms/:id/consumers/:name/pull` | New entries. Query: `limit`, `wait`, `ack=true`, `from=latest`. | consume |
| `POST` | `/forms/:id/consumers/:name/ack` | Body `{ "cursor": "42" }`, optional `"expect"`. Only moves forward, cannot pass the latest entry. | consume |
| `POST` | `/forms/:id/consumers/:name/reset` | Body `{ "cursor": "beginning" \| "latest" \| "<cursor>" }` or `{ "back": N }`. Optional `"expect"`. See *Moving a cursor*. | consume |
| `DELETE` | `/forms/:id/consumers/:name` | Remove a consumer. | consume |

Consumer names: letters, numbers, `_`, `-`, `.`, up to 64 characters.

A *consume* key can call everything; a *read* key only the rows marked *read*.

Form objects include `site_id`, the id of the [website](dashboard.md#websites) the form belongs to. Submissions always contain every field, whatever the form's webhook and email *Fields to include* say.

Errors use one shape: `{ "error": { "code": "…", "message": "…" } }` with `401 unauthorized`, `403 forbidden` (key limited to another form) / `insufficient_permission` (read key), `404 form_not_found` / `consumer_not_found` / `not_found`, `400 invalid_cursor` / `invalid_since` / `invalid_consumer` / `invalid_reset` / `invalid_back` / `invalid_expect`, `405 method_not_allowed`, `409 cursor_conflict` (the `expect` value did not match).

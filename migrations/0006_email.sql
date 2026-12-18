-- One mail server per install (a single row). The password is write-only in the dashboard.
CREATE TABLE email_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    host TEXT NOT NULL DEFAULT '',
    port INTEGER NOT NULL DEFAULT 587,
    security TEXT NOT NULL DEFAULT 'starttls' CHECK (security IN ('tls', 'starttls', 'none')),
    username TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    from_address TEXT NOT NULL DEFAULT '',
    from_name TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL DEFAULT 0
);

-- Per-form notification settings. email_to is a JSON array of at most 5 addresses.
ALTER TABLE forms ADD COLUMN email_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE forms ADD COLUMN email_to TEXT NOT NULL DEFAULT '[]';
ALTER TABLE forms ADD COLUMN email_reply_to_field TEXT NOT NULL DEFAULT '';

CREATE TABLE email_deliveries (
    id TEXT PRIMARY KEY,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    submission_id TEXT,
    event TEXT NOT NULL DEFAULT 'submission.created',
    recipients TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    smtp_code INTEGER,
    error TEXT,
    next_attempt_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX idx_email_deliveries_due ON email_deliveries(status, next_attempt_at);
CREATE INDEX idx_email_deliveries_form_created ON email_deliveries(form_id, created_at);
CREATE INDEX idx_email_deliveries_submission ON email_deliveries(submission_id);

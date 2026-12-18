-- Websites: each holds its own mail server. Forms belong to one website.
CREATE TABLE sites (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '',
    smtp_host TEXT NOT NULL DEFAULT '',
    smtp_port INTEGER NOT NULL DEFAULT 465,
    smtp_security TEXT NOT NULL DEFAULT 'tls' CHECK (smtp_security IN ('tls', 'starttls', 'none')),
    smtp_username TEXT NOT NULL DEFAULT '',
    smtp_password TEXT NOT NULL DEFAULT '',
    from_address TEXT NOT NULL DEFAULT '',
    from_name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- The default website inherits the single mail server of 0.4.0 when one was saved.
INSERT INTO sites (id, name, domain, smtp_host, smtp_port, smtp_security, smtp_username, smtp_password, from_address, from_name, created_at, updated_at)
SELECT 'default', 'Default website', '',
  COALESCE((SELECT host FROM email_settings WHERE id = 1), ''),
  COALESCE((SELECT port FROM email_settings WHERE id = 1), 465),
  COALESCE((SELECT security FROM email_settings WHERE id = 1), 'tls'),
  COALESCE((SELECT username FROM email_settings WHERE id = 1), ''),
  COALESCE((SELECT password FROM email_settings WHERE id = 1), ''),
  COALESCE((SELECT from_address FROM email_settings WHERE id = 1), ''),
  COALESCE((SELECT from_name FROM email_settings WHERE id = 1), ''),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000;

-- No REFERENCES: SQLite refuses a foreign key with a non-NULL default in ADD COLUMN. The code keeps it intact.
ALTER TABLE forms ADD COLUMN site_id TEXT NOT NULL DEFAULT 'default';
CREATE INDEX idx_forms_site ON forms(site_id);

-- Which submission fields go out. Empty = all, otherwise a JSON array of field names.
ALTER TABLE forms ADD COLUMN email_fields TEXT NOT NULL DEFAULT '';
ALTER TABLE forms ADD COLUMN webhook_fields TEXT NOT NULL DEFAULT '';

-- Delete a form's submissions after this many days. 0 = keep forever (the behaviour before this migration).
ALTER TABLE forms ADD COLUMN retention_days INTEGER NOT NULL DEFAULT 0;

-- What an API key may do. read = forms, submissions and consumer status. consume = also pull, ack, reset and delete consumers.
-- Existing keys could already do all of that, so they become consume keys.
ALTER TABLE api_keys ADD COLUMN permission TEXT NOT NULL DEFAULT 'consume' CHECK (permission IN ('read', 'consume'));

-- Install-wide values. The install id lets the migrator recognise its own database and is shown in Settings.
CREATE TABLE app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
INSERT INTO app_meta (key, value) VALUES ('install_id', lower(hex(randomblob(8))));

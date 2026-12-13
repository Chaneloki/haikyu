ALTER TABLE messages ADD COLUMN lookup TEXT;
ALTER TABLE messages ADD COLUMN article TEXT;
ALTER TABLE outbox ADD COLUMN topic TEXT;
PRAGMA user_version=6;

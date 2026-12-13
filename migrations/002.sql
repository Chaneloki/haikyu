CREATE TABLE provider_calls(
 id INTEGER PRIMARY KEY, model TEXT NOT NULL, purpose TEXT NOT NULL,
 created INTEGER NOT NULL, status TEXT NOT NULL, hkd REAL NOT NULL,
 inputTokens INTEGER, outputTokens INTEGER, elapsed REAL
);
CREATE INDEX calls_by_date ON provider_calls(created);
CREATE TABLE request_keys(key TEXT PRIMARY KEY, digest TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
PRAGMA user_version=2;

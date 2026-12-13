CREATE TABLE profiles(version INTEGER PRIMARY KEY, body TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE events(id TEXT PRIMARY KEY, actor TEXT NOT NULL, source TEXT NOT NULL, scope TEXT NOT NULL, content TEXT NOT NULL, occurred INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE messages(id TEXT PRIMARY KEY REFERENCES events, reply TEXT REFERENCES messages, saved INTEGER NOT NULL DEFAULT 0);
CREATE TABLE memories(id TEXT PRIMARY KEY, owner TEXT NOT NULL, people TEXT NOT NULL, content TEXT NOT NULL, kind TEXT NOT NULL, occurred INTEGER NOT NULL, created INTEGER NOT NULL, source TEXT NOT NULL, event TEXT REFERENCES events, importance INTEGER NOT NULL, scope TEXT NOT NULL, confidence REAL NOT NULL, locked INTEGER NOT NULL DEFAULT 0, edited INTEGER NOT NULL DEFAULT 0, slot TEXT, replaced TEXT);
CREATE INDEX recall ON memories(owner,scope,replaced,occurred);
CREATE TABLE usage(id INTEGER PRIMARY KEY, event TEXT REFERENCES events, model TEXT NOT NULL, version INTEGER REFERENCES profiles, inputChars INTEGER, outputChars INTEGER, elapsed REAL, hkd REAL, created INTEGER);
PRAGMA user_version=1;

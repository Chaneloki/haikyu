CREATE TABLE media_items (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL,
 mode TEXT NOT NULL, video TEXT NOT NULL DEFAULT '', playlist TEXT NOT NULL DEFAULT '',
 actor TEXT NOT NULL, created INTEGER NOT NULL, saved INTEGER NOT NULL DEFAULT 0,
 seconds REAL NOT NULL DEFAULT 0, track INTEGER NOT NULL DEFAULT 0, played INTEGER,
 mime TEXT, UNIQUE(kind,url)
);
CREATE TABLE media_history (id TEXT PRIMARY KEY REFERENCES events, item TEXT NOT NULL REFERENCES media_items, seconds REAL NOT NULL, track INTEGER NOT NULL);
CREATE INDEX media_history_item ON media_history(item);
CREATE TABLE media_notes (id TEXT PRIMARY KEY REFERENCES events, item TEXT NOT NULL REFERENCES media_items, seconds REAL NOT NULL, track INTEGER NOT NULL, translation TEXT NOT NULL DEFAULT '');
CREATE INDEX media_notes_item ON media_notes(item);
CREATE TABLE media_speech_cache (
 id TEXT REFERENCES media_notes(id) ON DELETE CASCADE,
 voice TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(id,voice)
);
PRAGMA user_version=9;

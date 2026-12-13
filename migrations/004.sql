CREATE TABLE inbox(
 id TEXT PRIMARY KEY REFERENCES messages(id),
 requestKey TEXT UNIQUE NOT NULL, due INTEGER NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('waiting','running','done','failed')),
 error TEXT
);
CREATE INDEX inbox_stage ON inbox(stage,due);
CREATE TABLE outbox(
 id INTEGER PRIMARY KEY, due INTEGER NOT NULL, ja TEXT NOT NULL, zh TEXT NOT NULL,
 later INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE dialogue(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), boundary INTEGER NOT NULL, lastLater INTEGER NOT NULL DEFAULT 0
);
INSERT INTO dialogue(singleton,boundary) SELECT 1,coalesce(max(rowid),0) FROM events;
CREATE TRIGGER forget_turn AFTER DELETE ON memories BEGIN
 UPDATE dialogue SET boundary=(SELECT coalesce(max(rowid),0) FROM events);
 DELETE FROM outbox;
END;
CREATE TRIGGER correct_turn AFTER UPDATE OF content,scope,replaced ON memories BEGIN
 UPDATE dialogue SET boundary=(SELECT coalesce(max(rowid),0) FROM events);
 DELETE FROM outbox;
END;
PRAGMA user_version=4;

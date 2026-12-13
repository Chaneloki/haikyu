CREATE TABLE social_items (
  id TEXT PRIMARY KEY REFERENCES events(id),
  post TEXT REFERENCES social_items(id) ON DELETE CASCADE,
  parent TEXT REFERENCES social_items(id) ON DELETE SET NULL,
  translation TEXT,
  photo BLOB,
  saved INTEGER NOT NULL DEFAULT 0,
  mock INTEGER NOT NULL DEFAULT 0,
  request_key TEXT UNIQUE
);
CREATE INDEX social_thread ON social_items(post);
CREATE TABLE social_likes (
  post TEXT NOT NULL REFERENCES social_items(id) ON DELETE CASCADE,
  actor TEXT NOT NULL, created INTEGER NOT NULL,
  PRIMARY KEY(post,actor)
);
CREATE TABLE social_jobs (
  post TEXT PRIMARY KEY REFERENCES social_items(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES social_items(id) ON DELETE CASCADE,
  due INTEGER NOT NULL
);
PRAGMA user_version=7;

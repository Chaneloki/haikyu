CREATE TABLE IF NOT EXISTS media_analysis (
 item TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
 start REAL NOT NULL, end REAL NOT NULL,
 summary TEXT NOT NULL, source TEXT NOT NULL,
 uncertain INTEGER NOT NULL DEFAULT 1,
 created INTEGER NOT NULL,
 PRIMARY KEY(item,start,end,source)
);
CREATE INDEX IF NOT EXISTS media_analysis_item ON media_analysis(item,start,end);
PRAGMA user_version=11;

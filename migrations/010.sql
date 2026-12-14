CREATE TABLE media_cues (
 item TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
 track INTEGER NOT NULL DEFAULT 0,
 start REAL NOT NULL, end REAL NOT NULL,
 text TEXT NOT NULL, translation TEXT, speaker TEXT,
 source TEXT NOT NULL, uncertain INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(item,track,start,end,text)
);
CREATE INDEX media_cues_time ON media_cues(item,track,start);
CREATE TABLE media_watched (
 item TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
 track INTEGER NOT NULL DEFAULT 0,
 start REAL NOT NULL, end REAL NOT NULL,
 PRIMARY KEY(item,track,start,end)
);
CREATE TABLE media_diagnostics (
 item TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
 context TEXT NOT NULL DEFAULT '{}', lastAnalysis INTEGER, reason TEXT
);
CREATE TABLE media_analysis (
 item TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
 start REAL NOT NULL, end REAL NOT NULL,
 summary TEXT NOT NULL, source TEXT NOT NULL,
 uncertain INTEGER NOT NULL DEFAULT 1,
 created INTEGER NOT NULL,
 PRIMARY KEY(item,start,end,source)
);
CREATE INDEX media_analysis_item ON media_analysis(item,start,end);
PRAGMA user_version=10;

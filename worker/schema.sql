-- One row per record. A record is sent again (same key) as a session or game grows, and the
-- newest copy replaces the old one. `day` is the UTC day it last changed, which is what the
-- nightly export reads by.
CREATE TABLE IF NOT EXISTS rec (
  k       TEXT PRIMARY KEY,
  t       TEXT NOT NULL,
  pid     TEXT NOT NULL,
  day     TEXT NOT NULL,
  updated INTEGER NOT NULL,
  body    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS rec_day ON rec (day);
CREATE INDEX IF NOT EXISTS rec_updated ON rec (updated);

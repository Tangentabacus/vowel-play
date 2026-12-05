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

-- The weekly leaderboard: each player's best checked score per mode per week (named by its Monday, UTC).
CREATE TABLE IF NOT EXISTS weekly (
  week    TEXT NOT NULL,
  mode    TEXT NOT NULL,
  pid     TEXT NOT NULL,
  score   INTEGER NOT NULL,
  level   INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (week, mode, pid)
);
CREATE INDEX IF NOT EXISTS weekly_rank ON weekly (week, mode, score);

-- Games sent for the leaderboard. They show on the board as "checking" until the replay check
-- settles them. status: pending, ok (its score is now a checked score), bad (the replay didn't match)
CREATE TABLE IF NOT EXISTS runs (
  gid     TEXT PRIMARY KEY,
  pid     TEXT NOT NULL,
  week    TEXT NOT NULL,
  mode    TEXT NOT NULL,
  score   INTEGER NOT NULL,
  level   INTEGER NOT NULL,
  v       TEXT NOT NULL,
  body    TEXT NOT NULL,
  status  TEXT NOT NULL,
  reason  TEXT,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_status ON runs (status, updated);
CREATE INDEX IF NOT EXISTS runs_board ON runs (week, mode, status, pid);

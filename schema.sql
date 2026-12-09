-- arcade-highscores · D1 (SQLite) schema
-- Apply with:  npx wrangler d1 execute arcade-highscores --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS scores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  game       TEXT    NOT NULL,
  initials   TEXT    NOT NULL,
  score      INTEGER NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Covers the top-N query exactly: WHERE game = ? ORDER BY score DESC, id ASC
CREATE INDEX IF NOT EXISTS idx_scores_game_score ON scores (game, score DESC, id ASC);
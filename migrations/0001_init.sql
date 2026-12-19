CREATE TABLE players (
  player_id     TEXT PRIMARY KEY CHECK (player_id GLOB 'XO-[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]'),
  username      TEXT NOT NULL,
  username_slug TEXT NOT NULL UNIQUE,
  token_hash    TEXT NOT NULL,
  rank_score    INTEGER NOT NULL DEFAULT 1000,
  wins          INTEGER NOT NULL DEFAULT 0,
  losses        INTEGER NOT NULL DEFAULT 0,
  draws         INTEGER NOT NULL DEFAULT 0,
  matches       INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  best_streak   INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX idx_players_rank ON players (rank_score DESC);

CREATE TABLE matches (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id   TEXT NOT NULL REFERENCES players (player_id),
  opponent_id TEXT NOT NULL,
  variant     TEXT NOT NULL CHECK (variant IN ('classic', 'bolt')),
  outcome     TEXT NOT NULL CHECK (outcome IN ('win', 'loss', 'draw')),
  rank_delta  INTEGER NOT NULL,
  rank_after  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_matches_player ON matches (player_id, created_at DESC);

CREATE TABLE feedback (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id  TEXT NOT NULL REFERENCES players (player_id),
  category   TEXT NOT NULL,
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  message    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

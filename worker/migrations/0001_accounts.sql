CREATE TABLE players (
  id TEXT PRIMARY KEY,
  handle TEXT COLLATE NOCASE NOT NULL UNIQUE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE challenges (
  flow TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('register', 'login')),
  handle TEXT NOT NULL,
  player_id TEXT NOT NULL,
  challenge TEXT NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX challenges_expiry ON challenges(expires);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires);

CREATE TABLE attempts (
  day TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  started INTEGER NOT NULL,
  finished INTEGER,
  moves INTEGER CHECK(moves BETWEEN 1 AND 8),
  PRIMARY KEY(day, player_id)
) STRICT;
CREATE INDEX attempts_daily ON attempts(day, finished);

CREATE TABLE request_limits (
  key TEXT NOT NULL,
  minute INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(key, minute)
) STRICT;
CREATE INDEX request_limits_expiry ON request_limits(minute);

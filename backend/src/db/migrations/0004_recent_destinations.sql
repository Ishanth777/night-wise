CREATE TABLE IF NOT EXISTS recent_destinations (
  id               BIGSERIAL PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id         TEXT NOT NULL,
  name             TEXT NOT NULL,
  place_type       TEXT NOT NULL DEFAULT '',
  lat              DOUBLE PRECISION NOT NULL,
  lng              DOUBLE PRECISION NOT NULL,
  search_count     INTEGER NOT NULL DEFAULT 1,
  last_searched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, place_id)
);

CREATE INDEX IF NOT EXISTS recent_destinations_user_idx
  ON recent_destinations (user_id, last_searched_at DESC);

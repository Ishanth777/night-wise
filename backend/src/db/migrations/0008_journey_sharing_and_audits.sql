-- Sharing is opt-in and expires. Store only the latest position and a hash of the link token.
CREATE TABLE journey_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text UNIQUE NOT NULL,
  lat double precision, lng double precision,
  updated_at timestamptz,
  expires_at timestamptz NOT NULL,
  checkin_minutes integer NOT NULL CHECK (checkin_minutes BETWEEN 5 AND 60),
  next_checkin_at timestamptz NOT NULL,
  stopped_at timestamptz,
  contact_email text,
  notified_for timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_shares_owner ON journey_shares(user_id, expires_at);
CREATE TABLE lighting_audits (
  id bigserial PRIMARY KEY,
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  geom geometry(Point,4326) NOT NULL,
  condition text NOT NULL CHECK (condition IN ('working','out')),
  observed_at timestamptz NOT NULL,
  evidence text NOT NULL CHECK (char_length(evidence) BETWEEN 10 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_lighting_audits_geom ON lighting_audits USING gist(geom);

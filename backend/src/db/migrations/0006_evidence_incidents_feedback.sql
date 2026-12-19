-- Existing reports remain readable. New reports are moderated before scoring.
ALTER TABLE safety_reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE safety_reports ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE safety_reports ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'
  CHECK (verification_status IN ('unverified', 'verified', 'conflicting'));
ALTER TABLE safety_reports DROP CONSTRAINT IF EXISTS safety_reports_kind_check;
ALTER TABLE safety_reports ADD CONSTRAINT safety_reports_kind_check CHECK (kind IN
 ('harassment','poor_lighting','unsafe_isolated','no_footpath','construction','crowd_safe','other',
  'streetlight_out','road_obstruction','public_disturbance'));
CREATE INDEX IF NOT EXISTS idx_reports_active_expiry ON safety_reports(expires_score_at)
  WHERE status = 'published';
CREATE TABLE IF NOT EXISTS journey_feedback (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  journey_ref TEXT NOT NULL CHECK (journey_ref ~ '^j_[a-fA-F0-9]{32}$'),
  route_ref TEXT NOT NULL CHECK (route_ref ~ '^rt_[a-fA-F0-9]{16}$'),
  segment_ref INTEGER CHECK (segment_ref > 0),
  category TEXT NOT NULL CHECK (category IN ('lighting','open_places','activity','access','accuracy','usefulness')),
  value TEXT NOT NULL CHECK (value IN ('yes','no','unsure')),
  comment TEXT CHECK (char_length(comment) <= 500),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','conflicting')),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','reviewed','rejected')),
  UNIQUE (user_id, journey_ref, segment_ref, category)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_journey_category
  ON journey_feedback(user_id, journey_ref, category) WHERE segment_ref IS NULL;

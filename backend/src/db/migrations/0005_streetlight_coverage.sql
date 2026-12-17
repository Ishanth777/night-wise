-- BBMP lamp inventory keeps the legacy streetlights columns used by corridor
-- consumers, while adding a stable zone + pole key for repeatable imports.
ALTER TABLE streetlights
  ADD COLUMN IF NOT EXISTS zone TEXT,
  ADD COLUMN IF NOT EXISTS pole_id TEXT,
  ADD COLUMN IF NOT EXISTS lamp_type TEXT,
  ADD COLUMN IF NOT EXISTS wattage_w DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS n_lights INTEGER,
  ADD COLUMN IF NOT EXISTS road_cat TEXT,
  ADD COLUMN IF NOT EXISTS coloc_count INTEGER,
  ADD COLUMN IF NOT EXISTS source_provenance TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_streetlights_zone_pole
  ON streetlights (zone, pole_id)
  WHERE zone IS NOT NULL AND pole_id IS NOT NULL;

-- The geography expression index supports both ST_DWithin and KNN ordering in
-- the 10 m batched corridor sampling query. Keep the legacy geometry GiST too.
CREATE INDEX IF NOT EXISTS idx_lights_geog
  ON streetlights USING GIST ((geom::geography));

CREATE TABLE IF NOT EXISTS streetlight_coverage (
  cell_lat_min      DOUBLE PRECISION NOT NULL,
  cell_lon_min      DOUBLE PRECISION NOT NULL,
  cell_size_deg     DOUBLE PRECISION NOT NULL DEFAULT 0.0025,
  pole_count        INTEGER NOT NULL CHECK (pole_count >= 0),
  source            TEXT NOT NULL DEFAULT 'BBMP',
  verified          BOOLEAN NOT NULL DEFAULT TRUE,
  source_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  geom              GEOMETRY(Polygon, 4326) NOT NULL,
  PRIMARY KEY (cell_lat_min, cell_lon_min, cell_size_deg)
);
CREATE INDEX IF NOT EXISTS idx_streetlight_coverage_geom
  ON streetlight_coverage USING GIST (geom);

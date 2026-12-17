# NightWise Database Documentation

## Engine & Extensions
- **DBMS:** PostgreSQL 16 with **PostGIS 3.4** (`geography` and `geometry(Point|LineString, 4326)` with GiST spatial indexes).
- **Migrations:** Tracked in `schema_migrations` (`backend/src/db/migrations/0001_initial_schema.sql` through `0005_streetlight_coverage.sql`), applied via `./scripts/migrate.sh`.

## Core Tables & Current Dataset
| Table | Purpose | Current Rows |
|---|---|---|
| `streetlights` | Street lamp locations including the supplied BBMP inventory and other sources | Read from `data_sources` after `npm run ingest:streetlights` |
| `streetlight_coverage` | BBMP 0.0025-degree coverage cells | 3,920 in the supplied input; imported row count is database-dependent |
| `roads`, `road_segments`, `shops`, `emergency_locations` | OSM roads, segments, businesses and mapped support facilities | Database-dependent; query the active database |
| `safety_reports`, `safety_report_votes`, `users`, `refresh_tokens`, `saved_routes`, `route_details` | User reports, accounts, preferences, and saved journeys | Database-dependent; query the active database |
| `data_sources` | Ingestion provenance and row counts | Read from the active database |

## Spatial Query & Caching Notes
- Corridor queries use a per-request `TEMP TABLE seg_idx` joined against `streetlights`, `shops`, `safety_reports`, and `emergency_locations` using GiST bounding-box pre-filtering + exact `ST_DWithin(..., geography, radiusM)`.
- **Redis (`REDIS_URL`):** Used for rate limiting, recommendation response caching (`rec:equal-weights-v9:...`, 10-minute TTL when Google request-scoped data is not used), Nominatim public rate-limit coordination, and monthly Google Places request allowance tracking.

# NightWise Database Documentation

## Engine & Extensions
- **DBMS:** PostgreSQL 16 with **PostGIS 3.4** (`geography` and `geometry(Point|LineString, 4326)` with GiST spatial indexes).
- **Migrations:** Tracked in `schema_migrations` (`backend/src/db/migrations/0001_initial_schema.sql`, `0002_hours_evaluator.sql`, `0003_profile_prefs_votes.sql`), applied via `./scripts/migrate.sh`.

## Core Tables & Current Dataset
| Table | Purpose | Current Rows |
|---|---|---|
| `streetlights` | Street lamp locations (`bbmp_streetlights` verified + `osm_overpass_streetlamps`) | 197,264 |
| `roads` | OSM road network with class and raw tags (`surface`, `lit`, etc.) | 279,660 |
| `road_segments` | Pre-split road segments | 358,279 |
| `shops` | OSM POIs/businesses with categories and `opening_hours` | 42,385 |
| `emergency_locations` | Police stations, hospitals, and clinics | 1,364 |
| `safety_reports` | User-submitted hazard reports (`status`, `severity`, `trust_score`, `geom`) | 5 |
| `safety_report_votes` | Confirm/deny votes per user and report | 0 |
| `users` / `refresh_tokens` | User accounts, preferences, and rotating JWT refresh tokens | 6 / 17 |
| `saved_routes` / `route_details` | User-saved routes (max 2) and 24-hour archived route payloads | 0 / 8 |
| `data_sources` | Ingestion provenance and row counts | 4 |

## Spatial Query & Caching Notes
- Corridor queries use a per-request `TEMP TABLE seg_idx` joined against `streetlights`, `shops`, `safety_reports`, and `emergency_locations` using GiST bounding-box pre-filtering + exact `ST_DWithin(..., geography, radiusM)`.
- **Redis (`REDIS_URL`):** Used for rate limiting, recommendation response caching (`rec:equal-weights-v9:...`, 10-minute TTL when Google request-scoped data is not used), Nominatim public rate-limit coordination, and monthly Google Places request allowance tracking.

# NightWise System Architecture

## Overview
NightWise follows a three-tier client–API–spatial-data architecture:
1. **Client (`app/`):** Flutter application targeting Web, Android, iOS, and macOS using Riverpod for state management, `go_router` for navigation, `dio` for HTTP with JWT refresh-token rotation, and MapLibre GL (`maplibre_gl` on native, `nightwise_map.js` bridge on web) for map rendering.
2. **API & Scoring Backend (`backend/`):** Node.js 20+ / Express 4 / TypeScript service with Zod request validation, Pino structured logging, Helmet security headers, and Redis-backed rate limiting.
3. **Infrastructure (`infra/`):** Docker Compose running PostgreSQL 16 + PostGIS 3.4, Redis, and Valhalla with pre-built Bengaluru routing tiles.

## Recommendation Pipeline
`POST /api/routes/recommend` executes:
1. **Validation & Service-Area Guard:** Rejects coordinates outside the Bengaluru bounding box (`422 OUT_OF_SERVICE_AREA`).
2. **Candidate Generation (`valhalla.ts`):** Requests primary + up to 3 alternate routes from Valhalla (`pedestrian` or `auto`) protected by an Opossum circuit breaker.
3. **Traffic Enrichment (`google-routes.ts`):** For `vehicle` mode (`car` → `DRIVE`, `two_wheeler` → `TWO_WHEELER`), queries Google Routes API v2 (`TRAFFIC_AWARE`) in parallel using sampled via-waypoints along each candidate. Falls back to Valhalla static durations on error or if `GOOGLE_MAPS_API_KEY` is unset.
4. **Segmentization & Corridor Queries (`ranking.service.ts`, `geodata.service.ts`):** Splits each candidate into ≤ 250 m segments and runs batched PostGIS `ST_DWithin` queries for streetlights, shops, community reports (within 100 m), emergency locations, and road classes.
5. **Pure Scoring Engine (`scoring/engine.ts`, `scoring/aggregate.ts`):**
   - Evaluates 5 equal-weight indicators (`shops`, `lights`, `emergency`, `activity`, `community`; `20%` each).
   - Daylight is determined from solar elevation at the route origin; lighting is relevant only below `-3°`. During daytime, street lighting is excluded and its weight is distributed equally among the remaining five active indicators (`20%` each), with `darkPenalty = 0`.
   - A missing lighting observation is unknown, not darkness. It adds no dark-stretch penalty and is surfaced as unverified lighting; measured zero coverage remains a poor observation.
   - Any missing/`limited_data` indicator has its weight distributed equally among available indicators and emits a `weights_redistributed:<keys>` warning.
   - Aggregates segment scores using length-weighted mean, 85th-percentile worst-tail risk penalty (`gamma`), measured dark-stretch penalty (night only), and an endpoint penalty only when the endpoint segment is in the lowest quartile and at least 5 points below the route base.
6. **Pruning & Labeling:** Deduplicates near-identical geometries, applies mode-specific detour budgets, and assigns `safest`, `fastest`, `balanced`, and `alternative` labels.

# NightWise

Safety-aware night navigation for Bengaluru. NightWise generates real walking and vehicle (`car` / `two_wheeler`) routes via Valhalla, enriches vehicle travel times with live traffic via Google Routes API, and ranks candidate routes using environmental activity and support signals—**open businesses**, **street lighting** (the supplied BBMP inventory and coverage grid, with OSM `lit` fallback), **emergency access**, **estimated footfall**, **community safety reports**, and **mapped cameras**.

> NightWise safety scores are environmental estimates based on available indicators, not guarantees of personal safety. Missing data is shown honestly; its weightage is distributed equally among available indicators and disclosed to the user.

---

## 1. Project Overview
NightWise helps pedestrians, two-wheeler riders, and drivers in Bengaluru choose safer routes—especially after dark—without blindly optimizing for shortest travel time alone.

## 2. Problem Statement
Conventional navigation apps optimize primarily for minimum distance or travel time, often routing travelers through unlit, isolated, or low-activity streets at night.

## 3. Objectives
- Rank real route alternatives using transparent, explainable environmental safety indicators.
- Combine verified civic streetlight inventories (BBMP), OpenStreetMap (OSM) road/POI data, Google Places opening hours, and community safety reports.
- Provide accurate traffic-aware ETAs for cars and two-wheelers via Google Routes API.
- Visualize segment-level safety directly on the map (green / orange / red) and explain score breakdowns in plain language.

## 4. Core Features
- **Equal-weight safety scoring (6 active indicators):** Open businesses, street lighting, emergency access, estimated footfall, community reports, and mapped cameras (`1/6` each at night; daytime removes lighting and redistributes across the five active indicators).
- **Dynamic weight redistribution:** Missing indicators are never fabricated or scored as zero; their weightage is redistributed equally among active indicators with an explicit notice in the UI.
- **Sun-aware street-light exclusion:** Lighting matters only while solar elevation is below `-3°` at the route origin. Unknown lighting remains unknown and adds no dark-stretch penalty; only measured coverage creates that penalty.
- **Traffic-aware travel times:** Optional Google Routes API (`DRIVE` / `TWO_WHEELER`, `TRAFFIC_AWARE`) integration on top of Valhalla geometry.
- **Segment-level safety map:** Selected routes render segment-by-segment in theme-matched green (≥ 70), orange (40–69), and coral-red (< 40).
- **Full Bengaluru place search:** Google Places (`searchText` restricted to the Bengaluru bounding box) with debounced live auto-suggestions and persistent recent searches, falling back to Photon / Nominatim.
- **Community reports & voting:** Users can report hazards (e.g., poor lighting, harassment, construction) and confirm/deny nearby reports; new reports are published immediately and reduce the affected segment's community score.
- **Emergency lookup:** Nearby police stations and hospitals/clinics with one-tap call links.

## 5. Screenshots
Reference UI screenshots are stored in `screenshots/` and `ui.png`.

## 6. System Architecture
```
Flutter App (Web / Android / iOS / macOS — MapLibre GL)
        │ HTTPS / JSON (JWT + Rotating Refresh Tokens)
        ▼
Express API (Node 20+ / TypeScript / Zod)
        ├──► Valhalla (Self-hosted)      ── Candidate route geometries
        ├──► Google Routes API (Optional)── Live traffic durations (DRIVE / TWO_WHEELER)
        ├──► Google Places API (Optional)── Live opening hours & Bengaluru place search
        ├──► PostgreSQL + PostGIS        ── BBMP streetlights, OSM roads/shops/emergency, reports
        ├──► Redis                       ── Rate limiting, response cache, Google request allowance
        └──► Photon / Nominatim          ── Fallback geocoding
```
See [ARCHITECTURE.md](ARCHITECTURE.md) for full details.

## 7. Application Workflow
1. User signs in or registers (JWT access + rotating refresh token).
2. User selects origin (GPS, map center, or map pin) and destination (Google Places auto-suggest, recent searches, or map pin).
3. User chooses travel mode (`Walk` or `Vehicle` → `Car` / `Two-wheeler`), safety-vs-time preference, and departure time.
4. Backend fetches Valhalla candidate routes, enriches vehicle durations with Google Routes traffic (if configured), slices routes into ≤ 250 m segments, queries PostGIS corridor data + optional Google Places hours, and scores/labels routes (`Safest`, `Fastest`, `Balanced`, `Alternative`).
5. User inspects color-coded route segments on the map, opens **Safety Details** for indicator breakdowns, or starts turn-by-turn navigation preview.

## 8. Feature Descriptions
- **Home & Planner (`app/lib/features/home/`):** MapLibre map, start/destination pickers, mode & vehicle toggles, safety-vs-time slider, departure time picker.
- **Search (`app/lib/features/search/`):** 300 ms debounced live auto-suggestions (2+ chars), recent searches persisted in `SharedPreferences`, coordinate entry, and map-pin fallback.
- **Routes & Safety Details (`app/lib/features/routes/`, `app/lib/features/safety/`):** Segment-colored map polylines, trade-off summaries, per-indicator bars, weight-redistribution notices, and weakest-stretch breakdown.
- **Community Reports & Emergency (`app/lib/features/report/`, `app/lib/features/community/`, `app/lib/features/emergency/`):** Hazard reporting, nearby report voting, and nearest police/hospital directory.

## 9. Project Structure
```
night-wise/
├── app/                   # Flutter client (lib/, test/, web/, android/, ios/)
├── backend/               # Node.js + TypeScript Express API
│   └── src/
│       ├── api/           # Routes, middleware, Zod schemas
│       ├── config/        # Env validation & scoring tunables
│       ├── db/            # Pool & SQL migrations
│       ├── integrations/  # Valhalla, Google Places, Google Routes
│       ├── jobs/          # OSM & BBMP streetlight ingestion
│       ├── repositories/  # PostgreSQL data access
│       ├── scoring/       # Pure I/O-free safety scoring engine
│       └── services/      # Ranking, geodata, geocode, auth, emergency
├── data/                  # Bengaluru OSM extracts, GeoJSON streetlights, Valhalla tiles
├── docs/                  # Supplemental setup & checklist docs
├── infra/                 # Docker Compose (Postgres/PostGIS, Redis, Valhalla)
├── scripts/               # Migrations, BBMP PDF extractor, web server, smoke tests
└── street_light_data/     # Source BBMP PDFs & ward TSV
```

## 10. Installation Prerequisites
- Docker & Docker Compose
- Node.js ≥ 20 and npm
- Flutter ≥ 3.22 (tested on Flutter 3.50.1 / Dart 3.x)
- Python 3 (for `scripts/extract-bbmp-streetlights.py` and `scripts/serve_web.py`)

## 11. Setup Instructions
See [SETUP_GUIDE.md](SETUP_GUIDE.md) for step-by-step instructions. Quick start:
```bash
docker compose --env-file .env -f infra/docker-compose.yml up -d
./scripts/migrate.sh
cp backend/.env.example backend/.env
cd backend && npm install && npm run dev
```

## 12. Configuration Instructions
Configure `backend/.env` from `backend/.env.example`. Never commit `.env` files or real API keys.

## 13. Environment Variable Documentation
| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL/PostGIS connection URI | Required |
| `REDIS_URL` | Redis connection URI | `redis://localhost:6379` |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | Auth signing secrets (min 16 chars) | Required |
| `VALHALLA_URL` | Valhalla routing engine URL | `http://localhost:8002` |
| `MAP_PROVIDER` | `osm` or `google` | `osm` |
| `GOOGLE_PLACES_API_KEY` | Optional Google Places API (New) key | Unset |
| `GOOGLE_MAPS_API_KEY` | Optional Google Routes API key for live traffic | Unset |
| `PLACES_ENABLED` | Enable Google Places (`true`/`false`) | `false` |
| `STREETLIGHTS_GEOJSON_PATH` | Path to GeoJSON streetlight dataset | Unset |

## 14. How to Run the Application
- **Backend:** `cd backend && npm run dev` (listens on port `3000`).
- **Flutter Web:** `cd app && flutter build web && python3 ../scripts/serve_web.py 8080` (open `http://localhost:8080`).
- **Flutter Mobile:** `cd app && flutter run` (or `--dart-define=NIGHTWISE_API_URL=http://<host>:3000/api` for physical devices).

## 15. How to Run Tests
See [TESTING_GUIDE.md](TESTING_GUIDE.md).
- Backend unit tests: `cd backend && npm test`
- Backend integration tests (requires running infra): `cd backend && npm run test:integration`
- Flutter tests & analyzer: `cd app && flutter test && flutter analyze`

## 16. API Documentation
See [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## 17. Database Information
PostgreSQL 16 + PostGIS 3.4 with GiST spatial indexes. The supplied BBMP inventory contains **219,344 unique pole keys** and **3,920 coverage cells** after deduplication; the ingest job stamps the actual imported count in `data_sources`. Other loaded table counts depend on the local database. See [DATABASE_DOCUMENTATION.md](DATABASE_DOCUMENTATION.md).

## 18. External Integrations
- **Valhalla:** Primary route geometry engine (self-hosted).
- **Google Routes API v2:** Optional live traffic duration for `DRIVE` and `TWO_WHEELER`.
- **Google Places API (New):** Optional opening hours and Bengaluru place search.
- **Photon / Nominatim:** Fallback geocoding when Google Places is disabled.

## 19. Troubleshooting
- **Browser shows old web UI:** Run `cd app && flutter build web` and hard-refresh (`Cmd + Shift + R`).
- **Map zooms while scrolling route list:** Fixed with `PointerInterceptor` in `routes_screen.dart` (requires rebuilt `build/web`).
- **Android USB device not detected:** Install Android Studio / Android SDK `platform-tools`, enable USB debugging, and run `adb reverse tcp:3000 tcp:3000`.

## 20. Known Limitations
- Service area is restricted to the Bengaluru bounding box (`77.30–77.90°E`, `12.70–13.25°N`).
- Footfall (`activity`) is a time-of-day, road-class, and nearby-shop density model estimate (Google Maps does not expose a public street footfall API).
- Mobile native builds require Android SDK (Android) or full Xcode + CocoaPods (iOS).

## 21. Future Improvements
- Admin moderation dashboard for community reports.
- Automated periodic refresh of BBMP streetlight and OSM datasets.
- Live turn-by-turn voice guidance and background GPS tracking on native mobile builds.

## 22. Contributors
Maintained by the NightWise project team.

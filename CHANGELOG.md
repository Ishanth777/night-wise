# Changelog

## 2026-12-13
### Added
- **BBMP Streetlight Ingestion:** Added `scripts/extract-bbmp-streetlights.py` to parse 4 BBMP PDFs and ward TSV from `street_light_data/`, generating `data/streetlights-bbmp.geojson` (191,192 unique lamps) and `data/streetlights-wards.json` (198 wards), imported into PostGIS (`streetlights`, `verified = true`).
- **Google Routes Traffic Integration:** Added `backend/src/integrations/google-routes.ts` (`DRIVE` and `TWO_WHEELER` with `TRAFFIC_AWARE`) and `GOOGLE_MAPS_API_KEY` env support.
- **Safety-Colored Route Segments:** Added `Geo.slicePolyline` and `Geo.safetyHexColor` (`#9CCB26`, `#F0AA3C`, `#E85D4A`) rendered in `night_map_native.dart`, `night_map_web.dart`, and `nightwise_map.js`.
- **Recent Destination Searches & Live Auto-Suggest:** Added `SharedPreferences` recent-search persistence and 300 ms debounced 2+ character auto-suggestions in `app/lib/features/search/search_screen.dart`.
- **Documentation Suite:** Updated `README.md` and added `ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `DATABASE_DOCUMENTATION.md`, `SETUP_GUIDE.md`, `TESTING_GUIDE.md`, `CHANGELOG.md`, and `PROJECT_AUDIT_REPORT.md`.

### Changed
- **Equal-Weight 5-Indicator Scoring:** Removed `road_quality` from active scoring (`0` weight) and set equal weights (`1/5`) across `shops`, `lights`, `emergency`, `activity`, and `community` in `backend/src/config/scoring.ts`.
- **Missing-Data Redistribution & Daytime Mode:** Excluded street lighting during daytime (6:00 AM – 6:00 PM IST), set `darkPenalty = 0`, redistributed missing/daytime weights equally among active indicators, and computed confidence over active indicators.
- **Footfall Estimation:** Updated `normalizeActivity` and `geodata.service.ts` to combine road-class base, hour-of-day factor, and nearby shop density instead of always reporting `limited_data`.
- **Community Reports:** Restored `85` no-report baseline and fixed `normalizeReports` so user reports decrease the area's safety score proportional to severity/trust. Widened `reportsQuery` corridor to 100 m, set `reportCapRaw = 4`, and changed `createReport` status to `published` so submitted reports take effect immediately.
- **Full Bengaluru Search:** Expanded Google Places `searchText` to `pageSize: 15` restricted to the Bengaluru bounding box with `formattedAddress`.

### Fixed
- **Unsteady Map Pan/Zoom on Web:** Fixed `nightwise_map.js` re-centering on every widget rebuild instead of only when `state.fit` is true.
- **Route Panel Scroll Zoom Leak:** Added `PointerInterceptor` around `routes_screen.dart` panels and top controls so scrolling route options does not zoom the MapLibre canvas underneath.
- **Duplicate Search Request on Submit:** Cancelled pending debounce timer inside `_search()` in `search_screen.dart`.
- **Test Mock Compatibility:** Added fallback `serviceBbox` in `google-places.ts` and `geocode.service.ts` for unit test mocks.

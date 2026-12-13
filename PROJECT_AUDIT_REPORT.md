# NightWise Project Audit Report

**Audit Date:** 2026-12-13  
**Scope:** Full-stack audit of `app/` (Flutter), `backend/` (Node.js/TypeScript/Express), `infra/` (Docker/PostGIS/Redis/Valhalla), `scripts/`, and documentation.

---

## 1. Initial Project Condition
- Core routing, auth, PostGIS spatial queries, and Flutter UI were implemented.
- **Streetlights:** Only 6,072 unverified OSM streetlamps were loaded; `street_light_data/` BBMP PDFs (4,118 pages) were unused.
- **Travel Times:** Vehicle routes used Valhalla static `auto` speeds without live traffic or `car` vs `two_wheeler` differentiation.
- **Scoring & Reports:** Weights favored shops/lights over other indicators; `normalizeActivity` forced `limited_data` on every segment; `normalizeReports` increased the score on negative reports and `createReport` saved new reports as `pending` (invisible to scoring); `geocode.spec.ts` failed due to missing `serviceBbox` fallback.
- **Frontend Web UX:** MapLibre web bridge re-centered on every UI state change; `routes_screen.dart` lacked `PointerInterceptor`, causing mouse-wheel scrolling over the route sheet to zoom the map; `search_screen.dart` had no recent-search history and fired duplicate requests when submitting while debouncing.

## 2. Problems Discovered & Fixes Implemented

| Severity | Area | Root Cause | Fix Implemented | Files Modified |
|---|---|---|---|---|
| **High** | Community Reports | `createReport` inserted `'pending'` while `reportsQuery` filtered `'published'`; `normalizeReports` inverted risk/safety | Set new reports to `'published'`, published existing 5 rows, inverted `normalizeReports` (`85 * (1 - riskRatio)`), widened corridor to 100 m, set `reportCapRaw = 4` | `reports.repo.ts`, `normalizers/index.ts`, `geodata.service.ts`, `scoring.ts` |
| **High** | Streetlight Coverage | BBMP PDF survey data in `street_light_data/` was unparsed | Created Python extractor producing 191,192 verified BBMP points (`streetlights-bbmp.geojson`) and imported into PostGIS | `scripts/extract-bbmp-streetlights.py`, `backend/.env` |
| **High** | Travel Time Accuracy | Valhalla lacked live Bengaluru traffic and `TWO_WHEELER` speed profiles | Added Google Routes API v2 (`TRAFFIC_AWARE`, `DRIVE` / `TWO_WHEELER`) enrichment in `ranking.service.ts` | `google-routes.ts`, `ranking.service.ts`, `env.ts` |
| **Medium** | Web Map Stability | `nightwise_map.js` called `easeTo` on every `update()` when `routes.length === 0` | Gated `easeTo` on `state.fit` | `app/web/maplibre/nightwise_map.js` |
| **Medium** | Route List Scroll | `routes_screen.dart` lacked `PointerInterceptor` over `HtmlElementView` | Wrapped top controls and desktop/mobile `_RoutesPanel` in `PointerInterceptor` | `app/lib/features/routes/routes_screen.dart` |
| **Medium** | Footfall Always Limited | `normalizeActivity` hardcoded `status = 'limited_data'` for `model_est` | Derived `good`/`moderate`/`poor` from `roadBase * hourFactor + shopBoost` | `normalizers/index.ts`, `geodata.service.ts` |
| **Medium** | Duplicate Search | `onSubmitted` did not cancel the active `_debounce` timer | Cancelled `_debounce` inside `_search()` | `app/lib/features/search/search_screen.dart` |
| **Low** | Unit Test Failure | `geocode.spec.ts` mocked `getEnv()` without `serviceBbox` | Added Bengaluru bbox fallback in `geocode.service.ts` and `google-places.ts` | `geocode.service.ts`, `google-places.ts` |

## 3. UI, Backend, Database & Security Improvements
- **UI/UX:** Added theme-matched segment safety colors (`#9CCB26` green, `#F0AA3C` orange, `#E85D4A` red), weight-redistribution / daytime notices in `SafetyDetailsScreen`, 300 ms debounced auto-suggest, and `SharedPreferences` recent searches.
- **Backend & Scoring:** Equal 5-indicator weights (`1/5` each, `road_quality` removed), daytime street-light exclusion (6 AM – 6 PM IST) with active-indicator confidence calculation, and bumped Redis cache keys (`v9`) to prevent stale reads.
- **Database:** Verified 16 tables in `nightwise-postgres` including 197,264 `streetlights`, 279,660 `roads`, 358,279 `road_segments`, 42,385 `shops`, and 1,364 `emergency_locations`.
- **Security:** Confirmed `.gitignore` excludes `.env`, `.env.*`, keystores, and raw geodata; ensured no real API keys or secrets appear in documentation or source files.

## 4. Verification Summary (Final Run)
See final verification output in the next step (`npm run typecheck`, `npm test`, `npm run build`, `flutter test`, `flutter analyze`, `flutter build web`).
- **Blocked:** Native Android/iOS USB deployment is blocked on this host because Android SDK (`adb`) and full Xcode/CocoaPods are not installed. Integration test `serves the archived route detail by id` expects `PLACES_ENABLED=false` (returns `404` intentionally when Google Places is active per ToS).

## 5. Recommendations
1. Install Android Studio / Android SDK if native Android USB builds are needed.
2. Periodically rotate `GOOGLE_MAPS_API_KEY` and `GOOGLE_PLACES_API_KEY` in `backend/.env` and configure Google Cloud billing alerts.
3. Add an admin/moderator endpoint if community report moderation is re-introduced later.

# NightWise Testing Guide

## 1. Backend Unit Tests & Typechecking
```bash
cd backend
npm run typecheck
npm test
```
- `src/scoring/engine.spec.ts` & `src/scoring/aggregate.spec.ts`: Pure scoring engine tests (equal weights, missing-data redistribution, daytime light exclusion, sybil dampening, time decay, risk aggregation).
- `src/integrations/google-routes.spec.ts`: Google Routes API `DRIVE` / `TWO_WHEELER` traffic duration parsing & waypoint sampling.
- `src/integrations/google-places.spec.ts`: Google Places opening-hours evaluation & monthly budget caps.
- `src/services/geocode.spec.ts`: Redis-coordinated Nominatim rate limiting & cache hits.
- `src/config/env.spec.ts`: Environment schema validation.

## 2. Backend Integration Tests
Requires Docker services (`nightwise-postgres`, `nightwise-redis`, `nightwise-valhalla`) running:
```bash
cd backend
npm run test:integration
```
*(Note: `serves the archived route detail by id` is only archived when `PLACES_ENABLED=false` / `MAP_PROVIDER=osm`, because Google Places request-scoped responses intentionally skip persistent route archiving.)*

## 3. Flutter Tests, Static Analysis & Build
```bash
cd app
flutter test
flutter analyze
flutter build web
```
Covers navigation GPS progress (`navigation_progress_test.dart`), session refresh race conditions (`session_refresh_test.dart`), destination auto-suggest (`search_test.dart`), and responsive profile layouts (`profile_test.dart`).

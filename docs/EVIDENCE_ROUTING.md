# Evidence-aware routing

## Architecture and assessment

Flutter and Riverpod continue to own planning, maps, route selection, navigation and profile state. Express validates requests and calls Valhalla for candidates. PostGIS supplies corridor observations and the pure scoring module evaluates segments. The ranking service aggregates segments, applies detour limits and returns geometry and explanations. Redis caches results and limits requests. Optional Google integrations remain optional.

The existing database contains users and refresh tokens, roads and road segments, shops, streetlights and coverage, emergency locations, safety reports and votes, saved routes, recent destinations, route details and caches. Existing API groups cover authentication, routes, reports, emergency lookup, place search and profile settings. Existing Flutter screens cover onboarding, splash, authentication, planning, search, routes, safety details, navigation, journey completion, reporting, community, emergency, saved routes and profile.

The main compatibility changes are moderated report publication, explicit unavailable assessments and new evidence fields. Older clients should check `assessmentAvailable` before displaying a numeric score. New preference fields are optional.

The former engine blended observations with class priors, assigned a positive value to an empty report list and mixed confidence into the final score. This made incomplete data look more certain and could conceal poor observations. The revised engine scores usable normalized evidence directly. Missing and inapplicable indicators receive zero effective weight. An all-missing segment has no assessment, and clients display a dash. Numeric zero remains in the legacy JSON field for compatibility, alongside `assessmentAvailable: false`.

## Method

For available indicators, divide each configured weight by the sum of available weights, then sum value × effective weight. Each indicator exposes its value, effective weight, contribution, confidence contribution, source, evidence status and timestamp when known. Confidence uses configured weights, including missing indicators as zero confidence. Daytime lighting is excluded from both denominators. Confidence is reported separately.

The route base is the length-weighted mean of supported segments. A lower-tail penalty retains the configured walking or driving gamma. A lighting penalty applies only to measured official or verified coverage at night. A weak endpoint penalty is also retained. Routes with a substantial fraction of segments lacking usable configured indicator weight are capped at the configured low-data score. This coverage rule is independent of confidence. These points describe mapped environmental activity and support and cannot guarantee safety.

Opening hours are evaluated for estimated passing times. Unknown schedules are excluded. Activity estimates remain labelled inferred. Published reports decay with age, are discounted within geographic cells and have a bounded unverified contribution. Conflicting reports do not contribute risk. No report is evidence of safety merely because no reports exist. Temporary incidents expire after 24 hours and other categories after 60 days. Existing records may have unknown expiry or source dates.

See [the synthetic before-and-after comparison](SCORING_COMPARISON.md). Regenerate it from `backend` with `npx tsx scripts/compare-scoring.ts`.

## Features and API

All endpoints below require a bearer token except public report creation and nearby report lookup, which accept optional authentication.

| Endpoint | Behavior |
| --- | --- |
| POST /api/routes/recommend | Existing journey request, with optional `userPrefs.priorities`. Returns route and segment evidence, score, confidence and route penalty explanation. |
| POST /api/routes/compare-times | `{journey, departureTimes}` with two or three distinct ISO timestamps with offsets within 24 hours. Returns one recommendation per time in input order. |
| PATCH /api/me/settings | Accepts `priorities` with lights, shops, activity, emergency, isolation, duration and distance in 0–1, or null to reset. |
| POST /api/reports | Validates kind, severity, coordinates and optional note. New reports await moderation and include expiry and verification metadata. |
| GET /api/reports/nearby | Returns published, unexpired reports with fuzzed coordinates. |
| POST /api/reports/:id/moderate | Moderator or admin only. Accepts published/rejected decision and optional verified flag and note. |
| POST /api/me/journey-feedback | Accepts journeyRef, routeRef, optional segmentRef, category, yes/no/unsure value and optional comment. Duplicate category submissions return 409. Feedback is pending review. |

Preference utility ranks options separately from environmental points. Route labels retain their environmental and duration meanings. The app provides preference controls and reset, departure comparison, route and segment explanations, incident reporting and optional journey feedback.

## Database

Migration `0006_evidence_incidents_feedback.sql` adds report update and verification metadata, extends categories, indexes active expiry and creates the private journey feedback table with uniqueness checks. Migration 0007 aligns the feedback route reference constraint with the existing 20-digit route IDs. Feedback contains opaque references and no GPS history. The migration runner uses a migration ledger, advisory lock and transaction per migration.

## Run and verify

Start the services described in [SETUP.md](SETUP.md), then run from `backend`

```powershell
npm install
npm run migrate
npm run typecheck
npm test
$env:RUN_INTEGRATION = '1'
npx vitest run src/__tests__/integration --testTimeout 120000 --hookTimeout 120000
npm run dev
```

From `app`

```powershell
flutter pub get
flutter analyze --no-fatal-infos
flutter test
flutter run --dart-define=NIGHTWISE_API_URL=http://YOUR_HOST:3030/api
```

Use the actual API address reachable from the phone and the project’s existing mobile launch settings in [MOBILE_LAUNCH.md](MOBILE_LAUNCH.md). Integration tests require PostGIS, Redis, Valhalla and ingested Bengaluru data. Run against a development database. Optional network tests require `RUN_NETWORK_TESTS=1`.

## Limitations

Mapped lights do not establish that a lamp is currently working. Published schedules do not verify that a business is open. Camera mapping is incomplete and cannot establish surveillance coverage. Several indicators have no source timestamp and display unknown. Feedback is queued for review and does not automatically change scores. The comparison endpoint evaluates times sequentially and can take longer than a single route request. Route generation can return fewer distinct alternatives where the routing service has limited options. Physical-device GPS and live third-party integrations require separate verification.

## Verification

The backend typecheck and build passed, along with 64 unit tests. The local PostGIS, Redis and Valhalla integration suite passed 15 tests with one optional network test skipped. Migrations 0006 and 0007 applied to the local development database and a repeat migration run made no changes. Flutter analysis passed with informational lint messages, 34 Flutter tests passed, and the Android debug APK built successfully. The APK is at `app/build/app/outputs/flutter-apk/app-debug.apk`. Physical-device end-to-end testing remains outstanding.

## Changed files

Backend changes cover `src/scoring/`, ranking and geodata services, API routes, schemas and rate limiting, report persistence, the migration runner and migrations 0006–0007, configuration, integration tests and the comparison script. Flutter changes cover models, route requests and providers, route comparison, safety details, navigation, journey completion, reporting, home, theme and map widgets. New widgets provide departure comparison, preferences and feedback. The web map styling and documentation were also updated. See [the working-tree file list](WORKTREE_FILES.md) for individual files, including pre-existing edits.

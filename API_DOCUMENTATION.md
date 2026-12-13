# NightWise API Documentation

Base URL: `http://localhost:3000/api` (development)

All authenticated endpoints require `Authorization: Bearer <accessToken>`. Errors follow:
```json
{ "error": { "code": "ERROR_CODE", "message": "Human-readable description" } }
```

## Authentication (`/api/auth`)
- `POST /api/auth/register` — Register a new user (`email`, `password`, `displayName`). Returns user + token pair.
- `POST /api/auth/login` — Authenticate with `email` and `password`. Returns `accessToken` and `refreshToken`.
- `POST /api/auth/refresh` — Rotate `refreshToken` and issue a new token pair.
- `POST /api/auth/logout` — Revoke the current `refreshToken`.
- `DELETE /api/auth/account` *(auth)* — Permanently delete the authenticated user account.

## Routes (`/api/routes`)
- `POST /api/routes/recommend` *(auth, rate-limited)* — Compute and rank safe routes.
  - **Body:** `{ origin: { lat, lng }, destination: { lat, lng }, mode: "walk" | "vehicle", vehicleType?: "car" | "two_wheeler", departureTime: ISO8601, userPrefs: { safetyVsTime: 0..1 } }`
  - **Response:** `{ data: { requestId, mode, computedFor, routes: [...], dataHealth, disclaimer, meta } }`
  - Each route includes `routeId`, `label`, `summary` (`distanceM`, `durationS`, `safetyScore`, `confidence`, `safetyGrade`, `tradeOff`), `geometry` (GeoJSON `LineString`), `indicators`, `segments`, `warnings`, and `dataHealth`.
- `GET /api/routes/:routeId` *(auth)* — Retrieve archived route details (available when Google Places request-scoped content was not used).
- `GET /api/routes/upstream-health` — Returns Valhalla circuit-breaker status (`{ data: { routingEngine: { open } } }`).

## Places (`/api/places`)
- `GET /api/places/search?q=<query>&lat=<lat>&lng=<lng>` *(auth)* — Search Bengaluru locations via Google Places (`searchText` restricted to Bengaluru bbox) when configured, else Photon → Nominatim fallback.

## Community Reports (`/api/reports`)
- `POST /api/reports` *(auth, rate-limited)* — Submit a safety report (`kind`, `severity` 1–5, `lat`, `lng`, `note?`). Stored with `status = 'published'` so it immediately affects route scoring.
- `GET /api/reports/nearby?lat=<lat>&lng=<lng>&radiusM=<m>` *(auth)* — Fetch nearby published reports (coordinates fuzzed ±50 m at read time) with vote counts.
- `POST /api/reports/:id/vote` *(auth)* — Vote `confirm` or `deny` on another user's report.

## Emergency (`/api/emergency`)
- `GET /api/emergency/nearby?lat=<lat>&lng=<lng>` *(auth)* — Return nearest police stations and hospitals/clinics.

## Profile (`/api/me`)
- `GET /api/me` *(auth)* — Fetch profile preferences (`mode`, `vehicleType`, `safetyVsTime`) and saved routes.
- `PATCH /api/me/preferences` *(auth)* — Update default travel preferences.
- `POST /api/me/saved-routes` *(auth)* — Save a route (capped at 2 saved routes per user).
- `DELETE /api/me/saved-routes/:id` *(auth)* — Remove a saved route.

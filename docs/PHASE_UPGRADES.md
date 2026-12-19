# NightWise phased upgrades

## Phase 1 — Evidence and data quality

Route comparisons now show a missing-evidence sensitivity range. A route is
labelled safest only when its range separates from every alternative. These
ranges are heuristic sensitivity estimates and have not been statistically
calibrated. Overlapping ranges leave the choice to the traveller.

The operations dashboard at /operations/ provides quality counts, potential
duplicate shop pairs, stale hours, aggregated report areas and feedback review.
Report areas are rounded and suppressed below three reports. Duplicate pairs
are review candidates and are never automatically merged. Administrators can
record dated lighting observations with supporting evidence. The route evidence
query uses recent audits alongside mapped inventory. A mapped lamp alone does
not establish that it is working.

## Phase 2 — Journey support

During navigation, users can opt in to expiring journey sharing. The link
exposes the latest location and check-in status to anyone holding it. The
server stores a hash of the link token and overwrites location updates.
Stopping sharing revokes the link. Expired location and contact fields are
cleared by the server worker. Links require a server address reachable by the
recipient and HTTPS for production. A phone must remain online and provide
location updates for the position to stay current.

Optional missed-check-in alerts require an operator HTTPS webhook. Configure
NIGHTWISE_CHECKIN_WEBHOOK and NIGHTWISE_CHECKIN_WEBHOOK_SECRET on the server.
The receiver must authenticate the bearer secret and deduplicate the
Idempotency-Key header. It receives event, contactEmail and dueAt, without
coordinates. Delivery is retried while the share remains active. No delivery
provider is configured by default.

Navigation also offers optional periodic route rechecks and asks before
switching corridors. Emergency tools can copy the current location for the
user to share. These features do not contact emergency services automatically.

## Phase 3 — Personalisation and accessibility

Profile preferences and mode-specific priorities influence route selection.
The walking step-avoidance preference is passed to the routing engine. Route
details show sampled road accessibility evidence where OpenStreetMap tags
exist. Missing tags remain unknown. A preference cannot guarantee a
step-free or wheelchair-accessible route. Users should verify conditions.

Lighting inventory and recent audits are available in the lighting view.
Route overlap is measured geometrically to help distinguish alternatives.
Reviewed journey feedback is available in aggregate for subsequent validation.
Field studies and independent calibration are still needed before interpreting
scores as validated predictions.

## Deploy and verify

1. Run npm run build and npm run migrate in backend.
2. Restart the backend with its updated environment and verify /api/health.
3. Build the Flutter app with NIGHTWISE_API_URL set to the reachable API URL.
4. Use an admin account for lighting audits and feedback review. Moderators can
   view aggregate operations data. Keep production traffic on HTTPS.
5. Run npm test and the opt-in database integration tests documented in the
   backend project. Run flutter analyze and flutter test in app.

The debug APK saved as app/nightwise-phone.apk uses the development address
192.168.1.8:3030. It requires the phone to reach that laptop address. Rebuild
with the current address or a deployed HTTPS API when the network changes.
Physical-device background tracking, webhook delivery and real-world scoring
accuracy require separate verification.

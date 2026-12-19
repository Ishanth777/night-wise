# Technical upgrades

## Deployment

Build and restart the backend before installing the updated app. The health
endpoint advertises API revision 2 and capabilities. The client checks for
`compare-times` before requesting comparisons and explains when the server
needs updating. The comparison reuses time-independent Valhalla geometry while
recomputing traffic and evidence for each departure.

Detours must satisfy both the maximum extra minutes and total duration factor.
The fastest candidate is retained. Cache entries are keyed by departure minute.

## Navigation and privacy

Navigation requests a location foreground service on Android and enables
background location mode on iOS. Location is subscribed only while the
navigation screen is active. Device power settings and permission decisions
can interrupt tracking. Voice guidance can be enabled in navigation options
and uses Valhalla maneuvers with the device speech engine on Android and iOS.
Web and desktop speech are unavailable.

Navigation options can save one trip per account in platform secure storage
for 24 hours. Resume or remove it from Account. Logout and account deletion
remove the local snapshot. Offline navigation shows a route schematic and
stored directions. It has no live map tiles, traffic, rerouting, or safety
assessment. No GPS history is saved.

## Moderation and evidence

Open `/moderation/` on the backend origin and sign in with a moderator or
admin account. The existing role-protected API controls publishing and rejection.
The access token stays in page memory. Use HTTPS in production. Verification
should only be marked after independent review.

The route data reliability panel shows source timestamps when available.
Unknown timestamps remain unknown. A mapped lamp or scheduled opening time
does not establish current conditions.

## Verification

GitHub Actions runs backend tests, Flutter analysis and tests, an Android build,
and an emulator launch smoke test. The debug APK is available as a workflow
artifact. The emulator test can also run on a connected Android device:

    cd app
    flutter test integration_test/smoke_test.dart -d DEVICE_ID

For a live comparison check, supply a dedicated test account using
`--dart-define=NIGHTWISE_TEST_EMAIL=...` and
`--dart-define=NIGHTWISE_TEST_PASSWORD=...`, and set
`NIGHTWISE_API_URL` to the reachable development server. These defines are
embedded in the test build. Never use production credentials.

Physical-device verification should cover permission denial, locked-screen
GPS, speech, an offline resume after losing connectivity, and screen-reader
navigation. iOS requires an Xcode build and device verification.

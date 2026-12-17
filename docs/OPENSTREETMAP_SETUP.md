# OpenStreetMap display and data

NightWise uses MapLibre on Android/iOS and MapLibre GL JS on web, displaying
OpenStreetMap raster tiles with OpenStreetMap attribution. No Google map SDK,
JavaScript loader or map key is used by the client.

## Backend configuration

In `backend/.env`, keep:

```dotenv
MAP_PROVIDER=osm
PLACES_ENABLED=false
```

The server blocks Google Places requests while `MAP_PROVIDER=osm`, even if an
existing Google key is present and `PLACES_ENABLED` is accidentally enabled.
Keys already saved in private configuration files can remain there unused.
The retained Google integration requires a corresponding Google-map client;
it must not be enabled with this OSM display.

Run the infrastructure containers and Node backend as described in the README.
Docker's PostgreSQL, Redis and Valhalla containers do not start the Node API.

If port 3000 is occupied, set `PORT=3001` in `backend/.env`. Copy
`app/local-config.example.json` to the ignored `app/local-config.json`, and use:

```json
{
  "NIGHTWISE_API_URL": "http://192.168.1.3:3030/api"
}
```

For a physical Android/iOS phone, replace `192.168.1.3` with the computer's
current Wi-Fi/LAN IPv4 address. `localhost` points to the phone itself. The
backend must be running on port `3030` and reachable from the phone on the same
network. Android emulators use `10.0.2.2` instead of a LAN address.

From `app`, run:

```powershell
flutter pub get
flutter run -d chrome --dart-define-from-file=local-config.json
# For a connected Android phone, use its device id instead of chrome:
flutter run -d <device-id> --dart-define-from-file=local-config.json
```

The local configuration needs only the API address. Restart Flutter after
changing compile-time defines. Android emulators use `10.0.2.2` instead of
`localhost`; physical devices use the backend computer's LAN address.

## Active data sources

| Signal or feature | Source | Limitation |
|---|---|---|
| Map display | OpenStreetMap raster tiles through MapLibre | Requires tile network access and attribution |
| Walking/driving routes | Self-hosted Valhalla using OSM road data | Coverage follows the local extract |
| Destination search | Configured Photon, falling back to Nominatim | Results depend on provider availability |
| Businesses and hours | OSM shops and `opening_hours` in PostgreSQL | Sparse hours; no live open-status guarantee |
| Street lighting | Supplied BBMP pole inventory and its coverage grid, with OSM `lit` fallback outside the grid | Inventory coverage is limited to supplied cells; no inferred lamp locations |
| Emergency access | Mapped police, hospitals and clinics in PostgreSQL | Location proximity does not establish response time or staffing |
| Community reports | Published NightWise reports | User reports require moderation |

The [public Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)
requires explicit user searches (no autocomplete), application identification,
attribution, caching and at most one request per second across the application.
The client searches on Search/Enter, and Redis enforces a shared 1.1-second
request slot before public Nominatim calls. Requests fail closed when the slot
or Redis is unavailable. Use a self-hosted or suitable hosted geocoder for
larger traffic; the backend provider URLs can be changed without rebuilding
the app. Do not submit private information in search text.

Unknown business hours remain unknown. Lighting samples outside the supplied
BBMP coverage grid remain unknown unless an OSM `lit` tag is available. The
inventory source, provenance, and import timestamp are retained. Install the
schema with the normal migration command, then run `npm run ingest:streetlights`
from `backend` to upsert `backend/data/Bengaluru_streetlights_clean.csv.gz` and
`backend/data/Streetlight coverage cells.csv`. The import is repeatable and
records its row count in `data_sources`. OSM attribution must remain visible.

The current scoring configuration gives each of six active indicators
(businesses, lighting, emergency access, activity, community reports, and
cameras) a weight of **1/6**; missing indicators are confidence-adjusted by the
engine. Daytime scoring excludes lighting. See Table 5.2 and Appendix A in
`IMPLEMENTATION_PLAN.md` for the authoritative values.

Google Places content must not be used with this non-Google map under the
[standard Places service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms).

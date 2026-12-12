# Google integration status

The active client now uses MapLibre with OpenStreetMap tiles. Follow
[OpenStreetMap setup](OPENSTREETMAP_SETUP.md) for the current configuration.

Google Places is disabled: `MAP_PROVIDER=osm` and `PLACES_ENABLED=false`.
The backend also checks the map provider before allowing any Google Places
lookup, so an existing key alone cannot turn on Google requests. Existing
private Google key files remain unused.

The retained backend integration must only be enabled after implementing a
corresponding Google-map client and reviewing the
[Places terms](https://cloud.google.com/maps-platform/terms/maps-service-terms).
It is not a data source for the current OpenStreetMap display.

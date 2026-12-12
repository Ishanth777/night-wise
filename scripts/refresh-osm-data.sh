#!/usr/bin/env bash
# Refresh every OSM-derived NightWise dataset as one consistent snapshot.
# Intended for a weekly scheduled task on the machine that hosts Docker.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[1/4] Downloading and clipping the latest Bengaluru OSM extract"
REFRESH_OSM_SOURCE=1 ./scripts/fetch-and-clip-data.sh

echo "[2/4] Rebuilding PostGIS roads, POIs, opening-hours, and emergency locations"
(
  cd backend
  OSM_PBF_PATH=../data/bengaluru-latest.osm.pbf npm run ingest:osm
)

echo "[3/4] Rebuilding Valhalla routing tiles"
./scripts/build-valhalla-tiles.sh

echo "[4/4] Reloading the routing service"
docker compose --env-file .env -f infra/docker-compose.yml restart valhalla

echo "OSM refresh complete. Check: docker compose --env-file .env -f infra/docker-compose.yml ps"

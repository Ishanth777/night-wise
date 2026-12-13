# NightWise Setup Guide

## 1. Prerequisites
- **Docker & Docker Compose** (for PostgreSQL/PostGIS, Redis, and Valhalla)
- **Node.js ≥ 20** and **npm**
- **Flutter ≥ 3.22** (for web/desktop/mobile builds)
- **Python 3** (with `pypdf` if re-extracting BBMP PDFs via `scripts/extract-bbmp-streetlights.py`)

## 2. Infrastructure Startup
From the repository root:
```bash
cp .env.example .env
# Edit .env and set distinct JWT_SECRET and JWT_REFRESH_SECRET values
docker compose --env-file .env -f infra/docker-compose.yml up -d
./scripts/migrate.sh
```

## 3. Backend Configuration & Data Ingestion
```bash
cd backend
cp .env.example .env
npm install
```
Edit `backend/.env` (never commit real secrets):
- Set `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `VALHALLA_URL`.
- *(Optional — Live Traffic)* Set `GOOGLE_MAPS_API_KEY=<your-key>` with **Routes API** enabled in Google Cloud Console.
- *(Optional — Live Places & Bengaluru Search)* Set `MAP_PROVIDER=google`, `PLACES_ENABLED=true`, and `GOOGLE_PLACES_API_KEY=<your-key>` with **Places API (New)** enabled.
- *(Streetlights)* To re-import BBMP streetlights from `street_light_data/`:
  ```bash
  python3 ../scripts/extract-bbmp-streetlights.py
  # Set STREETLIGHTS_GEOJSON_PATH=../data/streetlights-bbmp.geojson, STREETLIGHTS_SOURCE=bbmp_streetlights, STREETLIGHTS_VERIFIED=true
  npm run ingest:streetlights
  ```

Start the API server:
```bash
npm run dev
```

## 4. Flutter App Startup
### Web (Production Bundle + Local Static Server)
```bash
cd app
flutter pub get
flutter build web
python3 ../scripts/serve_web.py 8080
```
Open `http://localhost:8080`.

### Android Physical Device via USB
Requires Android Studio / Android SDK (`adb` in `PATH`) and USB debugging enabled on the device:
```bash
adb reverse tcp:3000 tcp:3000
cd app
flutter run --dart-define=NIGHTWISE_API_URL=http://127.0.0.1:3000/api
```

# Mobile launch guide

This guide covers local Android testing first, then the steps needed for a
store-ready build. The Flutter app requires the NightWise API: a phone cannot
use the development defaults such as `localhost` or Android emulator address
`10.0.2.2`.

## 1. Start the local API stack

From the repository root in PowerShell:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item .env.example .env
# Set unique JWT_SECRET and JWT_REFRESH_SECRET values in .env.
docker compose --env-file .env -f infra\docker-compose.yml up -d
Set-Location backend
npm run dev
```

Use the example secrets only for private local testing. Before sharing an
environment, set fresh `JWT_SECRET` and `JWT_REFRESH_SECRET` values in
`backend/.env`.

Confirm the API is running in a second terminal:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

## 2. Run on an Android phone

1. Install Android Studio, its Android SDK, and the Flutter plugin.
2. On the phone, enable **Developer options** and **USB debugging**.
3. Connect the phone by USB, accept the debugging prompt, and run:

```powershell
Set-Location app
flutter pub get
flutter devices
```

For a phone and computer on the same Wi-Fi, use the computer's IPv4 address.
This computer currently reports `192.168.1.6`; verify it with `ipconfig` if the
network changes.

```powershell
flutter run --dart-define=NIGHTWISE_API_URL=http://192.168.1.6:3000/api
```

If Windows asks, allow Node.js through the **Private network** firewall. If the
app reports it cannot reach NightWise, verify that the phone and PC are on the
same Wi-Fi and that port 3000 is allowed.

For a USB-only connection, install Android Platform Tools so `adb` is on PATH,
then use port forwarding:

```powershell
adb reverse tcp:3000 tcp:3000
flutter run --dart-define=NIGHTWISE_API_URL=http://127.0.0.1:3000/api
```

## 3. Validate on the phone

- Grant location permission when the app explicitly requests it.
- Create an account, log in, and request a route within Bengaluru.
- Verify the map renders, GPS updates, emergency call link opens, and a report
  can be submitted.
- Test with location disabled and with no internet; the app should show its
  error states rather than crash.

## 4. Build a signed Android release

Create and securely back up an upload keystore. Do this once; losing it
prevents updating the published app.

```powershell
Set-Location app
keytool -genkeypair -v -keystore upload-keystore.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
Copy-Item android\key.properties.example android\key.properties
```

Edit `android/key.properties` with the passwords and keystore location. Both
the file and `.jks` file are ignored by Git. A release build deliberately fails
until that configuration exists.

Use a deployed HTTPS API URL for all release builds:

```powershell
flutter build appbundle --release --dart-define=NIGHTWISE_API_URL=https://api.example.com/api
```

The Play Console upload artifact is
`build/app/outputs/bundle/release/app-release.aab`.

## 5. External launch requirements

These cannot be completed from the source repository because they require
account ownership and production infrastructure:

- Deploy the API, PostgreSQL/PostGIS, Redis, and Valhalla behind HTTPS; set
  production secrets and backups/monitoring.
- Own the Android application ID and upload keystore; create a Google Play
  Developer account and complete store listing, privacy policy, and Data Safety
  form.
- Test a signed build on real phones before staged rollout.
- For iOS, use a Mac with Xcode and CocoaPods, an Apple Developer account, an
  HTTPS API, and a registered bundle identifier before archiving in Xcode.

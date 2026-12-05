# Nexora Android and iOS release checklist

## Current build configuration

- Expo / React Native project: `nexora-ride`
- Android application ID: `com.nexoraride.customer`
- iOS bundle ID: `com.nexoraride.customer`
- EAS production profile creates an Android App Bundle and an iOS store build.
- Web deployment on Vercel is not an Android or iOS release.

## Maps

- Current location search runtime uses Photon/OpenStreetMap for India, India Post PIN lookup, and the French BAN address service plus Photon for French POIs. The Google Places client currently exists for a benchmark script; it is not wired into the runtime search screen.
- The India 120-location benchmark manifest is a candidate test set. Its offline contract test is not a live accuracy score. A live 95% result has not been measured.
- No dedicated owner-managed India Photon endpoint or Google Places server key is currently configured. Public geocoding/routing endpoints do not provide a production SLA; secure a managed provider/host before scaling.

- iOS uses the platform-native Apple Maps provider.
- Web map display uses Leaflet with OpenStreetMap tiles.
- Android uses the platform-native Google Maps provider.
- Android shows an explicit setup fallback instead of silently rendering a blank map when the build has no Google Maps key.
- Set `GOOGLE_MAPS_ANDROID_API_KEY` as a sensitive environment variable in the EAS production build environment. Do not put it in GitHub, app.json, chat, or an `EXPO_PUBLIC_` variable.
- Restrict the key to Android app `com.nexoraride.customer`, the EAS signing certificate SHA-1, and the Maps SDK for Android only.
- Retrieve the EAS signing certificate fingerprint from the Expo/EAS credentials page before applying Android application restrictions.
- Rebuild the Android binary after changing the key. Updating a server environment variable does not alter an already-built native binary.

## EAS account setup required from the owner

1. Sign in to the Expo account that will own Nexora's builds.
2. Run `eas init` from the repository to link the app to the owner's EAS project. This creates an EAS project ID; do not invent one.
3. Add the restricted Android Maps key to the EAS production environment as `GOOGLE_MAPS_ANDROID_API_KEY`.
4. Configure the owner's Android signing credentials and Apple Developer credentials.
5. Run `eas build --platform android --profile production`.
6. Run `eas build --platform ios --profile production`.
7. Install and test both builds on physical devices before store submission.

## Routing

- The app currently uses the public OSRM demo endpoint by default. It provides route-profile estimates, not live traffic, and has no production SLA for a commercial app.
- Before scaling, deploy or contract an owner-managed OSRM-compatible HTTPS endpoint and set `EXPO_PUBLIC_OSRM_BASE_URL` in the relevant web/EAS build environments.
- Haversine fallback routes are labelled approximate and must not be used for final driver cost reimbursement, tax calculations or settlement.

## Store publication requirements

- Google Play Console developer account, app listing, privacy disclosures, content rating, data safety form and signed AAB.
- Apple Developer Program membership, App Store Connect app record, privacy nutrition labels, review information and signed iOS archive.
- Final legal entity, privacy policy, terms, support contacts and business/payment disclosures must match the real operator. Do not submit placeholder legal details.

## Release blockers

- No Android Maps key is currently configured in the checked production build environment.
- EAS project ownership/link and signing credentials have not been verified.
- Physical Android and iOS release builds have not yet been produced or device-tested.
- App Store / Play Store submission and review have not been completed.
- OTP remains disabled at the owner's request.
- Live France payments remain disabled pending genuine business and Stripe verification.

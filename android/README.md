# TradeBook for Android

Open this folder as an Android Studio project with JDK 17, Gradle 8.9 and Android SDK 35. Run `gradle :app:assembleRelease`, then sign the unsigned APK with the owner's original release key in Android Studio or with `apksigner`. Bump versionCode for each update. Keep signing material out of the repository and deploy directory.

The launcher opens the HTTPS journal with AndroidX Browser and a Trusted Web Activity. A normal browser handles the same URL when this is unavailable. The app does not receive credentials, intercept downloads, hold a second copy of the trades or provide offline storage. The signed app and the site root agree on the application ID and SHA-256 certificate fingerprint in `/.well-known/assetlinks.json`. If distributing through a store with its own signing key, authorize its app signing certificate separately.

Check fresh and returning sign-ins, launch from all three shortcuts, and test screenshot backup and restore using only an isolated demo journal. Test offline startup, retry, and Back on a partially filled ticket. Debug builds have a different certificate and may display a browser toolbar.

This application uses AndroidX Browser and AndroidX core from the Android Open Source Project under the Apache License, Version 2.0.

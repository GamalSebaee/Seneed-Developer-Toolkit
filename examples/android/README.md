# Android example

Two small projects to try Seneed on:

| Project | Shows |
|---|---|
| [android_modern](../../tests/fixtures/android_modern) | Version catalog, `api`/`impl` modules, Compose, Navigation 3, Ktor, Kotlin Multiplatform |
| [android_app](../../tests/fixtures/android_app) | Packages by layer, Retrofit, XML resources |

```bash
cp -r tests/fixtures/android_modern /tmp/shop && cd /tmp/shop && git init -q && git add -A && git commit -qm init
node /path/to/plugins/seneed/scripts/seneed.mjs init --dry-run
```

[What Seneed reads in Android projects](../../docs/engineering-packs.md#native-android-and-ios-in-detail)

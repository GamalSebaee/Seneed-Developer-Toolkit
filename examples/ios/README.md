# iOS example

Two small projects to try Seneed on:

| Project | Shows |
|---|---|
| [ios_modern](../../tests/fixtures/ios_modern) | XcodeGen, local Swift packages, Observation, value-based navigation, an own API client |
| [ios_app](../../tests/fixtures/ios_app) | A small SwiftUI app with an Xcode project |

```bash
cp -r tests/fixtures/ios_modern /tmp/store && cd /tmp/store && git init -q && git add -A && git commit -qm init
node /path/to/plugins/seneed/scripts/seneed.mjs init --dry-run
```

[What Seneed reads in iOS projects](../../docs/engineering-packs.md#native-android-and-ios-in-detail)

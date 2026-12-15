# iOS example

Native iOS support in 0.2.0 is **partial**: detection (`.xcodeproj`, Swift Package Manager),
naming (including `Type+Category.swift`), inconsistent renames, classification and optional
SwiftLint. Swift imports are modules, so path-based layer rules do not apply yet.

A minimal SwiftUI project is in [tests/fixtures/ios_app](../../tests/fixtures/ios_app):

```bash
cp -r tests/fixtures/ios_app /tmp/shop-ios && cd /tmp/shop-ios && git init -q && git add -A && git commit -qm init
node /path/to/plugins/seneed/scripts/seneed.mjs init --dry-run
```

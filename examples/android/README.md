# Android example

Native Android support in 0.2.0 is **partial**: detection (Gradle modules), naming, resource
naming, inconsistent renames, package-layer rules and optional ktlint.

A minimal multi-module project (`:app`, `:feature:cart`, Clean Architecture packages) is in
[tests/fixtures/android_app](../../tests/fixtures/android_app):

```bash
cp -r tests/fixtures/android_app /tmp/shop && cd /tmp/shop && git init -q && git add -A && git commit -qm init
node /path/to/plugins/seneed/scripts/seneed.mjs init --dry-run
```

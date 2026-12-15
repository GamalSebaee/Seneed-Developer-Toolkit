# Developing Seneed DevKit

```bash
npm install                 # dev dependencies only (esbuild, yaml, ajv for bundling)
npm test                    # unit + integration + regression (node:test)
node plugins/seneed/scripts/seneed.mjs selftest
node plugins/seneed/scripts/sync-pack-agents.mjs   # after editing pack agents
node plugins/seneed/scripts/build-basic.mjs        # after editing basic mode, rules or review agents
node tests/evaluation/run-eval.mjs                 # deterministic review evaluation
npm run vendor              # rebuild scripts/vendor/deps.mjs after changing yaml/ajv versions
claude plugin validate plugins/seneed && claude plugin validate .
```

Try the plugin on the sample app:

```bash
cp -r examples/flutter/orders_app /tmp/orders_app && cd /tmp/orders_app && git init -q && git add -A && git commit -qm init
claude --plugin-dir /absolute/path/to/plugins/seneed
```

Conventions:

- `core/` must stay technology-independent; CI review of a PR touching `core/` should reject any
  Flutter/Android/iOS specifics.
- Every rule has an id `AREA-KIND-NNN`, examples and a regression test.
- Runtime code must not need `npm install`. Add a dependency only if it is bundled into
  `vendor/deps.mjs`, pinned, and its license is recorded in `THIRD_PARTY_NOTICES.md`.
- Keep `IMPLEMENTATION.md` and `CHANGELOG.md` current.

## Releasing (GitHub release and npm package `seneed`)

One-time setup:

1. Create an npm account (or organization) that will own the package, with two-factor
   authentication.
2. First publish from your machine, so the package name is yours:
   `npm login`, then `npm publish` from the repository root. `prepublishOnly` runs the self-test
   and the pack-agents check; `npm publish --dry-run` shows the 124 files that will be published
   (the plugin, README, LICENSE and notices only: no tests or examples).
3. On npmjs.com create a granular access token with publish rights for `seneed` and add it to
   the GitHub repository as the secret `NPM_TOKEN` (Settings › Secrets and variables › Actions).

Each release:

1. Set the same version in `package.json`, `plugins/seneed/.claude-plugin/plugin.json` and
   `.claude-plugin/marketplace.json`, update the version in the README and the action version in
   `docs/github-integration.md` and `integrations/github-actions/seneed-deterministic.yml`, and add a `## [x.y.z]` section to `CHANGELOG.md`.
2. Commit, then `git tag vx.y.z && git push origin main vx.y.z`.
3. The `release` workflow checks that the versions match the tag, runs the self-test and tests,
   creates the GitHub release from the changelog and publishes to npm with provenance (skipped
   with a warning if `NPM_TOKEN` is missing). Users update with `npm update -g seneed`.

# Developing Seneed DevKit

```bash
npm install                 # dev dependencies only (esbuild, yaml, ajv for bundling)
npm test                    # unit + integration + regression (node:test)
node plugins/seneed/scripts/seneed.mjs selftest
node plugins/seneed/scripts/sync-pack-agents.mjs   # after editing pack agents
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

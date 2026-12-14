## What changes

<!-- One or two sentences. Link the issue. -->

## Kind

- [ ] Core (shared engine, schemas, CLI)
- [ ] Engineering pack / adapter / rule
- [ ] Skill or agent
- [ ] Documentation

## Checklist

- [ ] `npm test` passes
- [ ] `node plugins/seneed/scripts/seneed.mjs selftest` passes
- [ ] Pack agents synced (`node plugins/seneed/scripts/sync-pack-agents.mjs`)
- [ ] New rules have valid/invalid examples and a regression test
- [ ] No mobile-specific code in `core/` (technology logic belongs in an adapter)
- [ ] CHANGELOG.md and IMPLEMENTATION.md updated

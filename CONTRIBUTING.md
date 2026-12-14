# Contributing

Seneed DevKit is built so that teams can contribute without touching each other's code.

| You want to... | Guide | Touches the core? |
|---|---|---|
| Support a new technology or domain | [create-a-pack](docs/create-a-pack.md), [create-an-adapter](docs/create-an-adapter.md) | No |
| Add a deterministic rule | [create-a-pack § Rules](docs/create-a-pack.md) | No (unless you need a new generic checker) |
| Add an AI reviewer | [create-an-agent](docs/create-an-agent.md) | Only `agents.mjs` selection |
| Add an operation to a command | [create-a-skill](docs/create-a-skill.md) | `commands.mjs` + a module |
| Add a documentation template | `packs/<pack>/<tech>/templates/` (docs generator: phase 3) | No |
| Add a source extractor | `packs/<pack>/<tech>/extractors/` (API extraction: phase 4) | No |

## Workflow

1. Open an issue with the "New capability" template: examples of valid and invalid code,
   deterministic or AI-assisted, and the owning team.
2. Branch, implement, and add tests: unit tests for parsers and checkers, an integration or
   regression test for the user-visible behaviour, and evaluation cases for new review rules.
3. Run `npm test`, `node plugins/seneed/scripts/seneed.mjs selftest` and
   `node plugins/seneed/scripts/sync-pack-agents.mjs --check`.
4. Update `CHANGELOG.md` (Unreleased) and `IMPLEMENTATION.md`.
5. Open a PR using the template.

## Rules of the road

- Do not mark a capability `supported` unless it is implemented and tested; use `partial` or `planned`.
- The shared core never imports a technology adapter or contains technology-specific conditions.
- New runtime dependencies must be bundled, pinned, license-checked and recorded in
  `THIRD_PARTY_NOTICES.md`.
- Never execute project code from a checker or adapter without explicit configuration.

See [docs/development.md](docs/development.md) for commands.

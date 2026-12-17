# Implementation tracker

_Last updated: 2026-12-16 · toolkit 0.2.0_

## Current phase

**Phases 3 (Documentation), 4 (API intelligence) and 5 (Android and iOS) complete.** All thirteen commands are implemented.

## Phase status

| Phase | Status | Notes |
|---|---|---|
| 1 Foundation | ✅ Done | Manifests, routing, schemas, registry, packs, detection, init, help, config, Flutter adapter |
| 2 Code review | ✅ Done* | *AI review quality is not yet evaluated on real PRs (see Known limitations) |
| 3 Documentation | ✅ Done | dev, business, tech, onboarding, feature, all, update; markers preserve manual edits; AI sections via plan + `docs-apply`. *AI prose quality not yet reviewed on real projects* |
| 4 API intelligence | ✅ Done | scan, openapi, swagger, postman, import, diff, breaking, impact, changelog, validate; lossless OpenAPI and Postman round trips |
| 5 Android / iOS expansion | ✅ Done* | Project formats, versions, conventions, layer and module rules, platform rules, API extraction (Retrofit, Ktor, OkHttp; URLSession, Alamofire, Moya, own clients), navigation, documentation facts. *Tried on fixtures and on native code from the Flutter SDK and plugins, not yet on a large production app. UI and API extraction stay partial* |
| 6 Distribution and automation | 🟡 Partial | Any AI coding agent: MCP server, `seneed setup` (AGENTS.md; Cursor, Copilot, Gemini, Windsurf, Codex, Claude), npm package `seneed` (global install, auto-detected by setup) and release publishing. Marketplace + plugin manifests validated by `claude plugin validate`; CI (3 OS × Node 18/22), release workflow, Actions templates. Not done: tested inside Cursor/Copilot/Windsurf/Codex/Gemini, marketplace install and update flow |
| 8 UI and feature planning | ✅ Done* | `ui` (Flutter; Android and iOS partial), `plan`, save locations, easier configuration. *Not yet tried on large real projects, and the planning discussion was not evaluated with an AI agent* |
| 7 Team extensibility | 🟡 Mostly done | Pack, adapter, skill and agent guides; working external pack (`examples/custom-pack`) with tests |

## Completed tasks

- Repository scaffold, `.claude-plugin/marketplace.json`, `plugins/seneed/.claude-plugin/plugin.json`
- 8 public skills (`init scan sync config help review docs api`), thin, routed through the CLI
- Deterministic CLI `scripts/seneed.mjs`: route, help, init, scan, sync, config (show, validate,
  get, set, approve), review, findings merge, report, doctor, selftest, version
- Schemas: config, standards, pack, technology, rule, finding, review-report, execution,
  project-index, ai-findings, api-index
- Configuration precedence (toolkit → pack → organization → approved project → approved
  exceptions) with mandatory-rule protection
- Capability registry: pack discovery, validation, adapter loading and interface checks,
  explicit `unsupported` results, pack checkers, external packs
- Project detection with embedded-host claims (a Flutter app's `android/` and `ios/` are not
  separate apps), Flutter workspaces, Gradle multi-module, Xcode/SwiftPM
- `init`: detected / inferred / unknown facts, proposed standards with provenance, no silent
  overwrites (proposals + backups), `.seneed` structure, gitignore advice
- `scan` / `sync`: indexes with metadata (commit, working-tree fingerprint, config
  fingerprint, toolkit and adapter versions), incremental updates, staleness, full-scan fallback
- Review scopes: auto (open pull request or branch, with its target), local, staged, branch (merge base), PR (gh metadata, fetch to FETCH_HEAD, base
  standards), feature, file, dir, all; rename detection including moves without `git mv`
- 17 deterministic checkers, 76 rules (common 7, mobile shared 1, Flutter 17, Android 21, iOS 23, Node.js 7;
  some AI-assisted)
- Static tools: dart format (check), dart analyze, ktlint, SwiftLint; missing tools reported as skipped
- Reports: JSON (schema-validated) and Markdown; introduced vs pre-existing; standards changes;
  executed and skipped checks; limitations; execution steps
- AI orchestration: deterministic agent selection, context bundle, shared and platform
  agents, specialists for risky concurrency (iOS, Android, Flutter) and security code, findings validator agent,
  deterministic merge validation
- Findings of earlier reviews followed across stacked branches, coverage list checked against the source, token estimates
  learned from measured reviews
- GitHub Actions templates, CI, release workflow, issue and PR templates
- Documentation module: facts from the index and adapters (`documentationFacts`), document
  specs, marker-based merge with hand-edit detection, AI plans and validated `docs-apply`
- API module: extractors per technology (Dart, Kotlin/Java, Swift) into the normalized index;
  OpenAPI 3.0.3 and Postman generation; OpenAPI/Swagger 2.0/Postman importers with credential
  redaction; diff with client-usage-aware classification, migrations and rename hints; impact
  through import chains; changelog; validation; snapshots and `rev:` comparisons
- Swagger explorer: Swagger UI 5.36.0 bundled locally, environment selector, production lock,
  static server (`tools/swagger-explorer/serve.mjs`)
- UI module: extractors per technology (Dart, Kotlin/XML, Swift), screens connected through routes and
  navigation, problems, design guide, design tokens and visual page
- Planning module: feature plan states, completeness rules, versioned approval, task validation
- Save locations (`core/project/output.mjs`) and schema-driven settings (`core/configuration/settings.mjs`)
- Adoption: review baseline, SARIF and annotation exports, pre-commit hook, reusable GitHub Action
- Missing tests, upgrade plans (`upgrades.yaml` per technology, official sources) and release checks
- Node.js backend pack, app against backend, GraphQL checks, design comparison
- Tests: 201 automated tests (unit 40, integration 151, regression 10), a deterministic review
  evaluation and an API change evaluation

## Pending tasks

- API extraction beyond the covered clients: URLs assembled across types,
  Objective-C; response models for endpoint-enum cases
- Try `ui` on large real projects; navigation inside Blocs, ViewModels and coordinators
- Evaluate the planning discussion with an AI agent
- Review AI-written documentation on real projects
- Try native support on large production Android and iOS apps; navigation in Composable Architecture
- Try `test`, `upgrade`, `release`, `api backend` and the Node.js pack on real projects; keep `upgrades.yaml` and the store
  rules in `modules/release` up to date
- Navigation index (`index/navigation.json`)
- Validate marketplace installation and updates from the published repository
- Evaluate AI review on real pull requests (protocol in `tests/evaluation/README.md`)
- Optional: tree-sitter based parsing if the lightweight scanners prove insufficient

## Architectural decisions

| # | Decision | Rationale |
|---|---|---|
| 1 | Plain Node.js ESM engine; `yaml` and `ajv` bundled into `scripts/vendor/deps.mjs` | Only Node ≥ 18.17 is needed at runtime; contributors need no build step; packs load dynamically |
| 2 | Skills are thin; arguments routed by `seneed.mjs route` | Deterministic, testable routing with suggestions; no silent fallback |
| 3 | Pack agents packaged into `agents/` by `sync-pack-agents.mjs` (checked in CI) | Claude Code discovers plugin agents only in the plugin's `agents/` folder |
| 4 | Revisions read via `git show`; never checkout | Working tree and branch are never modified |
| 5 | Standards for PR/branch reviews come from the base revision | A change cannot weaken the rules it is reviewed against |
| 6 | Proposed standards are not applied until approved | Inferred conventions need human approval |
| 7 | Multi-technology projects get per-technology standards sections | Prevents Dart conventions from applying to Kotlin/Swift files |
| 8 | AI findings need verbatim evidence; fabricated evidence is rejected | Evidence-based findings; validation is deterministic and auditable |
| 9 | Static tools only on working-tree scopes; build and test tools never auto-run | Running them on other revisions needs a checkout; build scripts and tests execute project code |
| 10 | Repository prefix from `git rev-parse --show-prefix` | Robust against Windows 8.3 short paths and symlinks (found by tests) |
| 11 | API extraction lives in adapters (`packs/<domain>/<tech>/extractors`); everything after the normalized index is shared | New technologies get OpenAPI, Postman, diff and impact for free |
| 12 | `review all` = whole-project scope with all checks | The spec lists it next to scopes; filters cover the "all checks" sense |
| 13 | Postman generation and contract diffs implemented in Seneed, not openapi-to-postman / oasdiff | Classification must use the fields the app reads; no extra runtime dependencies |
| 14 | `import` requires `--as`; replacing the baseline requires `--force` and archives it | Which contract is authoritative is a human decision |
| 15 | Generated documents are merged by section markers with content hashes | Re-running never destroys hand-written text; edits are detected, not guessed |
| 16 | Agent support through MCP + AGENTS.md, hand-rolled MCP server with no SDK | Every major coding agent speaks MCP; no runtime dependency; tools reuse the CLI so behaviour is identical |
| 17 | AI phases outside Claude Code use portable workflows and the same submit-then-validate path | The model may differ per agent; validation of findings against the source does not |

## Supported capabilities (0.2.0)

See [docs/engineering-packs.md](docs/engineering-packs.md#current-support) and
`/seneed:help`, which reflects the registry at run time.

## Known limitations

- Basic mode (AI only, without Node.js) has not been run with any live AI agent yet; measure it with
  `tests/evaluation/run-basic-eval.mjs`.
- The one-reviewer default has not been compared with `--deep` on real pull requests: neither the tokens saved nor the findings missed.
- One real pull request was scored so far (iOS, 2026-12-17): 4 of 7 known problems, with 221,000 tokens. The reviewers reported no doubts.
  The weak points and the questions about one large call, older values and lifetime came after that and are not measured yet.
- Until a project has three measured reviews, the range of tokens comes from that one review in Claude Code (`START` and `READ` in
  `modules/review/material.mjs`). Other AI tools can differ.
- The signs that start a specialist were counted on packages of the Flutter cache (Swift, Kotlin, Java and Dart), not on apps. The signs
  for Node.js were not counted on real code.
- Earlier findings are read from the reports in the project folder. They are missing on another computer, and after a squash merge
  of the branch below.
- AI review quality (recall, precision, review time saved) is **unmeasured**. The 50% manual
  review reduction target has not been evaluated.
- The plugin has passed `claude plugin validate`, and the engine behind every skill command has
  been run end to end through the CLI. Loading it in an interactive Claude Code session
  (`--plugin-dir`) and installing it from a GitHub marketplace still need a manual check: the
  automated headless attempt could not authenticate on the build machine.
- Azure DevOps: the pull request reader is tested with recorded answers of `az` and with a local repository, and the pipeline step
  with a local repository. Neither has run against a live Azure DevOps project.
- PR review requires `gh`; it is mocked in tests and has not been run against a live GitHub PR.
- Dart, Kotlin and Swift parsing uses comment/string-aware scanners, not full parsers. Unusual
  syntax (macros, very complex generics) may be misclassified.
- Android and iOS API and UI extraction is partial (see docs/engineering-packs.md). Swift layer rules see
  imports of frameworks and local modules, not the use of types inside one module.
- API data extracted from client code is observed usage, not the backend contract; status codes
  are unknown and documented as `default`. Postman examples cannot carry enums, so enum
  differences against a Postman import are reported as non-breaking.
- The Swagger explorer is subject to the backend's CORS policy.
- Static tools run only for working-tree scopes; PR/branch reviews list them as skipped.
- Business review depends on documented rules; without them it only produces clarification requests.
- Rename detection for uncommitted moves uses ≥ 50% line similarity.

## Test results

Run on Windows 11, Node 24.19, git 2.52:

```
npm test                                  155 tests, 155 pass, 0 fail
node plugins/seneed/scripts/seneed.mjs selftest     ok: 3 packs, 4 technologies, 76 rules, 17 checkers
node plugins/seneed/scripts/sync-pack-agents.mjs --check   up to date
claude plugin validate plugins/seneed     passed
claude plugin validate .                  passed (marketplace)
node tests/evaluation/run-eval.mjs        5 synthetic cases: 14/14 detected, 0 missed, 0 false positives, 0 duplicates, mean 2.3 s
node tests/evaluation/run-api-eval.mjs    11 synthetic cases: 16/16 correctly classified, 0 misclassified, 0 missed, 0 unexpected
```

The evaluation cases are synthetic seeded issues, not real pull requests.

## Next steps

1. Load the plugin in Claude Code (`claude --plugin-dir …/plugins/seneed`) on a real Flutter
   project and run `/seneed:init`, `/seneed:config approve` and `/seneed:review`, including the AI phase.
2. Validate `/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit` and updates.
3. Run the AI evaluation protocol on about 20 real PRs per team.
4. Run `/seneed:docs all` and `/seneed:api` on a real project and review the generated documents
   and API files with the team.
5. Run `init`, `scan`, `ui` and `api` on large production Android and iOS apps and correct what they miss.

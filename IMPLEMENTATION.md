# Implementation tracker

_Last updated: 2026-12-14 · toolkit 0.1.0_

## Current phase

**Phase 2 (Code Review) complete for the deterministic engine and the AI orchestration
contract.** This is the first usable release milestone. Phases 3–4 have not started.

## Phase status

| Phase | Status | Notes |
|---|---|---|
| 1 Foundation | ✅ Done | Manifests, routing, schemas, registry, packs, detection, init, help, config, Flutter adapter |
| 2 Code review | ✅ Done* | *AI review quality is not yet evaluated on real PRs (see Known limitations) |
| 3 Documentation | ⏳ Not started | `/seneed:docs` routes and reports "planned"; `documentation-writer` agent contract exists |
| 4 API intelligence | ⏳ Not started | `/seneed:api` routes and reports "planned"; `api-index.schema.json` defined |
| 5 Android / iOS expansion | 🟡 Partial | Detection, naming, renames, classification, layer rules (Android), ktlint / SwiftLint; no API extraction or docs |
| 6 Distribution and automation | 🟡 Partial | Marketplace + plugin manifests validated by `claude plugin validate`; CI (3 OS × Node 18/22) and release workflows; Actions templates. Not done: install from a published GitHub repo, update flow |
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
- Review scopes: local, staged, branch (merge base), PR (gh metadata, fetch to FETCH_HEAD, base
  standards), feature, file, dir, all; rename detection including moves without `git mv`
- 15 deterministic checkers, 28 rules (common 7, mobile shared 1, Flutter 11, Android 6, iOS 4;
  some AI-assisted)
- Static tools: dart format (check), dart analyze, ktlint, SwiftLint; missing tools reported as skipped
- Reports: JSON (schema-validated) and Markdown; introduced vs pre-existing; standards changes;
  executed and skipped checks; limitations; execution steps
- AI orchestration: deterministic agent selection, context bundle, 8 shared + 3 platform
  agents, findings validator agent, deterministic merge validation
- GitHub Actions templates, CI, release workflow, issue and PR templates
- Tests: 54 automated tests (unit 28, integration 16, regression 10) and a deterministic
  evaluation harness

## Pending tasks

- Phase 3: documentation module (dev, business, tech, onboarding, feature, all, update),
  templates, preservation markers, Mermaid diagrams
- Phase 4: API extraction (Dio/Retrofit/http, then Android and iOS), OpenAPI 3.0.3, Swagger
  explorer (pinned, locally bundled Swagger UI), Postman collections, import, diff, breaking,
  impact, changelog, validate
- Phase 5: Android and iOS feature/placement conventions, platform-specific deterministic rules,
  iOS module-level layering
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
| 11 | Spec layout adjustments: `modules/documentation`, `modules/api`, `tools/*` not created yet | No empty placeholders; they arrive with phases 3–4 |
| 12 | `review all` = whole-project scope with all checks | The spec lists it next to scopes; filters cover the "all checks" sense |

## Supported capabilities (0.1.0)

See [docs/engineering-packs.md](docs/engineering-packs.md#current-support) and
`/seneed:help`, which reflects the registry at run time.

## Known limitations

- AI review quality (recall, precision, review time saved) is **unmeasured**. The 50% manual
  review reduction target has not been evaluated.
- The plugin has passed `claude plugin validate`, and the engine behind every skill command has
  been run end to end through the CLI. Loading it in an interactive Claude Code session
  (`--plugin-dir`) and installing it from a GitHub marketplace still need a manual check: the
  automated headless attempt could not authenticate on the build machine.
- PR review requires `gh`; it is mocked in tests and has not been run against a live GitHub PR.
- Dart, Kotlin and Swift parsing uses comment/string-aware scanners, not full parsers. Unusual
  syntax (macros, very complex generics) may be misclassified.
- Android and iOS support is partial (see the table above). Swift module imports cannot be
  checked by path-based layer rules.
- Static tools run only for working-tree scopes; PR/branch reviews list them as skipped.
- Business review depends on documented rules; without them it only produces clarification requests.
- Rename detection for uncommitted moves uses ≥ 50% line similarity.

## Test results

Run on Windows 11, Node 24.19, git 2.52:

```
npm test                                  54 tests, 54 pass, 0 fail
node plugins/seneed/scripts/seneed.mjs selftest     ok: 2 packs, 3 technologies, 28 rules, 15 checkers
node plugins/seneed/scripts/sync-pack-agents.mjs --check   up to date
claude plugin validate plugins/seneed     passed
claude plugin validate .                  passed (marketplace)
node tests/evaluation/run-eval.mjs        5 synthetic cases: 14/14 detected, 0 missed, 0 false positives, 0 duplicates, mean 2.4 s
```

The evaluation cases are synthetic seeded issues, not real pull requests.

## Next steps

1. Load the plugin in Claude Code (`claude --plugin-dir …/plugins/seneed`) on a real Flutter
   project and run `/seneed:init`, `/seneed:config approve` and `/seneed:review`, including the AI phase.
2. Publish the repository, then validate `/plugin marketplace add OWNER/seneed-devkit` and updates.
3. Run the AI evaluation protocol on about 20 real PRs per team.
4. Start phase 3 (documentation), then phase 4 (API intelligence and Swagger explorer).

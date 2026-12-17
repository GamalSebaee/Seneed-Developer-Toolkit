# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- iOS, Android and Flutter: changed code with strong signs of risky concurrency, such as streams, channels, locks or completers, gets
  one more AI reviewer. Code that handles keys, certificates, encryption or sign-in gets the security reviewer, also in Node.js. They
  read only those files and their changed tests, and Seneed says what it costs before they start. `--fast` leaves them out. Packs can
  add their own with `review_specialists` in `technology.yaml`.
- Stacked branches: findings of earlier reviews of the branches below are not reported again. The report says which are fixed, still
  there or not sure. `--no-earlier` switches it off, to compare two reviews of the same change.
- Coverage: a reviewer names code that it followed in each changed code file. Seneed looks for the names, and the report lists the
  files without one.
- Reviewers name the weakest points of a change. Each one is a finding or a doubt, unless code makes it safe: then the report says why.
  A reviewer without doubts and weak points is noted.
- `findings merge` and `findings verify` accept `--tokens`, for AI tools that show how many tokens were used. After three such
  reviews the estimate comes from them.
- AI reviewers report plausible problems that they cannot prove as doubts. Each one gets a second check and needs a reason to stay
  or go. A review keeps the 8 most important and names the others.
- The AI review looks for tests that can hang or depend on timing, and for comments and documents that promise more than the code does.
- `tests/evaluation/score-review.mjs`: scores a review against the known findings of the same change. The lists stay on your computer.
- `/seneed:review` asks if the project has its own review rules. Write them in your own words, and save them in
  `.seneed/context/review-rules.md` or use them once. The report shows the result of every rule. `--rules saved|none|<file>` and
  `--save-rules` answer in advance; pipelines and git hooks never ask.
- Azure DevOps: `/seneed:review pr 242` or a link, with the Azure CLI or from the commits alone, and open pull requests found by
  itself with the Azure CLI. A pipeline checks every pull request without AI. See `docs/azure-devops.md`.
- Basic mode has exact search words for the iOS rules, can review Azure DevOps pull requests, and suggests smaller reviews.
- iOS: six rules that need no setup and no AI. They find `try!`, `as!` and addresses unwrapped by force, delegates that are not weak,
  subscriptions, timers and observers that are never released, ignored errors, secrets in logs, unchecked certificates,
  `http` addresses, blocked threads, and `@ObservedObject` with a new model.
- A review without approved rules says which checks could not run and what to do, also in the report for people. It also says
  when the rules exist but are not in the base branch yet.
- `/seneed:review --deep`: one AI specialist for each subject, as before. It uses several times more tokens than the new default.
- A review says how many reviewers start and what they cost, as a range, before they start.
- `seneed findings verify`, and `checks` in `seneed_review_submit`: the answers of the second check.
- `/seneed:review` finds the branches by itself (`auto`, the new default): the open pull request and its own target, whatever
  branch you are on, or your branch and its closest base. With several possible changes it shows a list to pick from.
  Projects that already have `review.default_scope: local` keep it until you change it.
- A review report for people, `REV-<date>-report.md`: decision, summary, every issue with its impact and solution, questions to
  discuss and next steps. The `.json` and `.md` reports stay.
- `/seneed:release report` and `/seneed:test report`: decision first, progress since the last report, ticks that stay, next steps,
  and one file a day. Release reports have a folder for each app version. They replace `release-check.md` and `test-gaps.md`.
- `/seneed:test changes`: the missing tests of a pull request or branch, found by itself and read without checking it out.
- `/seneed:api diff|breaking|impact|backend` also write a report for people: what breaks, which screens, what to do and what to
  ask the backend team. Report names have a date in place of random letters.
- `/seneed:upgrade plan`: a summary with size, risk and decisions. Writing the plan again keeps your ticks.
- `/seneed:plan`: the details start with a one-page summary for the person who approves, and the final plan with its own.
- Review reports have a folder for each pull request, branch or commit: `pr-42/REV-20261216-report.md`. A second review on the
  same day asks whether to replace the report or make a new version with the time in its name (`--replace`, `--new-version`).
  The `latest.*` copies are gone: use `seneed report latest`, or `seneed report pr-42` for the newest one of a folder.
- `/seneed:test`: classes with logic, screens and documented business rules that no test names, where each test belongs,
  and a workflow to write the ones you choose.
- `/seneed:upgrade`: plans an upgrade of the Android target SDK, Android Gradle plugin, Kotlin, iOS SDK, Swift or Flutter. It
  lists the places that change, in order, with official sources, and changes nothing.
- `/seneed:release`: store requirements, permissions, privacy manifest, signing, leftovers, secrets and translations.
- `/seneed:review` compares anything: `branch <name> against <base>`, `compare <a> <b>`, `commit <id>`, `last <n>`, `since <tag>`,
  pull request links and GitLab merge requests. Pull requests also work without the GitHub CLI.
- Review filters `accessibility` and `translations`, with rules for Flutter, Android and iOS, and platform, async, logging and
  security rules for Flutter.
- Node.js backends (NestJS, Express, Fastify), partly: `init`, `review`, `docs`, `api` and `test`.
- `/seneed:api backend [folder]`: the app's calls against the code of its backend. `/seneed:api graphql`: operations against the schema.
- `/seneed:ui compare <file>`: the app against design tokens or Figma variables.
- `/seneed:ui`: reads the project's UI from source. `scan` (colors, fonts, text styles, spacing, themes,
  icons, images and problems), `screens`, `screen <name>` and `report` (design guide, screen map,
  `design-tokens.json` and a visual page). Flutter is supported; Android and iOS are partial.
- `/seneed:plan`: prepares a new feature. Collects the details from the developer, files and code, keeps
  asking until nothing is open, records approval or change requests by version, and writes the final plan
  only after approval. Tasks are checked against the project and the approved details.
- `plan` starts by understanding the whole project. Seneed lists its features, screens and API calls, names
  the parts it cannot analyse (such as a backend), and refuses a review until the agent recorded what it read.
- `docs/skills.md` explains every skill, and `AGENTS.md` lets any agent use Seneed from the repo link,
  or from a local clone when the agent can't go online.
- Save locations: name a folder in the request (`--output`, `--save-default` in a terminal) for `docs`,
  `api`, `ui` and `plan`. Folders outside the project and files Seneed did not write need a confirmation.
- `/seneed:config list` and `reset`, and settings changed in plain words. New `config.yaml` files explain
  each setting, and all save locations are together in `output`.
- Native Android: version catalogs, `api`/`impl` feature modules, Kotlin Multiplatform, SDK levels and tool
  versions, Ktor (also `@Resource`) and OkHttp calls, type-safe Navigation Compose, Navigation 3, more Compose
  components, and measured suffixes, placement and layer rules.
- Native iOS: an app and its local Swift packages are one project; XcodeGen, Tuist, the `.xcproj` format of
  Xcode 27.2 and CocoaPods libraries; Swift settings; calls through the project's own API client; value-based
  SwiftUI navigation, tabs and asset symbols; `@Observable`, SwiftData and Composable Architecture roles; layer
  rules for frameworks and local modules.
- 22 rules for Android and iOS, and reviewers that receive the SDK levels and settings of the project with only
  the platform changes that apply to them.
- Generic API envelopes (`ApiResponse<OrderDto>`) become complete models on Android and iOS.
- The `code_pattern` checker, for packs that want to forbid a call or a setting.
- MCP tools `seneed_ui` and `seneed_plan`, with matching prompts and commands for other agents.

### Fixed
- The estimate of a review was far too low: it left out what every reviewer needs to start, and the second check.
- A linter that is not installed, or that cannot run for a pull request, no longer makes a review incomplete. The report still names it.
- Azure DevOps without the Azure CLI: the name of the target is the branch that points to the compared commit. When there is none, or
  several, the report says that it is unknown. Before, it was the closest branch, which could be wrong.
- Two different problems that one reviewer found in the same lines are no longer merged into one.
- A finding that cites a document of the reviewed branch was marked unverified when that branch was not checked out.
- Rules that need an approved standard were listed as passed when the project had none. They are now listed as skipped.
- A review was "partially completed" when agents wrote their name without `seneed:`, and "completed" when only one part of a
  large review was merged.
- In a project that is a subfolder of its repository, the git commands for AI reviewers did not work.
- Reviews, scans and reports before `init` no longer leave an untracked `.seneed/` folder in git.
- Two different findings of one category on neighbouring lines are no longer merged into one.
- A finding with a wrong line number is moved to the line of its quoted code.
- iOS: projects without an `.xcodeproj` in git were not found, and an API client was reported as an endpoint with an
  invalid method.
- Android: a new folder such as `commonMain`, `androidTest` or `feature-orders` is no longer a naming problem.
- Generated files (`*.g.swift`, `*.pb.kt` and others), `package-info.java` and bridging headers are not reviewed for naming.
- Documents for native features show how files use each other.

### Changed
- **AI reviews use far fewer tokens.** One reviewer checks every subject in one pass, where 4 to 6 read the same code before.
  Seneed prepares the changed code in one file, so reviewers do not run git for each file. Images, lock files, binary files and
  files that may hold secrets are checked by the rules but not read by AI. The second check covers only critical, high and
  uncertain findings, after the program validated all of them.
- `/seneed:review branch <name>` on the project's base branch now reviews that branch, and says so.
- In a project with an app and a Node.js backend, the backend is now a component too. The app still gives the project its name.
- Run `/seneed:scan` once after updating: the Android and iOS index has more information.
- `documentation.output` and `api.output` are now `output.docs` and `output.api`. The old names still work.
- `config set` refuses unknown settings and suggests the closest name.

## [0.2.0] - 2026-12-15

Documentation, API intelligence, support for any AI coding agent, and easier team adoption.

### Added
- Basic mode for Claude Code (experimental): when Node.js is missing, Seneed offers to continue with AI only for
  `init`, `review`, `docs` and approving standards. Results are labelled, and the files work in full
  mode once Node.js is installed.
- Basic mode for every other agent (experimental): one downloadable file, `SENEED-BASIC.md`, or
  `seneed setup basic` to add it for teammates without Node.js.
- Review baseline: `/seneed:config baseline` records known issues in
  `.seneed/review-baseline.json`, and reviews show only new ones (`--no-baseline` shows all).
  Security findings and mandatory rules are never hidden; PR and branch reviews use the base
  revision's baseline.
- `seneed report --format sarif|annotations [--output <file>]`: SARIF 2.1.0 for code scanning and
  GitHub Actions annotations.
- Reusable GitHub Action (`action.yml`): findings on the changed lines, job summary, optional
  SARIF. The deterministic workflow template now uses it.
- `seneed setup hooks`: git pre-commit hook that checks staged files.
- Support for any AI coding agent: an MCP server (`seneed-mcp`, no dependencies) exposing every
  operation as a tool, prompts, and agent-neutral instructions for the AI review and docs phases
  (`seneed_instructions`, `seneed_review_submit`, `seneed_docs_apply`), with the same
  deterministic validation of AI findings as the Claude Code plugin.
- `seneed setup`: writes `AGENTS.md` and per-agent MCP configs and commands for Cursor, GitHub
  Copilot (VS Code), Gemini CLI and Windsurf, prints the user-level step for Windsurf and Codex,
  and optionally configures Claude Code without the plugin. Merges existing files.
- npm package `seneed` with `seneed` and `seneed-mcp` commands: `npm install -g seneed`, then
  `seneed setup`; no clone or npx needed. `setup` detects a global install and configures agents
  to start the installed server (`--launcher auto|global|npx|local`; `cmd /c` on Windows).
- Release workflow publishes to npm (with provenance) when `NPM_TOKEN` is set, after checking
  that the tag matches the package, plugin and marketplace versions.
- `/seneed:docs`: developer, business, technical, onboarding and per-feature documentation,
  `all` and `update`. Deterministic sections plus AI-written sections planned for the
  `documentation-writer` agent and applied with `docs-apply` (validated: planned sections only,
  missing file references flagged, business statements labelled). Marker-based merging keeps
  hand-edited sections and text outside markers; `--force` regenerates edited sections.
- `/seneed:api`: `scan` (normalized API index and snapshots), `openapi` (3.0.3), `swagger`
  (locally bundled Swagger UI 5.36.0 with environment selector and production lock),
  `postman`, `import` (OpenAPI 3.x, Swagger 2.0, Postman collections and environments, with a
  required classification and credential redaction), `diff`, `breaking`, `impact`,
  `changelog` and `validate`. Comparisons accept contracts, files, git revisions and
  snapshots, and classify changes using the fields the app actually reads.
- API extraction for Flutter (Dio, Retrofit, `package:http`, json_serializable and `fromJson`
  models), Android (Retrofit in Kotlin and Java; Gson, Moshi and kotlinx.serialization models;
  Gradle build-type base URLs) and iOS (URLSession, Alamofire, endpoint enums and Moya;
  `Codable` with `CodingKeys` and `convertFromSnakeCase`). Android and iOS are partial.
- Documentation facts for Android and iOS adapters.
- Tests for documentation, API workflows and the three extractors; API change evaluation
  (`tests/evaluation/run-api-eval.mjs`) in CI.

### Fixed
- Output cut off on macOS: commands with long output (`init`, `help`, `api impact`) could exit before
  everything was printed, so agents received incomplete JSON.
- False "hard-coded secret" on text labels such as `"Password:"` in minified code, including the Swagger
  files Seneed generates.
- `npm test` works on Node 18 and 20 (`node --test` expands patterns only from Node 21).
- An unknown `--fail-on` or `--min-severity` value is an error; `--fail-on` used to be ignored, so
  the gate always passed.

### Changed
- README rewritten as a step-by-step guide; reference details moved to `docs/`, with a new API guide.

## [0.1.0] - 2026-12-14

First usable milestone: project intelligence and code review.

### Added
- Claude Code marketplace (`seneed-devkit`) and plugin (`seneed`) with eight commands:
  `init`, `scan`, `sync`, `config`, `help`, `review`, `docs`, `api`.
- Deterministic CLI (`scripts/seneed.mjs`) with argument routing, suggestions and structured
  execution results.
- Versioned JSON Schemas: config, standards, pack, technology, rule, finding, review report,
  execution, project index, AI findings, normalized API index.
- Capability registry with engineering packs, adapter interface, external pack loading and
  pack-contributed checkers.
- Mobile pack: Flutter adapter (detection incl. embedded hosts and workspaces, conventions,
  features, components, Dart scanner, dart format/analyze), Android and iOS adapters (detection,
  naming, classification, ktlint/SwiftLint).
- Common pack rules: secrets, sensitive files, prompt-injection text, JSON/YAML validity,
  duplicates, directory naming, standards-change reporting.
- Review engine: local, staged, branch, PR (via gh), feature, file, directory and project
  scopes; trusted base-revision standards; rename detection incl. moves without `git mv`;
  introduced vs pre-existing findings; Markdown + JSON reports.
- AI review: relevant-agent selection, context bundles, eleven agents, findings validation and
  merge (evidence, line ranges, references, duplicates, severity justification).
- Project index with incremental sync and staleness detection.
- GitHub Actions templates (deterministic gate, AI advisory review), CI and release workflows.
- Custom pack example, Flutter sample app, fixtures, unit/integration/regression tests,
  evaluation harness, documentation.

### Not yet implemented
- `/seneed:docs` (phase 3) and `/seneed:api` (phase 4) operations: recognised and reported as
  planned.

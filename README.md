# Seneed DevKit

**Understand. Review. Document. Improve.**

Seneed DevKit is a developer toolkit for AI coding agents. It learns how your project is built, reviews changes against your team's approved standards, writes and maintains project documentation, and turns the APIs your app calls into OpenAPI, a local Swagger explorer, Postman files and breaking-change reports. It starts with Flutter, Android and iOS.

**Works with any AI coding agent.** Seneed ships as an MCP server for Cursor, GitHub Copilot (VS Code), Windsurf, OpenAI Codex, Gemini CLI, Cline and other MCP clients, as a [Claude Code](https://claude.com/claude-code) plugin, and as a plain command-line tool for scripts and CI. The rules, checks and reports are the same everywhere.

A deterministic engine handles everything that needs no judgement: naming, renames, layering, secrets, configuration, API extraction and contract diffs. Specialized AI agents handle what does: architecture, business rules, security, performance, platform pitfalls and documentation prose. Every AI finding must quote real code to reach the report.

> **Release 0.1.0.** All eight commands work. Flutter support is complete; Android and iOS support is partial (details in [Supported technologies](#supported-technologies)). See [IMPLEMENTATION.md](IMPLEMENTATION.md) for exact status.

**Contents:** [Install](#install) · [Use it with your AI agent](#use-it-with-your-ai-agent) ([Claude Code](#claude-code) · [Gemini CLI](#gemini-cli) · [Codex](#openai-codex) · [Cursor](#cursor) · [Copilot](#github-copilot-in-vs-code) · [Windsurf](#windsurf) · [others](#other-mcp-agents)) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Commands](#commands) · [Recipes](#recipes) · [Configuration](#configuration) · [Command line and CI](#command-line-and-ci) · [Supported technologies](#supported-technologies) · [Security](#security-and-privacy)

## Install

You need Node.js 18.17 or later and git. The GitHub CLI (`gh`) is needed only to review pull requests.

Install Seneed once per machine:

```bash
npm install -g seneed
```

Until the npm package is published, install the same thing straight from GitHub: `npm install -g github:GamalSebaee/Seneed-Developer-Toolkit`. Update with `npm update -g seneed`, and check your machine with `seneed doctor`.

Claude Code users can skip this and install the plugin instead (below).

## Use it with your AI agent

Connect each project once, from its root folder, then use Seneed from your agent:

| Agent | Connect a project | Run Seneed |
|---|---|---|
| [Claude Code](#claude-code) | Install the plugin (once per machine) | `/seneed:review`, `/seneed:docs all`, … |
| [Gemini CLI](#gemini-cli) | `seneed setup gemini` | `/seneed:review`, `/seneed:docs all`, … |
| [OpenAI Codex](#openai-codex) | `seneed setup codex`, then run the printed `codex mcp add` once | Ask in plain words |
| [Cursor](#cursor) | `seneed setup cursor` | `/seneed-review`, `/seneed-docs all`, … |
| [GitHub Copilot (VS Code)](#github-copilot-in-vs-code) | `seneed setup copilot` | `/seneed-review`, `/seneed-docs all`, … in agent mode |
| [Windsurf](#windsurf) | `seneed setup windsurf`, then add the printed MCP entry once | `/seneed-review`, `/seneed-docs all`, … |
| [Any other MCP agent](#other-mcp-agents) | Add the `seneed-mcp` server | Ask in plain words |

`seneed setup` with no agent names connects Cursor, Copilot, Gemini CLI, Windsurf and Codex at once. It writes an `AGENTS.md` section that tells every agent how to use Seneed and which rules apply, adds Seneed's MCP server to each agent's project configuration, and adds commands in each agent's own format. It merges with your existing files and never removes other content. Running it again changes nothing. Options such as `--dry-run`: [docs/ai-agents.md](docs/ai-agents.md).

In **every** agent you can also just ask: *"review my changes with Seneed"*, *"generate the onboarding docs with Seneed"*, *"show the breaking changes in the new API version"*. To check the connection, ask the agent to **run seneed_help**.

### Claude Code

Install the plugin from the GitHub marketplace (inside Claude Code):

```
/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
/plugin install seneed@seneed-devkit
```

Open Claude Code in your project and use the `/seneed:` commands: `/seneed:init`, `/seneed:review`, `/seneed:docs`, `/seneed:api`, `/seneed:config`, `/seneed:scan`, `/seneed:sync`, `/seneed:help`. Claude Code runs the AI review roles as parallel subagents.

To develop the plugin from a clone: `claude --plugin-dir /path/to/Seneed-Developer-Toolkit/plugins/seneed`. To use Seneed in Claude Code through MCP instead of the plugin, run `seneed setup claude` (writes `.mcp.json` and a `CLAUDE.md` import of `AGENTS.md`). Private repositories, updates and uninstalling: [docs/installation.md](docs/installation.md).

### Gemini CLI

```bash
cd /path/to/your/app
seneed setup gemini
gemini
```

`setup` writes `.gemini/settings.json` (the MCP server), `.gemini/commands/seneed/*.toml` and a `GEMINI.md` that imports `AGENTS.md`. Type `/mcp` in Gemini CLI to see the `seneed` server and its tools. Then:

```
/seneed:init
/seneed:review
/seneed:review pr 125 security
/seneed:docs all
/seneed:api breaking
```

### OpenAI Codex

Codex reads `AGENTS.md` by itself. Its MCP servers live in your user settings, so register Seneed once per machine with the command `setup` prints:

```bash
cd /path/to/your/app
seneed setup codex                # writes AGENTS.md and prints the next line
codex mcp add seneed -- seneed-mcp
codex
```

On Windows the printed command is `codex mcp add seneed -- cmd /c seneed-mcp`. Codex has no project commands, so ask in plain words:

> Initialize Seneed for this project.
> Review my local changes with Seneed.
> Run a Seneed security review of PR 125.
> Import backend/openapi-v2.yaml into Seneed as new_version and list the breaking changes.

### Cursor

```bash
cd /path/to/your/app
seneed setup cursor
```

`setup` writes `.cursor/mcp.json` and `.cursor/commands/seneed-{init,review,docs,api}.md`. Reload Cursor and make sure the `seneed` server is enabled in Cursor's MCP settings. Then, in the agent chat: `/seneed-init`, `/seneed-review`, `/seneed-review pr 125 security`, `/seneed-docs all`, `/seneed-api swagger`.

### GitHub Copilot in VS Code

```bash
cd /path/to/your/app
seneed setup copilot
```

`setup` writes `.vscode/mcp.json` and `.github/prompts/seneed-*.prompt.md`. In VS Code, start the `seneed` server (the *Start* link in `.vscode/mcp.json`, or *MCP: List Servers*), switch Copilot Chat to **Agent** mode, then use `/seneed-init`, `/seneed-review`, `/seneed-docs`, `/seneed-api` and add the arguments after the command. If you already have a `.vscode/mcp.json` with comments, `setup` leaves it untouched and prints the entry to paste.

### Windsurf

```bash
cd /path/to/your/app
seneed setup windsurf
```

`setup` writes `.windsurf/workflows/seneed-*.md` and prints an MCP entry: add it once to Windsurf's MCP configuration (Cascade › MCP servers › view raw config) and refresh. Then in Cascade: `/seneed-init`, `/seneed-review`, `/seneed-docs all`, `/seneed-api breaking`.

### Other MCP agents

Cline, Continue, Zed, JetBrains AI Assistant and any other MCP client: add a stdio server named `seneed` with the command `seneed-mcp` (on Windows: `cmd` with the arguments `/c seneed-mcp`), and point your agent at the `AGENTS.md` that `seneed setup` writes. Then ask in plain words. All tools take an optional `project_root`; otherwise the server uses the folder it was started in.

### Without an AI agent

Every operation also runs in a terminal or CI: `seneed review`, `seneed docs all`, `seneed api breaking --json`. The AI review roles and AI-written documentation sections need an agent; everything else is deterministic. See [Command line and CI](#command-line-and-ci).

## Quick start

The same six steps in each agent's syntax. Run them from your project's root folder.

| Step | Claude Code / Gemini CLI | Cursor / Copilot / Windsurf | Codex, or any agent (ask) |
|---|---|---|---|
| 1. Detect the stack, propose standards | `/seneed:init` | `/seneed-init` | "Initialize Seneed for this project" |
| 2. Read `.seneed/standards.yaml` and fix anything wrong | *(you, in your editor)* | | |
| 3. Approve the standards | `/seneed:config approve` (Claude Code); ask in Gemini | ask | "Approve the Seneed standards, approved by <your name>" |
| 4. Review your local changes | `/seneed:review` | `/seneed-review` | "Review my local changes with Seneed" |
| 5. Generate the documentation | `/seneed:docs all` | `/seneed-docs all` | "Generate all documentation with Seneed" |
| 6. Build the API explorer | `/seneed:api swagger` | `/seneed-api swagger` | "Build the Seneed Swagger explorer" |

Reviews enforce only approved standards, and agents are told never to approve on your behalf: step 3 is your decision.

Commit `.seneed/config.yaml`, `.seneed/standards.yaml`, `.seneed/context/` and `.seneed/api/contracts/` so the whole team shares them. Generated data (index, reports, cache, original imported files) is git-ignored by the `.seneed/.gitignore` that `init` writes.

More examples, the same in every agent (Claude Code syntax shown; use `/seneed-…` in Cursor, Copilot and Windsurf, or plain words in Codex):

```
/seneed:review pr 125 architecture        # architecture review of a pull request
/seneed:review branch develop security    # security review of your branch
/seneed:docs feature orders               # document one feature
/seneed:docs update                       # refresh docs, keeping your edits
/seneed:api import backend/openapi-v2.yaml --as new_version
/seneed:api breaking                      # what the new API version breaks
/seneed:api impact                        # which files to change
/seneed:api changelog                     # What's New document for the team
```

The [Commands](#commands) section documents every command, scope, filter and option.

## How it works

```
Claude Code ──/seneed:*──► skills (thin) ─────┐
Cursor · Copilot · Windsurf                    ├──► scripts/seneed.mjs (deterministic CLI)
Codex · Gemini · Cline ──MCP──► mcp/server.mjs ┘        ├─ core/     config · registry · git · project · validation
                                                        ├─ modules/  review · project-intelligence · documentation · api
                                                        └─ packs/    common · mobile/{flutter, android, ios} · your packs
AI phase (any agent): role instructions ──► JSON results ──► Seneed validates against the source ──► report / documents
```

**What lives in `.seneed/`:**

| Path | What it is | Commit it? |
|---|---|---|
| `config.yaml` | Project settings: components, base branch, review options, docs and API output | Yes |
| `standards.yaml` | Naming, architecture and layering standards, each with its origin (detected, inferred, default) and approval status | Yes |
| `context/` | Approved human knowledge: `business.md`, `features/<feature>.md`, glossary. Never overwritten by Seneed | Yes |
| `index/` | Generated project index: features, components, dependencies, `api.json` | No |
| `reports/` | Review reports (`reviews/`) and API reports (`api/`), Markdown and JSON | No |
| `api/contracts/` | Imported API contracts in normalized form, and their registry | Yes |
| `api/imports/`, `api/snapshots/` | Original imported files (credentials redacted); API snapshots saved by `scan` | No / optional |
| `cache/` | Plans and batches for AI-written documentation | No |

**Three principles apply to every command:**

1. **Nothing is enforced until a human approves it.** `init` *proposes* standards; `/seneed:config approve` makes them binding.
2. **Every statement says where it comes from.** Business documentation labels each claim **Approved** (from `.seneed/context`), **Observed** (implemented in code, with a file reference), **Inferred** or **Unknown**. API data extracted from app code is *observed client usage*, never presented as the backend's contract.
3. **Read-only by default.** Reviews never modify code. Generated documents are written only inside Seneed's own markers, so your hand-written text survives every update.

## Commands

| Command | What it does |
|---|---|
| [`/seneed:init`](#seneedinit) | Detect the project and propose configuration and standards |
| [`/seneed:config`](#seneedconfig) | Show, validate, approve, read and change configuration |
| [`/seneed:scan`, `/seneed:sync`](#seneedscan-and-seneedsync) | Build or incrementally refresh the project index |
| [`/seneed:review`](#seneedreview) | Review code against approved standards (read-only) |
| [`/seneed:docs`](#seneeddocs) | Generate and update project documentation |
| [`/seneed:api`](#seneedapi) | Extract, document, compare and validate APIs |
| `/seneed:help [command]` | Commands, examples, and the packs and capabilities registered right now |

### /seneed:init

```
/seneed:init [--dry-run] [--force]
```

Detects technologies (including Android/iOS hosts embedded in a Flutter app, and monorepos), architecture, libraries, features and git settings. Writes `.seneed/config.yaml`, `.seneed/standards.yaml` and `.seneed/context/` templates, then runs a first scan.

- `--dry-run` shows what would be written and writes nothing.
- `--force` regenerates the proposal. The previous `standards.yaml` is backed up; `.seneed/context/` is never overwritten.

### /seneed:config

```
/seneed:config                                  # show effective configuration, standards, packs
/seneed:config validate                         # check config.yaml and standards.yaml against the schemas
/seneed:config approve                          # approve the proposed standards
/seneed:config get review.minimum_severity
/seneed:config set git.base_branch develop
```

### /seneed:scan and /seneed:sync

`/seneed:scan` rebuilds the project index in `.seneed/index/`. `/seneed:sync` updates it incrementally from the files changed since the last analysis and falls back to a full scan when that is unreliable (for example after a configuration change). Other commands sync automatically, so you rarely need these directly.

### /seneed:review

```
/seneed:review [scope] [filters...] [--min-severity <level>] [--deterministic-only] [--fail-on <severity>] [--no-baseline]
```

| Scope | Reviews |
|---|---|
| *(none)* or `local` | Staged, unstaged and new files (respecting `.gitignore`) against `HEAD` |
| `staged` | Staged changes only |
| `branch <base>` | Commits on the current branch since it left `<base>` |
| `pr <number>` | A GitHub pull request, without touching your working tree (needs `gh`) |
| `feature <name>` | Every file of a feature |
| `file <path>`, `dir <path>` | One file or folder |
| `all` | The whole project, every check |

Filters, combinable: `style` (deterministic only, no AI), `architecture`, `business`, `security`, `performance`, `api`, `tests`.

```
/seneed:review                          # before you commit
/seneed:review style                    # fast naming and structure check, no AI
/seneed:review pr 125 architecture      # architecture review of a pull request
/seneed:review branch develop security  # security review of your branch
/seneed:review feature orders
```

The report (`.seneed/reports/reviews/<id>.md` and `.json`) separates findings **introduced by the change** from pre-existing ones, lists skipped checks (for example `dart analyze` when dependencies are not resolved), and never calls a review clean when a check did not run.

<details>
<summary>Example review output</summary>

Approved names are `customer_list_page.dart` and `customer_repository.dart`; a developer renames them to `CustomerListScreen.dart` and `CustomerRepo.dart` and adds `CustomerManager.dart`:

```
Review REV-20261214-134036-kszx: changes required (partially_completed)
Files reviewed 3/3 | critical 1 high 3 medium 5 low 0 info 0 | introduced 9, pre-existing 0
  FIND-001 CRITICAL lib/features/customers/presentation/CustomerManager.dart:8  Possible hard-coded secret (stripe-secret)
  FIND-002 HIGH     lib/features/customers/domain/repositories/CustomerRepo.dart  Inconsistent rename
  FIND-003 HIGH     lib/features/customers/presentation/CustomerManager.dart:1  Forbidden dependency: presentation → data_sources
  FIND-004 HIGH     lib/features/customers/presentation/pages/CustomerListScreen.dart  Inconsistent rename
  FIND-005 MEDIUM   .../CustomerRepo.dart  File naming convention violation
  FIND-006 MEDIUM   .../CustomerRepo.dart:3  Missing required "_repository.dart" suffix for a repository
  ...
  skipped: flutter.dart-analyze: Dependencies are not resolved. Run `flutter pub get` first.
Report: .seneed/reports/reviews/REV-20261214-134036-kszx.md
```

</details>

### /seneed:docs

```
/seneed:docs dev | business | tech | onboarding | feature <name> | all | update [--force]
```

| Operation | Writes (under `docs/` by default) |
|---|---|
| `dev` | `developer/overview.md`, `setup.md` (prerequisites, commands, `--dart-define` keys found in code), `architecture.md`, `structure.md`, `standards.md`, `new-feature.md` |
| `tech` | `technical/architecture.md`, `data-flow.md`, `integrations.md` (APIs, base URLs, authentication) |
| `business` | `business/overview.md`, `features.md`, `roles.md`, `workflows/<feature>.md` |
| `onboarding` | `onboarding/guide.md` |
| `feature <name>` | `features/<name>.md`: components, screens, data flow, APIs, tests |
| `all` | Everything above, for every feature |
| `update` | Refreshes every document generated before and lists features that have no documentation yet |

How it works:

- **Facts first, prose second.** Seneed writes the deterministic sections (tables, commands, file lists, diagrams) itself. Sections that need explanation are written by your AI agent (the documentation-writer role) and validated before they are saved: unknown sections are rejected, references to files that do not exist are flagged, and unlabelled business statements are marked *Inferred*.
- **Your edits are safe.** Generated content sits between `<!-- seneed:begin … -->` / `<!-- seneed:end … -->` markers. If you edit inside a section, `update` keeps your version and tells you; text outside the markers is never touched. `--force` regenerates the edited sections (still never the text outside markers).
- **Business knowledge comes from you.** Put approved rules in `.seneed/context/business.md` and `.seneed/context/features/<feature>.md`; they are quoted as **Approved**. Without them, behaviour seen in code is shown as **Observed**, never as a requirement.
- Running the same operation twice changes nothing.

### /seneed:api

```
/seneed:api scan | openapi | swagger | postman | validate [file]
/seneed:api import <file> --as baseline|new_version|proposed|reference [--name <name>] [--force]
/seneed:api diff | breaking | impact | changelog [from] [to]
```

**Document the API your app calls**

| Operation | Result |
|---|---|
| `scan` | Extracts endpoints, parameters, request and response models, JSON field names, nullability, base URLs, authentication and pagination into `.seneed/index/api.json`, and keeps a snapshot for later comparisons |
| `openapi` | `docs/api/openapi.json` (OpenAPI 3.0.3, validated). Each operation links back to the source line that calls it |
| `swagger` | A self-contained Swagger UI explorer in `docs/api/` (no CDN, works offline) with an environment selector |
| `postman` | `docs/api/postman_collection.json` and `postman_environment.json`, with `{{baseUrl}}` and `{{token}}` placeholders and never real credentials |
| `validate [file]` | Validates the generated files, imported contracts and the API index, or one file you name |

Open the explorer:

```bash
python -m http.server 8080 --bind 127.0.0.1 --directory docs/api
# or, without Python:
node /path/to/Seneed-Developer-Toolkit/plugins/seneed/tools/swagger-explorer/serve.mjs docs/api --port 8080
```

Then browse to <http://localhost:8080>. Requests are sent only when you press *Execute*; tokens stay in the page's memory. Environments marked `production` have *Try it out* disabled unless you set `api.allow_production_testing: true`. If the browser reports a CORS error, the backend must allow `http://localhost:8080` (or use the Postman collection).

**Compare against the backend's contract**

`import` reads OpenAPI 3.x, Swagger 2.0, Postman collections and Postman environments (YAML or JSON). You must say what the file is:

| `--as` | Meaning |
|---|---|
| `baseline` | The approved contract you compare against. Replacing it needs `--force`; the old one is archived |
| `new_version` | A new version from the backend team |
| `proposed` | A contract under discussion |
| `reference` | For comparison only |

Postman scripts are never executed; credentials in headers and auth blocks are redacted, and environment values are dropped (only variable names are kept).

`diff`, `breaking`, `impact` and `changelog` compare two sources. With no arguments they pick, in order: `baseline` vs the latest imported version, `baseline` vs the source code, or the last snapshot vs the source code. Name sources explicitly with:

| Source | Meaning |
|---|---|
| `source` | The API as the app calls it now |
| `baseline`, `latest` | The approved baseline; the newest `new_version` or `proposed` import |
| `<name>` | An imported contract by name (the file name, or `--name`) |
| `<path>` | Any OpenAPI, Swagger, Postman or Seneed index file |
| `rev:<git-ref>` | The API as the app called it at a commit, branch or tag (`rev:main`, `rev:v2.3.0`) |
| `snapshot:<name>` | A snapshot saved by an earlier `scan` |

| Operation | Result |
|---|---|
| `diff` | Every change, classified ⛔ breaking, ⚠️ potentially breaking, ✅ non-breaking, ℹ️ informational or ❓ unknown |
| `breaking` | Breaking and potentially breaking changes only, each with evidence, affected models and feature, and the **required client action**. Possible renames are listed as questions, never assumed |
| `impact` | For each affected endpoint, the files to update (data source, model, repository, state management, screens, tests), **confirmed** through import chains or **inferred** from the feature, and endpoints with no tests |
| `changelog` | A *What's New* document in `docs/api/changelog/` (Markdown and JSON): added, removed and modified endpoints, request and response changes, affected features, required actions, migration advice and open questions |

Classifications take into account what the app actually reads: removing a response field the app parses is **breaking**, removing one it never reads is **non-breaking**.

<details>
<summary>Example: the backend ships v2</summary>

```
/seneed:api import backend/openapi-v1.yaml --as baseline
/seneed:api import backend/openapi-v2.yaml --as new_version
/seneed:api breaking
```

```
baseline (openapi-v1.yaml v1.4.0)  ->  new_version openapi-v2 v2.0.0
breaking 6 | potentially breaking 3 | non-breaking 2 | informational 1 | unknown 0
  CHG-001 breaking              POST /api/v1/orders/{orderId}/cancel endpoint_removed
  CHG-003 breaking              GET /api/v1/customers              field_removed [].full_name
  CHG-006 potentially_breaking  GET /api/v1/orders                 enum_changed [].status
  CHG-007 breaking              GET /api/v1/orders                 type_changed [].total_amount
  CHG-008 breaking              POST /api/v1/orders                field_added channel
  ...
Report: .seneed/reports/api/API-BREAKING-20261214-143847-pnhc.md
```

Then `/seneed:api impact` lists `order_model.dart`, `order_remote_data_source.dart`, `order_repository_impl.dart` and the screens that use them, and `/seneed:api changelog` writes the release note for the team.

</details>

## Recipes

**Before you push.** `/seneed:review` (or `/seneed:review style` for a quick, AI-free pass).

**Review a teammate's pull request.** `/seneed:review pr 125`. Your working tree is not touched, and the PR is judged by the standards on its *base* branch.

**Gate pull requests in CI.** Add the reusable action (`uses: GamalSebaee/Seneed-Developer-Toolkit@main`): no AI cost, and findings appear on the changed lines of the pull request. Ready-made workflows, including an optional AI advisory review, are in [integrations/github-actions](integrations/github-actions). See [docs/github-integration.md](docs/github-integration.md).

**Adopt Seneed on an existing project.** After approving the standards, run `/seneed:config baseline` and commit `.seneed/review-baseline.json`. Reviews then leave out today's issues and show only new ones. Security findings and mandatory rules always stay visible, and `--no-baseline` shows everything.

**Check every commit.** `seneed setup hooks` installs a git pre-commit hook that checks staged files without AI and blocks new findings of severity `high` or above (`--fail-on` changes it). Each developer runs it once; `git commit --no-verify` skips it.

**Onboard a new developer.** `/seneed:docs onboarding` and `/seneed:docs dev`, then point them to `docs/onboarding/guide.md`. Re-run `/seneed:docs update` after significant changes.

**Document a feature you just built.** `/seneed:docs feature payments`, then add the approved business rules to `.seneed/context/features/payments.md` and run it again.

**The backend team published a new API version.** Import it (`--as new_version`), then `breaking`, `impact` and `changelog`. Fix what `impact` lists, then re-run `breaking` against `source` to confirm.

**Did my branch change the API?** `/seneed:api diff rev:develop source`.

**Give QA something to test with.** `/seneed:api swagger` and `/seneed:api postman`, after adding the environments to `.seneed/config.yaml` (below).

## Configuration

`.seneed/config.yaml` is created by `init` and validated against [a schema](plugins/seneed/schemas/config.schema.json). The parts you are most likely to change:

```yaml
git:
  base_branch: develop
review:
  minimum_severity: low          # findings below are counted, not listed
  ignore: ["**/*.g.dart", "build/**"]
  tools: { static_analysis: true, tests: false }   # tests execute project code: off by default
documentation:
  output: docs
api:
  output: docs/api
  default_environment: staging
  allow_production_testing: false
  environments:
    - { name: development, base_url: "http://localhost:3000" }
    - { name: staging, base_url: "https://staging.api.example.com" }
    - { name: production, base_url: "https://api.example.com", production: true }
packs:
  external: []                   # paths to trusted engineering packs
```

Use `/seneed:config set <key> <value>` for single values and `/seneed:config validate` after editing the file by hand. Full reference: [docs/configuration.md](docs/configuration.md).

## Command line and CI

Every command also runs without any AI agent, which is how the CI templates use it. AI review and AI-written documentation sections need an AI agent (Claude Code or any MCP client); everything else is deterministic.

```bash
npm install -g seneed
seneed review branch develop --deterministic-only --fail-on high
seneed api breaking --json
seneed docs update
```

Add `--json` for machine-readable output. Exit codes: `0` success, `1` usage error (unknown command or arguments, with a suggestion), `2` the operation failed or `api validate` found an invalid file, `3` `review --fail-on` threshold reached.

CLI-only commands: `setup` (connect AI agents, see [docs/ai-agents.md](docs/ai-agents.md)), `setup hooks` (git pre-commit hook), `doctor` (environment check), `selftest` (validates packs, rules and schemas), `version`, `report [id|latest] [--format markdown|sarif|annotations] [--output <file>]` (print or export a review report).

## Supported technologies

| Capability | Flutter | Android | iOS |
|---|---|---|---|
| Project, feature and architecture detection | ✅ | ✅ partial | ✅ partial |
| Review: naming, renames, layering, secrets, config files | ✅ | ✅ partial | ✅ partial |
| Static tools (read-only, when installed) | `dart format`, `dart analyze` | ktlint, detekt | SwiftLint |
| AI review agents | ✅ | ✅ | ✅ |
| Documentation | ✅ | ✅ partial | ✅ partial |
| API extraction | Dio, Retrofit (Dart), `package:http`; json_serializable and hand-written `fromJson` | Retrofit (Kotlin and Java); Gson, Moshi and kotlinx.serialization models; Gradle build-type base URLs | URLSession, Alamofire, endpoint enums and Moya `TargetType`; `Codable` with `CodingKeys` and `convertFromSnakeCase` |

*Partial* means the main patterns are covered and anything else is reported, not guessed: for example OkHttp or Ktor requests built by hand on Android, or URLs assembled across several types on iOS, appear as notes in the scan output. Status codes cannot be known from client code, so generated OpenAPI documents responses as `default`.

**Future engineering domains** (backend, frontend, DevOps, QA, data, AI) can be added as **engineering packs** without changing the core; none is included yet. [examples/custom-pack](examples/custom-pack) is a working pack contributed from outside the core.

## Contributing

Teams extend Seneed with packs, adapters, rules, skills and agents. Start with [CONTRIBUTING.md](CONTRIBUTING.md), then the guides: [create a pack](docs/create-a-pack.md), [an adapter](docs/create-an-adapter.md), [a skill](docs/create-a-skill.md), [an agent](docs/create-an-agent.md). Architecture: [docs/architecture.md](docs/architecture.md).

Development: `npm install`, then `npm test` (unit, integration and regression tests), `npm run validate` (self-test), `node tests/evaluation/run-eval.mjs` (review evaluation) and `node tests/evaluation/run-api-eval.mjs` (API change classification).

## Roadmap

1. ✅ Foundation: manifests, command routing, schemas, registry, packs, detection, init, help, config
2. ✅ Code review: deterministic engine, AI agents, findings validation, PR and branch reviews. *AI review quality has not yet been evaluated on real pull requests.*
3. ✅ Documentation generator with marker-based updates
4. ✅ API intelligence: extraction, OpenAPI, Swagger explorer, Postman, contract import, diff, breaking changes, impact, changelog
5. 🟡 Android and iOS: API extraction and documentation are in (partial); deeper review rules remain
6. 🟡 Distribution: CI templates done; marketplace installation from a published repository not yet validated
7. 🟡 Team extensibility: contribution guides and a working custom pack done

The goal of reducing manual review effort by about 50% has **not been measured yet**. [tests/evaluation](tests/evaluation) describes how to measure it.

## Security and privacy

Reviews are read-only: Seneed never modifies source, commits, pushes, approves or merges, and never posts to GitHub unless your workflow is configured to. It never sends requests to your APIs; the explorer does so only when you press *Execute*. No telemetry. Secrets are redacted from reports and imported files. Source code, documents and imported contracts are treated as untrusted data. Your AI agent sends the project context it reads to its configured AI provider, so running locally is **not** offline AI processing. The MCP server itself makes no network calls (the npx launcher downloads the toolkit from GitHub on first use). See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Third-party components, including the bundled Swagger UI (Apache-2.0): [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

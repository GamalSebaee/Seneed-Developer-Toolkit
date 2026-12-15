# Command reference

Every command routes its arguments through `seneed.mjs route <command> <args>` first. Unknown
arguments return an error with the closest supported alternative; nothing else runs in their
place. Run `/seneed:help <command>` for the live version of this page.

## /seneed:init `[--dry-run] [--force]`

Detects the project and proposes configuration and standards. `--dry-run` writes nothing.
`--force` replaces existing `config.yaml`/`standards.yaml` after backing them up to
`.seneed/cache/backup-<time>/`. Without `--force`, proposals for existing files are written to
`.seneed/cache/init/*.proposed.yaml`. `context/business.md` is never overwritten.

## /seneed:scan

Full analysis into `.seneed/index/`: `project.json` (per-file entries, metadata),
`features.json`, `components.json`, `dependencies.json`.

## /seneed:sync

Incremental update since the last analysis (size, mtime and content hash per file). Falls back
to a full scan when the toolkit or adapter version changed, config or standards changed, the
components changed, or more than 30% of files changed. Reports affected features.

## /seneed:config `[show | validate | approve | baseline | get <key> | set <key> <value>]`

| Operation | Behaviour |
|---|---|
| `show` (default) | Effective config, standards status, registered packs |
| `validate` | Schema validation of config, standards and packs, with locations |
| `approve [--by "<name>"]` | Marks standards approved with name (default: `git config user.name`) and time |
| `baseline [--force]` | Records every current deterministic finding in `.seneed/review-baseline.json`, so reviews show only new ones. `--force` replaces an existing baseline. See [configuration.md](configuration.md#review-baseline) |
| `get review.minimum_severity` | One value |
| `set git.base_branch develop` | Writes one value; refuses values that fail the schema; keeps comments |

## /seneed:help `[command]`

## /seneed:review `[scope] [filters...]`

Scopes (one at most):

| Scope | Reviews | Baseline |
|---|---|---|
| *(none)* / `local` | staged + unstaged + untracked files (respecting .gitignore) | `HEAD` |
| `staged` | the index only | `HEAD` |
| `branch <base>` | commits on the current branch since the merge base with `<base>` (local or `origin/<base>`) | merge base |
| `pr <n>` | GitHub PR `<n>` via `gh`; fetches commits if missing (FETCH_HEAD only) | merge base; standards from PR base |
| `feature <name>` | all files of a feature from the index | none |
| `file <path>` / `dir <path>` | one file / directory | none |
| `all` | the whole project | none |

Filters (combinable): `style`, `architecture`, `business`, `security`, `performance`, `api`, `tests`.
`style` is fully deterministic (no AI agents).

Flags: `--min-severity <level>`, `--deterministic-only` (skip AI, for CI), `--fail-on <severity>`
(CLI exit code 3 when an introduced finding is at or above it), `--no-baseline` (also list the
known issues in `.seneed/review-baseline.json`). An unknown severity is an error, so a typo cannot
disable a CI gate.

`seneed report [id|latest] --format sarif --output review.sarif` exports a review as SARIF 2.1.0;
`--format annotations` prints GitHub Actions annotations. Both leave out pre-existing findings.

Without a base revision (feature/file/dir/all), findings have `introduced_by_change: null`.

## /seneed:docs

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

The output folder is `documentation.output`. Sections that need prose are listed in a plan
(`.seneed/cache/docs/<id>/plan.json`) that the agent works through and applies with `docs-apply`.
`feature <name>` with an unknown name fails and lists the known features.

## /seneed:api

Explained with examples in [api-guide.md](api-guide.md).

| Operation | Arguments | Writes |
|---|---|---|
| `scan` | | `.seneed/index/api.json`, `.seneed/api/snapshots/<commit>-<hash>.json` |
| `openapi` | | `<api.output>/openapi.json` |
| `swagger` | | `<api.output>/`: `openapi.json`, `index.html`, `assets/`, `environments.json`, `README.md` |
| `postman` | | `<api.output>/postman_collection.json`, `postman_environment.json` |
| `import` | `<file> --as baseline\|new_version\|proposed\|reference [--name <n>] [--force]` | `.seneed/api/contracts/<name>.json`, `registry.json`, `.seneed/api/imports/<time>-<file>` |
| `diff`, `breaking`, `impact` | `[from] [to]` | `.seneed/reports/api/API-*.md` and `.json` |
| `changelog` | `[from] [to]` | `<api.output>/changelog/<date>-<id>.md` and `.json` |
| `validate` | `[file]` | nothing (exit code 2 when a file is invalid) |

Sources for `from` / `to`: `source`, `baseline`, `latest`, an imported contract name, a file
path, `rev:<git-ref>`, `snapshot:<name>`. Defaults: baseline vs latest import, else baseline vs
source, else last snapshot vs source. `import` without `--as` is refused; replacing the baseline
needs `--force` and archives the previous one.

## Command line

Every command also runs without any AI agent, which is how the CI templates use it. AI review and AI-written documentation sections need an AI agent (Claude Code or any MCP client); everything else is deterministic.

```bash
npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
seneed review branch develop --deterministic-only --fail-on high
seneed api breaking --json
seneed docs update
```

Add `--json` for machine-readable output. Exit codes: `0` success, `1` usage error (unknown command or arguments, with a suggestion), `2` the operation failed or `api validate` found an invalid file, `3` `review --fail-on` threshold reached.

CLI-only commands: `setup` (connect AI agents, see [ai-agents.md](ai-agents.md)), `setup hooks` (git pre-commit hook), `doctor` (environment check), `selftest` (validates packs, rules and schemas), `version`, `report [id|latest] [--format markdown|sarif|annotations] [--output <file>]` (print or export a review report).

Internal commands used by the skills and the MCP server:

`findings merge --report <id> --input <file>...` (used by the review skill),
`docs-apply --plan <plan.json> --input <sections.json>...` (used by the docs skill). The MCP server is `mcp/server.mjs` (`seneed-mcp`).

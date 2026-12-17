# Command reference

Every option of every command. For an introduction with examples, read [All Seneed skills](skills.md).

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

## /seneed:config `[show | list | validate | approve | baseline | get <key> | set <key> <value> | reset <key>]`

| Operation | Behaviour |
|---|---|
| `show` (default) | Effective config, standards status, registered packs |
| `validate` | Schema validation of config, standards and packs, with locations |
| `approve [--by "<name>"]` | Marks standards approved with name (default: `git config user.name`) and time |
| `baseline [--force]` | Records every current deterministic finding in `.seneed/review-baseline.json`, so reviews show only new ones. `--force` replaces an existing baseline. See [configuration.md](configuration.md#review-baseline) |
| `list` | Every setting with its value, default, allowed values and description, read from the schema |
| `get review.minimum_severity` | One value |
| `set git.base_branch develop` | Writes one value; refuses values that fail the schema and names that do not exist; keeps comments. Lists may be written as `a/**, b/**` |
| `reset output.docs` | Restores the default |

In an AI agent you can also describe the change: `/seneed:config save plans in planning/features`.
`approve` and `baseline` always need the exact command.

## /seneed:help `[command]`

## /seneed:review `[scope] [filters...]`

Scopes (one at most):

| Scope | Reviews | Baseline |
|---|---|---|
| *(none)* / `local` | staged + unstaged + untracked files (respecting .gitignore) | `HEAD` |
| `staged` | the index only | `HEAD` |
| `branch <base>` | commits on the current branch since the merge base with `<base>` (local or `origin/<base>`). On the project's base branch, `branch <name>` reviews that branch instead, and says so | merge base |
| `branch <name> against <base>` | commits of `<name>`; also `vs`, `into`, `to`. Nothing is checked out | merge base |
| `compare <a> <b>`, `<a>..<b>` | what `<b>` has that `<a>` does not: branches, tags or commits. Without `<b>`: `HEAD` | merge base |
| `commit <id>` | one commit | its first parent |
| `last <n>`, `since <ref>` | the last `<n>` commits; everything since a tag, branch or commit | `HEAD~<n>`; merge base |
| `pr <n or link> [against <base>]` | GitHub PR via `gh`, [Azure DevOps](azure-devops.md) PR via `az` or from its commits. Without `gh`, or for a GitLab merge request, its commits are fetched and compared with `<base>` or the project's base branch. Fetches write FETCH_HEAD only | merge base; standards from PR base |
| `feature <name>` | all files of a feature from the index | none |
| `file <path>` / `dir <path>` | one file / directory | none |
| `all` | the whole project | none |

Filters (combinable): `style`, `architecture`, `business`, `security`, `performance`, `api`, `tests`, `accessibility`,
`translations`. `style` is fully deterministic (no AI agents).

AI review: one reviewer checks every subject in one pass. `--deep` uses one specialist for each subject (architecture,
security, performance, API, platform) and several times more tokens. Very large changes are split between reviewers, and
each reads only its own part. Critical, high and uncertain findings get a second check.

Risky code gets one more reviewer, which reads only those files and their changed tests. `--fast` leaves it out. There are two:

- **Concurrency** (iOS, Android, Flutter): streams, channels, continuations, completers, locks, `@unchecked Sendable`
- **Security** (also Node.js): keys and secure storage, certificates, encryption, sign-in, bridges to web pages, shell commands

**Stacked branches.** When your branch starts from another branch that was reviewed in this folder, Seneed follows the findings of that
review: up to 5 branches down. The report says which are fixed, still there or not sure, and does not report them again.
Use `--no-earlier` to switch this off, for example to compare two reviews of the same change.

**What was really read.** Each reviewer names code that it followed in every changed code file. Seneed checks that the names exist.
Files without one are listed under "Not checked, and good to know": look at those yourself.

**Weak points.** Each reviewer names the places where the change is most likely to go wrong. They are findings, or doubts that get a
second check. When code makes one safe, the full report says why.

**Tokens.** Every reviewer needs about 40,000 to 55,000 tokens to start and work, also for a small change. Some AI tools show how many tokens a reviewer used. Then the workflow passes it on with
`findings merge ... --tokens <number>`, and after three such reviews the estimate comes from your own project.

Flags: `--deep`, `--fast`, `--no-earlier`, `--min-severity <level>`, `--deterministic-only` (skip AI, for CI), `--fail-on <severity>`
(CLI exit code 3 when an introduced finding is at or above it), `--no-baseline` (also list the
known issues in `.seneed/review-baseline.json`), `--rules saved|none|<file>` (the team's own rules; without it Seneed asks,
and where nobody can answer it uses the saved rules of the base branch), `--save-rules` (save that file as
`.seneed/context/review-rules.md`), `--replace` or `--new-version` (when the same thing was already reviewed
today; without them Seneed asks, and in CI or with `--fail-on` it makes a new version). An unknown severity is an error, so a typo cannot
disable a CI gate.

`seneed report [id|folder|latest] --format sarif --output review.sarif` exports a review as SARIF 2.1.0;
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

The output folder is `output.docs`, or the [location in the request](#save-locations). Sections that need prose are listed in a plan
(`.seneed/cache/docs/<id>/plan.json`) that the agent works through and applies with `docs-apply`.
`feature <name>` with an unknown name fails and lists the known features.

## /seneed:api

Explained with examples in [api-guide.md](api-guide.md).

| Operation | Arguments | Writes |
|---|---|---|
| `scan` | | `.seneed/index/api.json`, `.seneed/api/snapshots/<commit>-<hash>.json` |
| `openapi` | | `<output.api>/openapi.json` |
| `swagger` | | `<output.api>/`: `openapi.json`, `index.html`, `assets/`, `environments.json`, `README.md` |
| `postman` | | `<output.api>/postman_collection.json`, `postman_environment.json` |
| `import` | `<file> --as baseline\|new_version\|proposed\|reference [--name <n>] [--force]` | `.seneed/api/contracts/<name>.json`, `registry.json`, `.seneed/api/imports/<time>-<file>` |
| `diff`, `breaking`, `impact` | `[from] [to]` | `.seneed/reports/api/<from>-to-<to>/API-*-<date>-report.md` (for people), `.md` and `.json` |
| `changelog` | `[from] [to]` | `<output.api>/changelog/<from>-to-<to>/API-CHANGES-<date>.md` and `.json` |
| `backend` | `[folder]` | `.seneed/reports/api/backend-<name>/API-BACKEND-<date>-report.md`, `.md` and `.json` |
| `graphql` | | `.seneed/index/graphql.json` |
| `validate` | `[file]` | nothing (exit code 2 when a file is invalid) |

Sources for `from` / `to`: `source`, `backend`, `baseline`, `latest`, an imported contract name, a file
path, `rev:<git-ref>`, `snapshot:<name>`. Defaults: baseline vs latest import, else baseline vs
source, else last snapshot vs source. `import` without `--as` is refused; replacing the baseline
needs `--force` and archives the previous one.

## /seneed:ui

Reads the UI from source code. It does not run the app. The full result is in `.seneed/index/ui.json`.

| Operation | Arguments | Result |
|---|---|---|
| `scan` | | Named colors and values written directly, fonts, text styles, spacing, radius, themes, icons, images, problems |
| `screens` | | Every screen: feature, file, routes, screens it opens or contains |
| `screen` | `<name>` | One screen, with its components and what they use. `order list` finds `OrderListPage` |
| `compare` | `<file>` | Values of a design against the code: `different`, `missing`, `other_name`, `only_in_code`. Reads design tokens, a Figma variables export, or a JSON object of names and values |
| `report` | | `<output.ui>/`: `design-guide.md`, `screens.md`, `design-tokens.json` ([Design Tokens format](https://www.designtokens.org/)), `index.html` |

- **What counts as a screen:** a name ending in `Screen` or `Page`, an activity, fragment or view controller, the target of a route or of a push, and the first screen of the app. A widget that only builds a `Scaffold`, or a view that only has a navigation title, is listed with `confidence: medium`.
- **Problems:** colors written directly although a named color exists, colors that are almost the same, named colors that are never used, text styles written directly, image files that do not exist.
- **Unresolved:** routes and destinations chosen at run time are listed, never guessed. Android and iOS are partial, see [engineering-packs.md](engineering-packs.md).

## /seneed:plan

Prepares a feature with the developer. Your AI agent holds the discussion; Seneed enforces the order and the rules.

| Operation | Arguments | Behaviour |
|---|---|---|
| `new` | `<feature> [--file <path>]... [--describe "<text>"]` | Creates the plan. Returns the open points and an overview of the whole project, with the parts Seneed cannot analyse in `read_yourself` |
| `resume` | `<name>` | State, details, open points and next step |
| `update` | `<name> --input <details.json> [--file <path>]...` | Records answers. New information after a review or approval makes a new draft version |
| `review` | `<name>` | Writes `details.md`. Refused while the project summary is missing, a point is open, an assumption is not confirmed, or a requested change was not applied |
| `changes` | `<name> <text>` | Records a change request and returns to draft |
| `approve` | `<name> [--by "<name>"]` | Accepts exactly the reviewed text. Refused when the file was edited since |
| `finalize` | `<name> --input <tasks.json>` | Writes `plan.md`. Refused before approval, when a path does not match the project, or when a business rule or acceptance criterion has no task |
| `list` | | Every plan and its state |

The first open point is always the project itself: the agent must read it and record a summary, with
findings that name existing files.

Every detail records where it comes from: the developer, an attached file, existing code, or an
unconfirmed assumption. The state is in `.seneed/plans/<name>/plan.json` (commit it). The documents are
in `<output.plans>/<name>/`. Input formats are in `modules/planning/workflows/plan-feature.md`.

## /seneed:test `[scan | changes [<target>] | feature <name> | report]`

Classes with logic, screens and documented rules (`- **ORD-001**: ...` in `.seneed/context/`, and the rules of approved
plans) that no test file names. `report` writes
`<output.tests>/whole-project/TEST-<date>-report.md`. `changes` lists only the changed files of a pull request or branch and writes
its report in a folder for it. The target has the same words as `/seneed:review` (`pr 42`, `branch a against b`, `local`); without
one it is found. A branch that is not checked out is read from a temporary copy. A name in a comment does not count.

## /seneed:upgrade `[check | plan <target> [version]]`

Targets: `target-sdk`, `agp`, `kotlin`, `ios-sdk`, `swift`, `flutter`. `plan` writes
`<output.plans>/upgrade-<target>-<version>/plan.md` and changes nothing else. `--input <tasks.json>` adds tasks found in official
notes: each needs a link in its description, and files that exist. Writing the plan again keeps the ticks of points that did not
change; other edits are never replaced without `--overwrite`. The notes are in `packs/mobile/<technology>/upgrades.yaml`.

## /seneed:release `[check | report]`

Each check is a `problem`, a `warning`, `manual` (only a person can confirm) or `ok`. `report` writes
`<output.release>/<version>/REL-<date>-report.md`, with the ticks of the report before it for the same version. Values of secrets are never shown.

## Reports by day

`review`, `test`, `release` and the comparisons of `api` name their reports by day. When a report of the same thing from today
exists, the result is `choice_needed`: run it again with `--replace` or `--new-version`. In CI a new version is made.

## Save locations

`docs`, `api openapi|swagger|postman|changelog`, `ui report`, `plan new`, `test report|changes`, `upgrade plan` and `release report` accept:

| Option | Meaning |
|---|---|
| `--output <folder>` | Save there this time. `docs feature` and `plan new` also accept a file name ending in `.md` |
| `--save-default` | With `--output`: also make it the default in `config.yaml` |
| `--allow-outside` | Allow a folder outside the project |
| `--overwrite` | Replace files that Seneed did not write, or that were edited since. In `docs`, files without Seneed markers are always skipped |

In an AI agent, name the place in your own words instead. The order is: the request, then `output.*` in
`config.yaml`, then the built-in default. `docs update` follows each document to the place it was saved in.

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

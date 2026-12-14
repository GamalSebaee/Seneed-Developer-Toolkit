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

## /seneed:config `[show | validate | approve | get <key> | set <key> <value>]`

| Operation | Behaviour |
|---|---|
| `show` (default) | Effective config, standards status, registered packs |
| `validate` | Schema validation of config, standards and packs, with locations |
| `approve [--by "<name>"]` | Marks standards approved with name (default: `git config user.name`) and time |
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
(CLI exit code 3 when an introduced finding is at or above it).

Without a baseline (feature/file/dir/all), findings have `introduced_by_change: null`.

## /seneed:docs, /seneed:api

Recognised, listed with their operations, and answered with "not implemented in this release
(phase 3 / phase 4)". They never fall back to other behaviour.

## CLI-only commands

`seneed.mjs doctor`, `selftest`, `version`, `report [id|latest]`,
`findings merge --report <id> --input <file>...` (used by the review skill).

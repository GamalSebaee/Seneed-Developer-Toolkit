# GitHub integration

## Local PR review

`/seneed:review pr 125` uses `gh pr view` for metadata (base/head SHAs, changed files, fork
status), fetches missing commits into `FETCH_HEAD` only, and reads both revisions with
`git show`. Nothing is checked out, and nothing is posted to GitHub. If `gh` is missing, the
command says so; `/seneed:review branch <base>` works without it.

## Pre-commit hook

`seneed setup hooks [--fail-on <severity>]` checks staged files on every commit and blocks new
findings at or above the severity (default `high`). It runs no AI and no project code. If Seneed is
missing or fails, the commit goes through with a message: CI stays the gate. With an
existing hook (unless you pass `--force`) or hooks managed with `core.hooksPath` (Husky), nothing is
written: the line to add is printed instead.

## GitHub Actions

Templates live in [integrations/github-actions](../integrations/github-actions).

### Deterministic gate: `seneed-deterministic.yml`

- Trigger: `pull_request`. Permissions: `contents: read`. No secrets.
- Uses the reusable action below to run `review branch <base> --deterministic-only --fail-on high`.
  Standards and the [review baseline](configuration.md#review-baseline) come from the base revision.
- Safe for fork PRs: no project code runs (no builds, no tests).
- After team approval, make it a required status check. Upload the report artifact for details.

### Reusable action

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: GamalSebaee/Seneed-Developer-Toolkit@main   # pin a release tag or commit
  with:
    fail-on: high
```

It shows findings on the changed lines and puts the report in the job summary. It needs Node.js
18.17+ (present on GitHub-hosted runners), git, and the full history (`fetch-depth: 0`).

| Input | Default | |
|---|---|---|
| `base` | the PR's base branch | Branch to compare with |
| `fail-on` | `high` | Severity that fails the job, or `none` |
| `filters` | | For example `style security` |
| `min-severity` | from `config.yaml` | Leave out findings below it |
| `annotations` | `true` | Findings on the changed lines. GitHub shows at most 10 errors, 10 warnings and 10 notices per step; the report has all of them |
| `sarif-file` | | Also write SARIF, for `github/codeql-action/upload-sarif` |
| `working-directory` | `.` | Project folder in a monorepo |

Outputs: `recommendation`, `introduced`, `report`. Uploading SARIF needs
`security-events: write`, and GitHub Code Security on private repositories; annotations need
neither.

### AI advisory review: `seneed-ai-review.yml`

- Uses `anthropics/claude-code-action@v1` with `plugin_marketplaces` and `plugins:
  seneed@seneed-devkit`. It runs `/seneed:review pr <n>` and posts **one** summary comment.
- Permissions: `contents: read`, `pull-requests: write`. Secret: `ANTHROPIC_API_KEY`.
- The action skips fork PRs by default (`allow_fork_prs: false`), so secrets are not exposed to
  untrusted code. Do not use `pull_request_target` with a checkout of the PR head.
- Advisory: never a required check, never approves or requests changes. Unverified AI findings
  must not block merges.
- **Cost:** every run uses Anthropic API tokens, roughly proportional to the changed code and the
  number of agents selected. Use `concurrency` (included) and draft-PR skipping to limit runs.

Both templates fetch the toolkit from `GamalSebaee/Seneed-Developer-Toolkit`; pin a release tag or commit instead of the default branch for reproducible runs.

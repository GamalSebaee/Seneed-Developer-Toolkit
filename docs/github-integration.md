# GitHub integration

## Local PR review

`/seneed:review pr 125` uses `gh pr view` for metadata (base/head SHAs, changed files, fork
status), fetches missing commits into `FETCH_HEAD` only, and reads both revisions with
`git show`. Nothing is checked out, and nothing is posted to GitHub. If `gh` is missing, the
command says so; `/seneed:review branch <base>` works without it.

## GitHub Actions

Templates live in [integrations/github-actions](../integrations/github-actions).

### Deterministic gate: `seneed-deterministic.yml`

- Trigger: `pull_request`, `workflow_dispatch`. Permissions: `contents: read`. No secrets.
- Runs `seneed.mjs review branch <base> --deterministic-only --fail-on high`. Standards come
  from the base revision.
- Safe for fork PRs: no project code runs (no builds, no tests).
- After team approval, make it a required status check. Upload the report artifact for details.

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

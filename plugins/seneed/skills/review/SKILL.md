---
name: review
description: Review code with Seneed DevKit against the project's approved standards (read-only). Local changes by default; also pull requests (pr 125), branches (branch develop), features, files, directories or the whole project, with optional filters style, architecture, business, security, performance, api, tests. Use when the user asks to review changes, a PR or a branch with Seneed.
argument-hint: "[pr <n> | branch <base> | staged | feature <name> | file <path> | dir <path> | all] [style|architecture|business|security|performance|api|tests]"
allowed-tools: Read, Grep, Glob, Bash(node:*), Bash(git diff:*), Bash(git show:*), Bash(git log:*), Bash(git status:*), Bash(git merge-base:*)
---

# /seneed:review

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

You orchestrate a read-only code review. Never modify source files, stage, commit, push, switch
branches, or post anything to GitHub.

1. **Route the arguments** (deterministic; do not interpret them yourself):

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route review $ARGUMENTS
   ```

   - `status: "error"`: show the `message` and the `suggestion` (if any) and stop. Do not run a
     different review than the one asked for.

2. **Run the deterministic phase** from the project root:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" review $ARGUMENTS --json
   ```

   - If it fails, report the `failed_step` and `message` (for example: gh missing for PR reviews,
     unknown base branch) and stop.
   - If `.seneed/config.yaml` is missing (see `limitations`), say that defaults were used and
     suggest `/seneed:init` once, at the end.

3. **AI phase**: if `ai_review.status` is `pending`, Read
   `${CLAUDE_PLUGIN_ROOT}/modules/review/workflows/ai-review.md` and follow it exactly.
   If it is `skipped` or `not_requested`, go to step 4.

4. **Report concisely**: recommendation and status; introduced defects first
   (`FIND-id`, severity, `file:line`, title, fix); counts of risks, clarifications and
   pre-existing issues; skipped checks and limitations; the Markdown report path
   (`reports.markdown`). If `standards_changes` is non-empty, say the change edits approved
   standards and that those edits were not applied to this review.

If the user asks to fix findings afterwards, treat that as a new request: Seneed reviews never fix
code automatically.

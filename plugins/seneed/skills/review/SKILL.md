---
name: review
description: Review code with Seneed DevKit against the project's approved standards (read-only). Finds the open pull request or branch and its target by itself; also uncommitted changes (local), any branch (branch feature/login against develop), two branches, tags or commits (compare v1.0 v1.1), pull and merge requests by number or link, one commit, the last commits, features, files, folders or the whole project, with optional filters style, architecture, business, security, performance, api, tests, accessibility, translations. Use when the user asks to review changes, a PR or a branch with Seneed.
argument-hint: "[auto | local | branch <name> [against <base>] | compare <a> <b> | pr <n or link> | commit <id> | last <n> | since <tag> | staged | feature <name> | file <path> | dir <path> | all] [filters] [--deep | --fast]"
allowed-tools: Read, Write, Grep, Glob, Bash(node:*), Bash(git diff:*), Bash(git show:*), Bash(git log:*), Bash(git status:*), Bash(git merge-base:*)
---

# /seneed:review

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

You orchestrate a read-only code review. Never modify source files, stage, commit, push, switch
branches, or post anything to GitHub.

1. **Turn the request into arguments.** The developer may use their own words:

   | They say | Arguments |
   |---|---|
   | nothing, or "review the code" | none |
   | "review my work", "my branch", "my pull request" | `auto` |
   | "review my changes", "what I have not committed" | `local` |
   | "compare my branch with develop" | `branch develop` |
   | "review the branch feature/login" | `branch feature/login` (Seneed finds its base) |
   | "review feature/login before it goes into dev" | `branch feature/login against dev` |
   | "what changed between 1.4 and 1.5" | `compare v1.4 v1.5` |
   | "review this PR" with a number or link | `pr <number or link>` |
   | "review the last commit", "commit a1b2c3" | `last 1`, `commit a1b2c3` |
   | "everything since the last release" | `since <tag>` (find it with `git log --tags`) |
   | "deep review", "use the full team" | add `--deep`. It uses several times more tokens: never add it yourself |
   | "a fast review", "use fewer tokens" | add `--fast`: no extra reviewer for risky concurrency or security code. Never add it yourself |
   | "compare this with the earlier review" of the same change | add `--no-earlier`: findings of the branches below are not carried over |

   Never ask for branch names, and never take the branch that is checked out as the target: a developer on
   `main` can want the pull request from `feature/login` into `dev`. Seneed finds the branches without
   switching or merging. Ask only when two meanings would review different code. Then check the arguments:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route review $ARGUMENTS
   ```

   - `status: "error"`: show the `message` and the `suggestion` (if any) and stop. Do not run a
     different review than the one asked for.

2. **Run the deterministic phase** from the project root:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" review $ARGUMENTS --json
   ```

   - `status: "choice_needed"`: several changes are possible. Show `message` and the `options` (label and
     detail) as a short numbered list, or with your question tool, and let the developer pick. Then run this step
     again with the `arguments` of that option. Never pick for them.
     With `kind: "existing_report"`, the same pull request or branch was already reviewed today: ask whether to replace
     that report or make a new version. Add `--replace` or `--new-version` yourself only when the developer already said so.
     With `kind: "team_rules"`, Seneed asks if this project has its own review rules: Read
     `${CLAUDE_PLUGIN_ROOT}/modules/review/workflows/team-rules.md` and follow it.
   - `scope_details.detected` says which branches were chosen and why. Tell the developer in one line, before
     the findings. When `confirmed` is false the target is a guess: say so, and that they can name another one with
     `branch <name> against <target>`.
   - If a limitation says that pull requests could not be read, and you have another tool that can read them (such
     as a GitHub, GitLab or Azure DevOps connector), look up the target there and run `branch <head> against <target>`.
   - If it fails, report the `failed_step` and `message` (for example: gh missing for PR reviews,
     unknown base branch) and stop.
   - If `setup.status` is not `approved`, say once, at the end, which checks could not run (`setup.not_checked`) and what to do:
     the last entry about it in `limitations` has both. Never call such a review complete.

3. **AI phase**: if `ai_review.status` is `pending`, Read
   `${CLAUDE_PLUGIN_ROOT}/modules/review/workflows/ai-review.md` and follow it exactly.
   If it is `skipped` or `not_requested`, go to step 4.

4. **Report concisely**: recommendation and status; introduced defects first
   (`FIND-id`, severity, `file:line`, title, fix); counts of risks, clarifications and
   pre-existing issues; every rule in `team_rules` with its result; skipped checks and limitations; then the report made for the human reviewer
   (`reports.human`), as a link: each pull request or branch has its own folder. Mention `reports.markdown` only for the technical details. If `standards_changes` is non-empty, say the change edits approved
   standards and that those edits were not applied to this review.

If the user asks to fix findings afterwards, treat that as a new request: Seneed reviews never fix
code automatically.

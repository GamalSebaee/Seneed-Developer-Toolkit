---
name: release
description: Check an app before it is published with Seneed DevKit, including store requirements, permissions, privacy manifest, signing, leftover debug settings, secrets and missing translations. Read-only. Use when the user runs /seneed:release or asks Seneed whether an app is ready to publish.
argument-hint: "[check | report] [save it in <folder>]"
allowed-tools: Read, Grep, Glob, Bash(node:*)
---

# /seneed:release

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

1. Run from the project root (no arguments means `check`):

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" release <check | report> --json
   ```

   On `status: "choice_needed"`, show `message` and the `options` as a short numbered list, let the developer pick, and run
   the command again with the `arguments` of that option. Never pick for them. Add `--replace` or `--new-version` yourself
   only when the developer already said what to do with the report of today.

   If the developer names a place to save the file, add `--output "<folder>"`, and `--save-default` when they say always.
Otherwise do not ask. If the command stops because the place is outside the project or a file already exists, ask, and
only after a clear yes run it again with `--allow-outside` or `--overwrite`.
2. Open the places behind each `problem`, and say when one is not real, for example a test address that only the debug
   build uses. Do not hide it: explain it.
3. Report in this order: problems to fix, warnings, then what only the developer can confirm. Give place and fix. `ready: true`
   means that no blocking problem was found in the code. Never say that the store will accept the app.
4. After `report`, link the `file` and say what changed `since` the last check. Ticks are kept for the same app version. A
   problem in `found_again` was ticked but is still in the code: say so. Never tick a box for the developer.

## Rules

- Read-only. Never build, sign, upload or publish, and never open a store account.
- Never print a secret: name the file and line only.
- Offer to fix problems only as a new request.

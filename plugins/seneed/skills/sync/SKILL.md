---
name: sync
description: Incrementally update Seneed DevKit project knowledge since the last analysis, falling back to a full scan when versions, configuration or too many files changed. Use when the user runs /seneed:sync or a review reports a stale index.
allowed-tools: Read, Bash(node:*)
---

# /seneed:sync

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

1. Validate: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route sync $ARGUMENTS`. On error, show
   the message and stop.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" sync --json`.
3. Report the mode (`none`, `incremental` or `full` with its reason), changed and removed files,
   affected features and warnings.

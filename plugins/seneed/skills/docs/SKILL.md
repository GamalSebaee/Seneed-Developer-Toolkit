---
name: docs
description: Generate project documentation with Seneed DevKit (developer, business, technical, onboarding, feature, all) or update previously generated documentation while preserving manual edits. Use when the user runs /seneed:docs or asks Seneed to document the project or a feature.
argument-hint: "[dev | business | tech | onboarding | feature <name> | all | update] [--force]"
allowed-tools: Read, Grep, Glob, Write, Bash(node:*)
---

# /seneed:docs

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

1. Route: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route docs $ARGUMENTS`.
   - `status: "menu"` (no arguments): show the operations and examples, ask which one to run, stop.
   - `status: "error"`: show `message` and `suggestion`, stop.
2. Generate the deterministic parts:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" docs $ARGUMENTS --json
   ```

   Never add `--force` yourself: it overwrites sections a developer edited by hand.
3. If `pending_ai` > 0 and `plan` is set, Read
   `${CLAUDE_PLUGIN_ROOT}/modules/documentation/workflows/ai-docs.md` and follow it.
4. Report briefly: the output folder, files written or unchanged, documents skipped because they
   are manually maintained, hand-edited sections that were kept, warnings, and for `update`
   features that have no documentation yet. Do not paste document contents.

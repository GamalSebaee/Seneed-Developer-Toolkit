---
name: docs
description: Generate project documentation with Seneed DevKit (developer, business, technical, onboarding, feature, all) or update previously generated documentation while preserving manual edits. Use when the user runs /seneed:docs or asks Seneed to document the project or a feature.
argument-hint: "[dev | business | tech | onboarding | feature <name> | all | update] [save it in <folder>] [--force]"
allowed-tools: Read, Grep, Glob, Write, Bash(node:*)
---

# /seneed:docs

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

## Where files are saved

The developer may name a place in their own words, in any language: "save it in design/mobile", "put
it in plans/sprint-5". Before you run the commands below, take those words out of the arguments and add:

- `--output "<folder>"` for this time only.
- `--output "<folder>" --save-default` when they say always, from now on, or by default.

No place named: add nothing and do not ask. The folder from `.seneed/config.yaml` is used. Always say
where the files were saved. If the command stops because the place is **outside the project** or a
**file already exists**, show the message and ask. Only after a clear yes, run it again with
`--allow-outside` or `--overwrite`.

`docs update` follows a document to the place it was saved in.

## Steps

1. Route: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route docs <arguments>`.
   - `status: "menu"` (no arguments): show the operations and examples, ask which one to run, stop.
   - `status: "error"`: show `message` and `suggestion`, stop.
2. Generate the deterministic parts:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" docs <arguments> --json
   ```

   Never add `--force` yourself: it overwrites sections a developer edited by hand.
3. If `pending_ai` > 0 and `plan` is set, Read
   `${CLAUDE_PLUGIN_ROOT}/modules/documentation/workflows/ai-docs.md` and follow it.
4. Report briefly: the output folder, files written or unchanged, documents skipped because they
   are manually maintained, hand-edited sections that were kept, warnings, and for `update`
   features that have no documentation yet. Do not paste document contents.

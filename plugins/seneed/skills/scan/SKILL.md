---
name: scan
description: Analyze the current project with Seneed DevKit and refresh the generated indexes (.seneed/index: project, features, components, dependencies). Use when the user runs /seneed:scan or asks Seneed to re-analyze the project structure.
allowed-tools: Read, Bash(node:*)
---

# /seneed:scan

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

1. Validate the arguments: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route scan $ARGUMENTS`.
   On `status: "error"`, show the message and suggestion and stop.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" scan --json` from the project root.
3. Summarize: technologies and components, features with file counts, number of indexed files,
   source commit, warnings and limitations. If the project is not initialized, suggest
   `/seneed:init`.

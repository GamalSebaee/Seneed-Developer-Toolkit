---
name: docs
description: Seneed DevKit documentation generator (developer, business, technical, onboarding, feature, all, update). Use when the user runs /seneed:docs.
argument-hint: "[dev | business | tech | onboarding | feature <name> | all | update]"
allowed-tools: Bash(node:*)
---

# /seneed:docs

Arguments: `$ARGUMENTS`

1. Route: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" docs $ARGUMENTS`.
2. Show the output:
   - With no arguments it lists the operations and examples.
   - Unsupported arguments return an error with the closest supported operation.
   - Operations marked planned are recognised but **not implemented in this release** (roadmap
     phase 3). Say so plainly. Do not generate documentation by other means under this command,
     and do not present anything as Seneed-generated documentation.

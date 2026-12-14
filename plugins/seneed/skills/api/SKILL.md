---
name: api
description: Seneed DevKit API intelligence (scan, openapi, swagger, postman, import, diff, breaking, impact, changelog, validate). Use when the user runs /seneed:api.
argument-hint: "[scan | openapi | swagger | postman | import <file> | diff | breaking | impact | changelog | validate]"
allowed-tools: Bash(node:*)
---

# /seneed:api

Arguments: `$ARGUMENTS`

1. Route: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" api $ARGUMENTS`.
2. Show the output:
   - With no arguments it lists the operations and examples.
   - Unsupported arguments return an error with the closest supported operation.
   - Operations marked planned are recognised but **not implemented in this release** (roadmap
     phase 4). Say so plainly. Do not extract APIs, generate OpenAPI/Postman files or execute API
     requests by other means under this command.

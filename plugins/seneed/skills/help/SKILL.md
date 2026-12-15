---
name: help
description: Show Seneed DevKit commands, usage examples and the registered engineering packs and their capabilities. Use when the user runs /seneed:help or asks what Seneed DevKit can do.
argument-hint: "[command]"
allowed-tools: Bash(node:*)
---

# /seneed:help

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

Run and show the output as-is (it reflects the packs and capabilities registered right now):

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" help $ARGUMENTS
```

Commands marked `[planned]` are recognised but not implemented in this release; say so if the
user asks about them.

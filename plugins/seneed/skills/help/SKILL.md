---
name: help
description: Show Seneed DevKit commands, usage examples and the registered engineering packs and their capabilities. Use when the user runs /seneed:help or asks what Seneed DevKit can do.
argument-hint: "[command]"
allowed-tools: Bash(node:*)
---

# /seneed:help

Run and show the output as-is (it reflects the packs and capabilities registered right now):

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" help $ARGUMENTS
```

Commands marked `[planned]` are recognised but not implemented in this release; say so if the
user asks about them.

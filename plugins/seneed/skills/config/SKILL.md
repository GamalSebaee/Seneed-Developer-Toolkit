---
name: config
description: View, validate and manage Seneed DevKit configuration and standards: show, validate, get <key>, set <key> <value>, approve. Use when the user runs /seneed:config.
argument-hint: "[show | validate | approve | get <key> | set <key> <value>]"
disable-model-invocation: true
allowed-tools: Read, Bash(node:*)
---

# /seneed:config

Arguments: `$ARGUMENTS`

1. Route: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route config $ARGUMENTS`.
   On `status: "error"`, show `message` and `suggestion` and stop.
2. Run the operation:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" config $ARGUMENTS
   ```

   (no arguments means `show`).
3. Operation notes:
   - `approve` marks `.seneed/standards.yaml` approved with the developer's git user name and a
     timestamp. Run it only because the developer typed `/seneed:config approve` in this
     invocation. Before running it, show a short summary of the standards being approved
     (naming, suffixes, forbidden suffixes, placement, layer rules) so the developer sees what
     they approve. If git has no user name, ask for the name and pass `--by "<name>"`.
   - `set` validates the result against the schema and refuses invalid values: relay the error.
   - `validate` lists every schema problem with its location.
4. Keep the output short. For `show`, include standards status (proposed or approved, by whom).

---
name: config
description: View, validate and manage Seneed DevKit configuration and standards: show, validate, get <key>, set <key> <value>, approve, baseline. Use when the user runs /seneed:config.
argument-hint: "[show | validate | approve | baseline [--force] | get <key> | set <key> <value>]"
disable-model-invocation: true
allowed-tools: Read, Bash(node:*)
---

# /seneed:config

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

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
   - `baseline` records every current deterministic finding in `.seneed/review-baseline.json`, so
     later reviews show only new ones. Run it only because the developer typed it, and never add
     `--force` yourself: it also accepts every issue added since the last baseline. Report how many
     findings were recorded, which were not (security and mandatory rules always stay visible) and
     which checks did not run.
   - `set` validates the result against the schema and refuses invalid values: relay the error.
   - `validate` lists every schema problem with its location.
4. Keep the output short. For `show`, include standards status (proposed or approved, by whom).

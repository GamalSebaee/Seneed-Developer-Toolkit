---
name: config
description: View, validate and manage Seneed DevKit configuration and standards. List every setting, change one in plain words or with set <key> <value>, reset, get, show, validate, approve, baseline. Use when the user runs /seneed:config.
argument-hint: "[list | set <key> <value> | reset <key> | get <key> | show | validate | approve | baseline [--force] | or say what to change]"
disable-model-invocation: true
allowed-tools: Read, Bash(node:*)
---

# /seneed:config

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

1. **Plain words.** If the arguments do not start with an operation (`list`, `set`, `reset`, `get`,
   `show`, `validate`, `approve`, `baseline`), the developer describes a change, in any language: "save
   plans in planning/features", "compare with develop", "stop checking tests".
   - Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" config list --json` and find the setting by its
     `key`, `description` and `allowed` values.
   - Exactly one fits: continue with `set <key> "<value>"` or `reset <key>`. Several fit, or none: show
     the closest ones and ask. Never change a setting that was not asked for.
   - Never reach `approve` or `baseline` this way: ask the developer to type the exact command. For
     `packs.external`, first say that pack code runs on their computer, and ask.
2. Route: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" route config $ARGUMENTS`.
   On `status: "error"`, show `message` and `suggestion` and stop.
3. Run the operation:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" config $ARGUMENTS
   ```

   (no arguments means `show`).
4. Operation notes:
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
   - `set` and `reset` keep the comments in the file and refuse invalid values: relay the error. Confirm
     with the setting, its old value and its new value.
   - `list` is long: show the group the developer asked about, or the output folders and the settings
     that differ from their default, and offer the rest.
   - `validate` lists every schema problem with its location.
5. Keep the output short. For `show`, include standards status (proposed or approved, by whom).

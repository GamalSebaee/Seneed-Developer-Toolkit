---
name: init
description: Initialize Seneed DevKit in the current project. Detects technologies, architecture, libraries, features and naming conventions, then proposes .seneed/config.yaml and .seneed/standards.yaml for the developer to confirm. Use when the user runs /seneed:init or asks to set up Seneed DevKit in a project.
argument-hint: "[--dry-run] [--force]"
disable-model-invocation: true
allowed-tools: Read, Glob, Bash(node:*)
---

# /seneed:init

Arguments: `$ARGUMENTS`

**Node.js:** if `node` is not found, or is older than 18.17, Read
`${CLAUDE_PLUGIN_ROOT}/modules/basic/mode.md` and follow it instead of the steps below. Any other failure
is not a reason to use basic mode.

1. Check prerequisites once: `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" doctor`. If a
   required prerequisite other than Node.js is missing, show it and stop.
2. Run from the project root:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" init $ARGUMENTS --json
   ```

   - `status: "skipped"`: no supported technology was found; show the message.
   - `--force` overwrites existing config/standards only after backing them up; never add it yourself.
3. Present the result to the developer in this order, keeping each section short:
   - **Detected** (`facts.detected`): technologies and components (embedded native hosts are not
     separate apps), architecture, libraries, features, git branches.
   - **Inferred, needs confirmation** (`facts.inferred` and the proposed standards): naming
     suffixes, forbidden suffixes, placement and layer rules. For each, quote the evidence
     (`evidence`).
   - **Unknown** (`facts.unknown`).
   - Files written, files kept, and proposals saved next to existing files (`proposed_files`).
4. Ask the developer to review `.seneed/standards.yaml` and to correct anything that is wrong.
   Offer to apply corrections they describe (edit only `.seneed/standards.yaml` or
   `.seneed/config.yaml`, then run `seneed.mjs config validate`).
5. Do **not** approve the standards yourself. Tell the developer to run `/seneed:config approve`
   when they agree with them. Inferred rules never become approved automatically.
6. Mention the `.gitignore` advice from `gitignore_advice`.

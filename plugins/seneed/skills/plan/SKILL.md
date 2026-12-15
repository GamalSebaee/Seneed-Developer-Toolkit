---
name: plan
description: Prepare and plan a new feature with Seneed DevKit before coding. Collects the details from the user and their files, asks about everything missing, shows the full details for approval or changes, then writes a final plan that is ready to execute. Use when the user runs /seneed:plan or asks Seneed to prepare, specify or plan a feature.
argument-hint: "[new <feature> | resume <name> | list | changes <name> <text> | approve <name>] [save it in <folder>]"
allowed-tools: Read, Grep, Glob, Write, AskUserQuestion, Bash(node:*)
---

# /seneed:plan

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

Both documents of a plan stay in the place chosen when it was started.

## Steps

`$SENEED` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs"`. Run it from the project root.

1. Understand the request:
   - A feature described in plain words, without an operation, means `new`. Choose a short name for it
     and keep the full description for the details.
   - Files the developer names, such as requirements, a design or an API document, become
     `--file "<path>"`, one for each.
   - No arguments: run `$SENEED plan list`, show it, and ask which plan to continue or what to start.
2. Run `$SENEED plan <operation> ... --json`. On `status: "refused"` or `"error"`, show the message. Do
   not work around it.
3. Read `${CLAUDE_PLUGIN_ROOT}/modules/planning/workflows/plan-feature.md` and follow it from the step
   that matches the plan's `state` (`draft`: 1 and 2, `in_review`: 3, `approved`: 4, `ready`: done).

## Rules

- **Understand the whole project before you ask the first question**, including the parts Seneed cannot
  analyse (`context.read_yourself`). The workflow says how.
- **Only the developer approves.** Run `plan approve` only after they clearly say so, in this
  conversation, about the version you showed them.
- Never write under `.seneed/plans/` yourself, and never edit the generated documents.

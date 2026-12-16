# Create a skill

There are thirteen public commands (`init scan sync config help review docs api ui plan test upgrade release`). Most new
capabilities are **operations** of an existing command or **internal workflows**, not new
top-level commands.

## Adding an operation to a command

1. Declare it in `core/registry/commands.mjs` (`operations` or review `scopes`/`filters`) with
   a summary, `status: available` and its arguments. Routing, help, menus and "did you mean"
   suggestions update automatically.
2. Implement it in a module (`modules/<area>/`) and call it from `scripts/seneed.mjs`.
3. Update the command's `skills/<command>/SKILL.md` only if the orchestration changes.
4. Add routing tests (`tests/unit/commands.test.mjs`) and behaviour tests.

## Skill file conventions (Claude Code)

`skills/<name>/SKILL.md` with frontmatter:

```yaml
---
name: review
description: When Claude should use it (also shown in /help)
argument-hint: "[pr <n> | branch <base>] [filters]"
allowed-tools: Read, Grep, Glob, Bash(node:*)
disable-model-invocation: true   # for commands that must only run when the user types them
---
```

The body is instructions for Claude. `$ARGUMENTS` is replaced with the user's arguments,
`${CLAUDE_PLUGIN_ROOT}` with the installed plugin path and `${CLAUDE_SKILL_DIR}` with the skill's
folder. Keep skills thin: route with `seneed.mjs route`, run deterministic work in the CLI, and
put long procedures in `modules/<area>/workflows/*.md` that the skill reads.

## Internal capability metadata

Seneed's own description of a capability, separate from the SKILL.md frontmatter:

```yaml
id: documentation.feature
name: Feature Documentation
domain: common
requires: [project_index, feature_detection]
outputs: [markdown]
```

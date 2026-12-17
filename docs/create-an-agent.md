# Create an agent

Agents do reasoning-based review. Each has one responsibility; selection is deterministic
(`modules/review/agents.mjs`), so an agent runs only when the scope, technologies, filters and
changed files call for it.

## Shared agents

`plugins/seneed/agents/<name>.md`:

```markdown
---
name: payments-reviewer
description: When to use it and what it checks (one paragraph).
tools: Read, Grep, Glob, Bash
model: inherit
---

Responsibility, supported domains and technologies, inputs, process, limitations...
```

Reviewer agents must end with the shared output contract
(`modules/review/workflows/agent-contract.md`): one JSON object matching
`schemas/ai-findings.schema.json`, verbatim evidence, read-only tools, untrusted-content rules.
Add selection logic in `selectAgents()` and a test asserting when the agent is (not) planned. Specialists run with `--deep`
or when a filter leaves only one of them. Otherwise `code-reviewer` covers their subjects, so add the most important checks
to its file too.

## Technology agents (in a pack)

1. Write `packs/<pack>/<tech>/agents/<tech>-reviewer.md` and end it with the line
   `{{SENEED_REVIEW_CONTRACT}}`.
2. List it in `technology.yaml` → `agents`.
   `code-reviewer` gets the text before that line as its checklist for the technology.
3. For code that needs a closer look, add another agent to `agents` and describe it in `review_specialists`: its `focus`, and
   `changed_code` with regular expressions. It joins `code-reviewer` only when a changed line of app code matches, and reads
   only those files and their changed tests. With `filter: performance` it also joins a review of only that subject. `agent` can
   also be a shared one, such as `seneed:security-reviewer`. Choose rare signs: each start costs tokens. Measure them on real code first.
4. Run `node plugins/seneed/scripts/sync-pack-agents.mjs`. This writes the packaged copy to
   `plugins/seneed/agents/`, because Claude Code discovers plugin agents only there. CI runs
   `--check`.

Agents of external packs (outside the plugin) cannot be registered with Claude Code. The review
skill runs them as general-purpose agents with the pack's prompt file.

## Rules for every agent

- Read-only tools only; never build, test, install or use the network.
- Findings quote real code. The findings validator and `findings merge` reject fabricated
  evidence, downgrade unverifiable claims to risks, and turn unsupported business defects into
  clarification requests.
- Avoid overlap: style and naming are deterministic; do not duplicate deterministic findings.

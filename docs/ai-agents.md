# Using Seneed with any AI coding agent

Seneed works with any AI coding agent that supports the
[Model Context Protocol](https://modelcontextprotocol.io) (MCP): Cursor, GitHub Copilot in
VS Code, Windsurf, OpenAI Codex, Gemini CLI, Cline, Claude Code and others. The Claude Code
plugin is one integration among several; the engine, rules and validation are the same for all.

| Layer | What it is | Agent-specific? |
|---|---|---|
| Engine | `seneed` CLI: detection, deterministic review, docs facts, API extraction and comparison | No |
| MCP server | `seneed-mcp`: every operation as an MCP tool, plus prompts and AI instructions | No (any MCP client) |
| `AGENTS.md` | Tells agents how to use Seneed in this repository and which rules apply | No (open standard) |
| Commands | `/seneed-review`-style commands in each agent's own format | Generated per agent |
| Claude Code plugin | `/seneed:*` skills and parallel subagents | Claude Code only |

## Install and set up a project

Node.js 18.17+ and git are required. Install once per machine, then run `setup` in each project:

```bash
npm install -g seneed
cd /path/to/your/app
seneed setup
```

Before the npm package is available, `npm install -g github:GamalSebaee/Seneed-Developer-Toolkit`
installs the same thing from GitHub. Without installing:
`npx -y --package=github:GamalSebaee/Seneed-Developer-Toolkit seneed setup`.

This writes, merging with anything already there:

| Agent | Files written | Manual step |
|---|---|---|
| All | `AGENTS.md` (a marked Seneed section; the rest of the file is kept) | |
| Cursor | `.cursor/mcp.json`, `.cursor/commands/seneed-{init,review,docs,api}.md` | |
| GitHub Copilot (VS Code agent mode) | `.vscode/mcp.json`, `.github/prompts/seneed-*.prompt.md` | |
| Gemini CLI | `.gemini/settings.json`, `.gemini/commands/seneed/*.toml` (`/seneed:review` …), `GEMINI.md` importing `AGENTS.md` | |
| Windsurf | `.windsurf/workflows/seneed-*.md` | Add the printed MCP entry to your Windsurf MCP config |
| OpenAI Codex | `AGENTS.md` (read natively) | Run the printed `codex mcp add seneed -- …` once |
| Claude Code (opt-in: `setup claude`) | `.mcp.json`, `CLAUDE.md` importing `AGENTS.md` | Prefer the plugin when you use Claude Code |

Choose agents explicitly with `seneed setup cursor copilot`. Options:

- `--launcher auto` (default): `global` when `seneed` was installed with `npm install -g`,
  otherwise `npx`.
- `--launcher global`: configs start the installed `seneed-mcp` command. Fast and offline; every
  teammate needs `npm install -g seneed` once.
- `--launcher npx`: configs start the server with
  `npx -y --package=github:GamalSebaee/Seneed-Developer-Toolkit seneed-mcp`: nothing to install,
  the first start downloads the toolkit and later starts use npm's cache.
- `--launcher local`: configs point to this machine's installation (`node /abs/path/server.mjs`).
  Faster and offline, but the files contain a local path: do not commit them.
- `--source <npm spec>`: another source for the npx launcher, e.g. a fork or a tag:
  `github:GamalSebaee/Seneed-Developer-Toolkit#v0.2.0`.
- `--dry-run` lists the files without writing; `--force` replaces command files you edited.

Existing MCP configs are merged (other servers are kept). A config that is not plain JSON (for
example `.vscode/mcp.json` with comments) is never rewritten: the entry to add is printed instead.

Then restart or reload the agent and ask it to *run seneed_help* to check the connection.

**Windows:** agents start MCP servers without a shell, and npm commands on Windows are `.cmd`
files, so on Windows `setup` writes `"command": "cmd", "args": ["/c", "seneed-mcp"]` (or
`npx`). These files then only work on Windows: in mixed teams, let each developer run
`seneed setup` and keep the MCP config files out of git, or commit the version for your main OS.

## Use it

In any agent, either use the generated command (Cursor `/seneed-review`, Copilot
`/seneed-review`, Gemini `/seneed:review`, Windsurf `/seneed-review`) or just ask:

> Review my local changes with Seneed.
> Run a Seneed security review of PR 125.
> Generate the onboarding docs with Seneed.
> Import backend/openapi-v2.yaml into Seneed as a new version and show the breaking changes.

| Tool | Purpose |
|---|---|
| `seneed_help`, `seneed_doctor` | Commands, packs and capabilities; prerequisites |
| `seneed_init`, `seneed_scan`, `seneed_sync`, `seneed_config` | Setup, analysis, configuration (approval only when the user asks) |
| `seneed_review`, `seneed_review_submit`, `seneed_report` | Review; AI phase submission; reports |
| `seneed_docs`, `seneed_docs_apply` | Documentation; AI section submission |
| `seneed_api` | scan, openapi, swagger, postman, import, diff, breaking, impact, changelog, validate |
| `seneed_instructions` | Instructions for the AI workflows and every review role |

Prompts (`seneed-review`, `seneed-docs`, `seneed-api`, `seneed-init`) are also exposed for
agents that show MCP prompts as commands.

Every tool accepts `project_root`. Otherwise the server uses `SENEED_PROJECT_ROOT` (set to
`${workspaceFolder}` in the Cursor and VS Code configs) or its working directory.

## How the AI phases work outside Claude Code

Seneed's deterministic phase is identical everywhere. Where Claude Code launches parallel
subagents, other agents follow the portable workflows returned by `seneed_instructions`:

1. `seneed_review` returns findings and, when AI review applies, `ai_review.status: "pending"`
   with a context bundle and the planned roles (architecture, security, business, performance,
   API, Flutter, Android, iOS).
2. The agent reads each role's instructions (`seneed_instructions`), reviews the role's files and
   writes one JSON result per role. Agents that support sub-agents may delegate; others play the
   roles in turn.
3. It checks its own findings in the `findings-validator` role, then calls
   `seneed_review_submit`. Seneed validates every finding against the source (paths, line ranges,
   verbatim evidence, rules, references, duplicates, severity) before merging: findings that
   quote code that is not there are rejected, whichever model wrote them.

Documentation works the same way with `seneed_docs` → `docs-workflow` → `seneed_docs_apply`.

The quality of the AI phase depends on the model behind each agent. The deterministic checks,
the validation and the report format do not.

## Without MCP

Every operation is available from a terminal, with JSON output an agent can read:

```bash
npx -y --package=github:GamalSebaee/Seneed-Developer-Toolkit seneed review --json
npx -y --package=github:GamalSebaee/Seneed-Developer-Toolkit seneed api breaking --json
```

`AGENTS.md` tells agents about this fallback, so agents without MCP support can still use Seneed.

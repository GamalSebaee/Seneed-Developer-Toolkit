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

## Without any setup

Give the agent the link or the folder of this repo, and the skill you want. [AGENTS.md](../AGENTS.md) tells it
what to do. See [Give your agent the repo link](skills.md#give-your-agent-the-repo-link), or
[Use a local folder](skills.md#use-a-local-folder) if your agent can't open links. For regular use, set it up
once instead:

## Install and set up a project

Node.js 18.17+ and git are required. Install once per machine, then run `setup` in each project:

```bash
npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
cd /path/to/your/app
seneed setup
```

Once the package is on npm, `npm install -g seneed` does the same. `seneed doctor` checks your machine.
Without installing:
`npx -y --package=github:GamalSebaee/Seneed-Developer-Toolkit seneed setup`.

This writes, merging with anything already there:

| Agent | Files written | Manual step |
|---|---|---|
| All | `AGENTS.md` (a marked Seneed section; the rest of the file is kept) | |
| Cursor | `.cursor/mcp.json`, `.cursor/commands/seneed-{init,review,docs,api,ui,plan,test,upgrade,release}.md` | |
| GitHub Copilot (VS Code agent mode) | `.vscode/mcp.json`, `.github/prompts/seneed-*.prompt.md` | |
| Gemini CLI | `.gemini/settings.json`, `.gemini/commands/seneed/*.toml` (`/seneed:review` …), `GEMINI.md` importing `AGENTS.md` | |
| Windsurf | `.windsurf/workflows/seneed-*.md` | Add the printed MCP entry to your Windsurf MCP config |
| OpenAI Codex | `AGENTS.md` (read natively) | Run the printed `codex mcp add seneed -- …` once |
| Without Node.js (opt-in: `setup basic`) | `.seneed/SENEED-BASIC.md`: AI-only [basic mode](basic-mode.md), experimental | Without Node.js, download the file instead |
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

## Step by step for each agent

### Claude Code

Install the plugin from the GitHub marketplace (inside Claude Code):

```
/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
/plugin install seneed@seneed-devkit
```

Open Claude Code in your project and use the `/seneed:` commands: `/seneed:init`, `/seneed:review`, `/seneed:docs`, `/seneed:api`, `/seneed:config`, `/seneed:scan`, `/seneed:sync`, `/seneed:help`. Claude Code runs the AI review in a separate agent (with `--deep`, several in parallel).

To develop the plugin from a clone: `claude --plugin-dir /path/to/Seneed-Developer-Toolkit/plugins/seneed`. To use Seneed in Claude Code through MCP instead of the plugin, run `seneed setup claude` (writes `.mcp.json` and a `CLAUDE.md` import of `AGENTS.md`). Private repositories, updates and uninstalling: [docs/installation.md](installation.md).

### Gemini CLI

```bash
cd /path/to/your/app
seneed setup gemini
gemini
```

`setup` writes `.gemini/settings.json` (the MCP server), `.gemini/commands/seneed/*.toml` and a `GEMINI.md` that imports `AGENTS.md`. Type `/mcp` in Gemini CLI to see the `seneed` server and its tools. Then:

```
/seneed:init
/seneed:review
/seneed:review pr 125 security
/seneed:docs all
/seneed:api breaking
```

### OpenAI Codex

Codex reads `AGENTS.md` by itself. Its MCP servers live in your user settings, so register Seneed once per machine with the command `setup` prints:

```bash
cd /path/to/your/app
seneed setup codex                # writes AGENTS.md and prints the next line
codex mcp add seneed -- seneed-mcp
codex
```

On Windows the printed command is `codex mcp add seneed -- cmd /c seneed-mcp`. Codex has no project commands, so ask in plain words:

> Initialize Seneed for this project.
> Review my local changes with Seneed.
> Run a Seneed security review of PR 125.
> Import backend/openapi-v2.yaml into Seneed as new_version and list the breaking changes.

### Cursor

```bash
cd /path/to/your/app
seneed setup cursor
```

`setup` writes `.cursor/mcp.json` and `.cursor/commands/seneed-{init,review,docs,api,ui,plan,test,upgrade,release}.md`. Reload Cursor and make sure the `seneed` server is enabled in Cursor's MCP settings. Then, in the agent chat: `/seneed-init`, `/seneed-review`, `/seneed-review pr 125 security`, `/seneed-docs all`, `/seneed-api swagger`.

### GitHub Copilot in VS Code

```bash
cd /path/to/your/app
seneed setup copilot
```

`setup` writes `.vscode/mcp.json` and `.github/prompts/seneed-*.prompt.md`. In VS Code, start the `seneed` server (the *Start* link in `.vscode/mcp.json`, or *MCP: List Servers*), switch Copilot Chat to **Agent** mode, then use `/seneed-init`, `/seneed-review`, `/seneed-docs`, `/seneed-api` and add the arguments after the command. If you already have a `.vscode/mcp.json` with comments, `setup` leaves it untouched and prints the entry to paste.

### Windsurf

```bash
cd /path/to/your/app
seneed setup windsurf
```

`setup` writes `.windsurf/workflows/seneed-*.md` and prints an MCP entry: add it once to Windsurf's MCP configuration (Cascade › MCP servers › view raw config) and refresh. Then in Cascade: `/seneed-init`, `/seneed-review`, `/seneed-docs all`, `/seneed-api breaking`.

### Other MCP agents

Cline, Continue, Zed, JetBrains AI Assistant and any other MCP client: add a stdio server named `seneed` with the command `seneed-mcp` (on Windows: `cmd` with the arguments `/c seneed-mcp`), and point your agent at the `AGENTS.md` that `seneed setup` writes. Then ask in plain words. All tools take an optional `project_root`; otherwise the server uses the folder it was started in.

### Without an AI agent

Every operation also runs in a terminal or CI: `seneed review`, `seneed docs all`, `seneed api breaking --json`. The AI review roles and AI-written documentation sections need an agent; everything else is deterministic. See [Command line](commands.md#command-line).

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
| `seneed_ui` | scan, screens, screen, report |
| `seneed_test` | scan, feature, report |
| `seneed_upgrade` | check, plan (writes a plan, upgrades nothing) |
| `seneed_release` | check, report |
| `seneed_plan` | new, list, resume, update, review, changes, approve, finalize (approval only when the user says so) |
| `seneed_instructions` | Instructions for the AI workflows and every review role |

Prompts (`seneed-review`, `seneed-docs`, `seneed-api`, `seneed-ui`, `seneed-plan`, `seneed-test`, `seneed-upgrade`, `seneed-release`, `seneed-init`) are also exposed for
agents that show MCP prompts as commands.

`seneed_docs`, `seneed_api`, `seneed_ui`, `seneed_plan`, `seneed_test`, `seneed_upgrade` and `seneed_release` accept `save_to` when you name a place to save
the files. Every tool accepts `project_root`. Otherwise the server uses `SENEED_PROJECT_ROOT` (set to
`${workspaceFolder}` in the Cursor and VS Code configs) or its working directory.

## How the AI phases work outside Claude Code

Seneed's deterministic phase is identical everywhere. Where Claude Code launches
subagents, other agents follow the portable workflows returned by `seneed_instructions`:

1. `seneed_review` returns findings and, when AI review applies, `ai_review.status: "pending"`
   with the planned role, a task file and one file with the changed code. Normally that is one role, `code-reviewer`.
   Risky concurrency or security code adds one for only those files (`fast: true` leaves it out).
   With `deep: true` there is one role for each subject (architecture, security, business, performance, API, and the
   platform).
2. The agent reads each role's instructions (`seneed_instructions`), reviews the role's files and
   writes one JSON result per role. Agents that support sub-agents may delegate; others play the
   roles in turn.
3. It calls `seneed_review_submit`. Seneed validates every finding against the source (paths, line ranges,
   verbatim evidence, rules, references, duplicates, severity) before merging: findings that
   quote code that is not there are rejected, whichever model wrote them.
4. For critical, high and uncertain findings the answer asks for a second check in the `findings-validator` role. The agent
   submits short corrections with `checks`.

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

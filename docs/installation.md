# Installing the Claude Code plugin

For Cursor, Copilot, Gemini CLI, Codex, Windsurf and other agents, see [ai-agents.md](ai-agents.md).

## Requirements

| Requirement | Needed for |
|---|---|
| Claude Code (recent version with plugin support) | All commands |
| Node.js ≥ 18.17 on `PATH` | The deterministic engine (`scripts/seneed.mjs`). Without it, Seneed offers basic mode (experimental): AI only, for `init`, `review` and `docs` |
| git | Local, branch and PR reviews |
| GitHub CLI `gh`, authenticated (`gh auth login`) | `/seneed:review pr <n>` only |
| Optional: `dart`, `ktlint`, `swiftlint` | Static checks; reported as skipped when missing |

The plugin needs no npm install: third-party runtime libraries (`yaml`, `ajv`) are bundled in
`plugins/seneed/scripts/vendor/deps.mjs`. Check prerequisites at any time:

```bash
node /path/to/seneed-devkit/plugins/seneed/scripts/seneed.mjs doctor
```

## Marketplace installation (GitHub)

Inside Claude Code:

```
/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
/plugin install seneed@seneed-devkit
```

`GamalSebaee/Seneed-Developer-Toolkit` is the GitHub repository that holds `.claude-plugin/marketplace.json`
(marketplace name `seneed-devkit`, plugin name `seneed`).

### Private repositories

Claude Code clones marketplaces with your local git credentials. Make sure `git clone
https://github.com/GamalSebaee/Seneed-Developer-Toolkit.git` works in a terminal first: use `gh auth login` or a
credential helper. SSH works too: `/plugin marketplace add git@github.com:GamalSebaee/Seneed-Developer-Toolkit.git`.

### Updates

```
/plugin marketplace update seneed-devkit
```

Then reinstall or update the plugin from `/plugin`. Versions follow semantic versioning; read
[CHANGELOG.md](../CHANGELOG.md) before upgrading. Configuration files carry `schema_version` and
stay backward compatible within a major version.

### Uninstall

```
/plugin uninstall seneed@seneed-devkit
/plugin marketplace remove seneed-devkit
```

Project data lives in each project's `.seneed/` folder; delete it to remove all traces.

## Local development installation

```bash
git clone https://github.com/GamalSebaee/Seneed-Developer-Toolkit.git
cd your-project
claude --plugin-dir /absolute/path/seneed-devkit/plugins/seneed
```

Per platform:

- **macOS / Linux**: `claude --plugin-dir "$HOME/src/seneed-devkit/plugins/seneed"`
- **Windows (PowerShell)**: `claude --plugin-dir "C:\src\seneed-devkit\plugins\seneed"`

Edits to skills, agents, rules and engine code apply the next time Claude Code starts. To
develop the toolkit itself, see [development.md](development.md).

## Verifying the installation

```
/seneed:help
```

It lists the commands and the registered engineering packs (Common, Mobile with Flutter, Android
and iOS, and Backend with Node.js). Then run `/seneed:init` in a project.

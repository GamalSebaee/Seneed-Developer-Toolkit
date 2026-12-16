# Set up Seneed once

Do this if you use Seneed often. It starts faster, and you can type short commands. To try it first without any
setup, [give your agent the repo link](../README.md#start-here-give-your-agent-the-repo-link).

**On this page:** [1 Install](#1-install-seneed) · [2 Connect your agent](#2-connect-your-ai-agent) · [How to type commands](#how-to-type-commands) · [3 Set up the project](#3-set-up-your-project) · [4 Approve the rules](#4-check-and-approve-the-rules) · [5 Set up your team](#5-set-it-up-for-your-team) · [Update or remove](#update-or-remove-seneed)

## 1. Install Seneed

You need:

- **git**. Check with `git --version`.
- **[Node.js](https://nodejs.org)** 18.17 or later. Check with `node --version`. Seneed's checks are a program that runs on Node.js; you don't need to know JavaScript. No Node.js? [Use basic mode](basic-mode.md).
- You do **not** need Python.
- Only for reviewing pull requests: the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.

**If you use Claude Code**, open it and type these two lines, one at a time:

```
/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
/plugin install seneed@seneed-devkit
```

**For every other agent, or to use Seneed in a terminal**, run this once on your computer:

```bash
npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
```

Then check that everything is ready:

```bash
seneed doctor
```

`MISSING` means you must install that item. `skip` means it is optional.

### Which mode do I need?

| | Full mode | Basic mode (experimental) |
|---|---|---|
| **Needs Node.js** | Yes | No |
| **Who does the checking** | Seneed's program, plus your AI agent | Only your AI agent |
| **Best for** | Everyone who can install Node.js | Trying Seneed, or computers where you can't install Node.js |

Use full mode if you can. To use Seneed without Node.js, go to the [basic mode guide](basic-mode.md) instead of continuing here.

## 2. Connect your AI agent

**Claude Code** is already connected. Type `/seneed:help` to check, then go to [step 3](#3-set-up-your-project).

**Other agents:** open a terminal in your project's main folder and follow the steps for your agent. Seneed adds its own settings and keeps yours.

<details>
<summary><b>Cursor</b></summary>

1. Run `seneed setup cursor`
2. Reload Cursor.
3. Open Cursor's MCP settings and make sure `seneed` is turned on.
4. In the agent chat, type `/seneed-init`.

</details>

<details>
<summary><b>GitHub Copilot (VS Code)</b></summary>

1. Run `seneed setup copilot`
2. Open `.vscode/mcp.json` and click **Start** above `seneed`. You can also use *MCP: List Servers* from the command palette.
3. Switch Copilot Chat to **Agent** mode.
4. In the chat, type `/seneed-init`.

</details>

<details>
<summary><b>Gemini CLI</b></summary>

1. Run `seneed setup gemini`
2. Start `gemini` in the same folder.
3. Type `/mcp` and check that `seneed` is listed.
4. Type `/seneed:init`.

</details>

<details>
<summary><b>OpenAI Codex</b></summary>

1. Run `seneed setup codex`
2. It prints a line starting with `codex mcp add seneed`. Copy that line and run it. You need to do this only once per computer.
3. Start `codex` in your project folder.
4. Codex has no Seneed commands, so ask in plain words: *"Initialize Seneed for this project"*.

</details>

<details>
<summary><b>Windsurf</b></summary>

1. Run `seneed setup windsurf`
2. It prints a block of settings. In Windsurf, open *Cascade › MCP servers › View raw config*, add the block, and refresh. You need to do this only once per computer.
3. In Cascade, type `/seneed-init`.

</details>

<details>
<summary><b>Cline, Zed, JetBrains and other MCP agents</b></summary>

1. Run `seneed setup codex`. This writes `AGENTS.md`, which tells any agent how to use Seneed. Ignore the Codex line it prints.
2. In your agent's MCP settings, add a server named `seneed` with the command `seneed-mcp`. On Windows, use the command `cmd` with the arguments `/c seneed-mcp`.
3. Ask in plain words: *"Initialize Seneed for this project"*.

</details>

To check the connection in any agent, ask it to *"run seneed_help"*.

## How to type commands

| Your agent | How to type it |
|---|---|
| Claude Code | `/seneed:review` |
| Gemini CLI | `/seneed:review`. It has `init`, `review`, `docs`, `api`, `ui`, `plan`, `test`, `upgrade` and `release`; ask in plain words for the rest |
| Cursor, Copilot, Windsurf | `/seneed-review`. Also `init`, `docs`, `api`, `ui`, `plan`, `test`, `upgrade` and `release`; ask for the rest |
| Codex and others | *"Review my changes with Seneed"* |
| Terminal | `seneed review` |

## 3. Set up your project

In your project, type:

```
/seneed:init
```

Seneed reads your code and finds your technologies, libraries, features, architecture and naming style. It changes none of your code. It creates a `.seneed` folder:

| File | What it is |
|---|---|
| `.seneed/standards.yaml` | The rules it proposes for your project |
| `.seneed/config.yaml` | Settings, such as your main branch and folders to ignore |
| `.seneed/context/` | A place for you to write your business rules |

To see what it would do without writing anything, use `/seneed:init --dry-run`.

## 4. Check and approve the rules

**1. Open `.seneed/standards.yaml`.** This is part of what Seneed wrote for the [sample Flutter app](../examples/flutter/orders_app):

```yaml
flutter:
  naming:
    files: snake_case
    suffixes:
      screen: _page.dart            # screens must end with _page.dart
      repository: _repository.dart
    forbidden_suffixes:
      - _screen.dart
  architecture:
    forbidden_dependencies:
      - from: presentation          # screens must not use data sources directly
        to: data_sources
        reason: Presentation talks to repositories or use cases, never to data sources.
```

**2. Correct anything that is wrong.** For example, if your screens end with `_screen.dart`, change `_page.dart` to `_screen.dart` and remove `_screen.dart` from the forbidden list.

**3. Approve the rules:**

```
/seneed:config approve
```

In other agents, say *"Approve the Seneed standards, approved by Sara"*, with your own name.

Your project's rules are not used until you approve them. You can edit the file and approve again at any time.

**4. Optional: add your business rules.** Write them in `.seneed/context/business.md`, and reviews and documents will use them. For example:

```markdown
- **ORD-001**: An order can be cancelled only while its status is `pending` or `confirmed`.
```

**Ready.** Now [review code, write docs, plan features and more](guide.md).

## 5. Set it up for your team

One person does parts 1, 2 and 4. Each developer does part 3.

**1. Share the rules.** Commit the `.seneed` folder. It already leaves out reports and temporary files.

```bash
git add .seneed
git commit -m "Add Seneed standards"
```

Your teammates then do [step 1](#1-install-seneed) and [step 2](#2-connect-your-ai-agent) on their computers, and type `/seneed:sync` once so Seneed reads the project. They don't need steps 3 and 4.

**2. Hide old problems (for existing projects).** This records today's problems, so reviews show only new ones:

```
/seneed:config baseline
```

Commit the file it creates, `.seneed/review-baseline.json`. Security problems always stay visible. To see everything again, use `/seneed:review all --no-baseline`.

**3. Check every commit.** Each developer runs this once, in a terminal in the project folder:

```bash
seneed setup hooks
```

Git then stops a commit that adds a serious problem. To skip the check once, use `git commit --no-verify`.

**4. Check every pull request on GitHub.** Create the file `.github/workflows/seneed.yml`:

```yaml
name: seneed
on: pull_request
permissions:
  contents: read
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: GamalSebaee/Seneed-Developer-Toolkit@v0.2.0
        with:
          fail-on: high        # or critical, medium, low, info, none
```

Problems appear on the changed lines of the pull request. This uses no AI and needs no secrets. [More options, and an AI review for pull requests](github-integration.md)

## Update or remove Seneed

[More help](troubleshooting.md)

**To update:** in Claude Code, type `/plugin marketplace update seneed-devkit`, then update the plugin from `/plugin`. Otherwise, run the `npm install` line from [step 1](#1-install-seneed) again.

**To remove:** in Claude Code, type `/plugin uninstall seneed@seneed-devkit`. Otherwise, run `npm uninstall -g seneed`. Delete the `.seneed` folder to remove its data from a project.

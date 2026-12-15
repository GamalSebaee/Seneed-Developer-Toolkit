# Seneed DevKit

**Your AI coding agent, following your team's rules.**

Seneed learns how your project is built, then helps your AI agent do six things:

| | What you get |
|---|---|
| **Review** | Finds naming, architecture, security and quality problems in your changes, based on standards your team approved |
| **Document** | Writes developer, technical, business and onboarding docs, and keeps them up to date without losing your edits |
| **Map your API** | Turns the API calls in your app into OpenAPI, a Swagger page and a Postman collection |
| **Catch API changes** | Tells you what a new backend version breaks, and which of your files to change |
| **Extract your UI** | Collects the colors, fonts, styles and every screen of your app, and finds inconsistencies |
| **Plan features** | Asks about everything that is missing, gets your approval, then writes a plan that is ready to execute |

It works with **Claude Code, Cursor, GitHub Copilot, Gemini CLI, Codex, Windsurf** and other MCP agents, or on its own in a terminal and CI.

It supports **Flutter** fully, and **Android** and **iOS** [partially](#supported-technologies).

**New here?** [All ten skills, explained with examples](docs/skills.md) · **AI agents:** read [AGENTS.md](AGENTS.md) before using this repo

**On this page:** [Quick start](#quick-start) · [Full guide](#full-guide) ([Easiest way: the repo link](#the-easiest-way-give-your-agent-the-repo-link) · [1 Install](#step-1-install-seneed) · [2 Connect your agent](#step-2-connect-your-ai-agent) · [3 Set up the project](#step-3-set-up-your-project) · [4 Approve the rules](#step-4-check-and-approve-the-rules) · [5 Review code](#step-5-review-your-code) · [6 Write docs](#step-6-generate-documentation) · [7 Document the API](#step-7-document-your-api) · [8 Backend changes](#step-8-handle-a-new-backend-version) · [9 Extract the UI](#step-9-extract-your-apps-ui) · [10 Plan a feature](#step-10-plan-a-new-feature) · [11 Team setup](#step-11-set-it-up-for-your-team)) · [Basic mode, without Node.js](#basic-mode-without-nodejs) · [All commands](#all-commands) · [Settings and files](#settings-and-files) · [Words Seneed uses](#words-seneed-uses) · [Problems?](#common-problems) · [How it works](#how-it-works)

## Quick start

For Claude Code. Using Codex or another agent? [Give it the repo link](#the-easiest-way-give-your-agent-the-repo-link).

```
/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
/plugin install seneed@seneed-devkit
/seneed:init                 # 1. Seneed studies your project and proposes rules
                             # 2. You read .seneed/standards.yaml and correct it
/seneed:config approve       # 3. You approve the rules
/seneed:review               # 4. Seneed reviews your changes
```

## Full guide

### The easiest way: give your agent the repo link

Works in Codex and any other agent that can run commands. You only need git and [Node.js](https://nodejs.org) 18.17 or later.

**1. Open your own project** in the agent. For a plan of both mobile and backend, open the folder that contains both.

**2. See what you can use.** Copy and paste:

```
Check this repo and read its AGENTS.md:
https://github.com/GamalSebaee/Seneed-Developer-Toolkit

List all the skills I can use in my project, and what each one needs first.
```

**3. Use a skill.** In the same chat, say what you want. For example, to get a development plan:

```
Use the plan skill to prepare a development plan for this feature:
customers can cancel an order before it ships.
Plan both the mobile app and the backend.
```

The agent downloads Seneed to a folder outside your project and asks for permission if it needs it. For a plan, it studies your whole project first, asks you about what is missing, and writes the final plan after you approve the details.

**Other things to ask in step 3:**

| Skill | Copy and paste | Needs first |
|---|---|---|
| `init` | *Use the init skill to set up my project* | A Flutter, Android or iOS project |
| `config` | *Use the config skill to show my settings* | `init` |
| `scan`, `sync` | *Use the scan skill to read my project again* | A Flutter, Android or iOS project |
| `review` | *Use the review skill to check my changes* | git. Better with approved rules |
| `docs` | *Use the docs skill to write all the documentation* | A Flutter, Android or iOS project |
| `api` | *Use the api skill to create a Swagger page* | An app that calls an API |
| `ui` | *Use the ui skill to get my colors, fonts and screens, and save the report in design* | A Flutter, Android or iOS project |
| `plan` | *Use the plan skill for this feature: ...* | Your idea, in any kind of project |
| `help` | *Use the help skill* | Nothing |

In a **new chat**, start with the link again:

```
Use https://github.com/GamalSebaee/Seneed-Developer-Toolkit (read its AGENTS.md)
Use the review skill to check my changes.
```

[Every skill explained, with more examples](docs/skills.md)

**Using Seneed every day?** Set it up once with the steps below. It starts faster, and you can type short commands.

### Step 1: Install Seneed

You need:

- **git**. Check with `git --version`.
- **[Node.js](https://nodejs.org)** 18.17 or later. Check with `node --version`. Seneed's checks are a program that runs on Node.js; you don't need to know JavaScript. No Node.js? [Use basic mode](#basic-mode-without-nodejs).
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

#### Which mode do I need?

| | Full mode | Basic mode (experimental) |
|---|---|---|
| **Needs Node.js** | Yes | No |
| **Who does the checking** | Seneed's program, plus your AI agent | Only your AI agent |
| **Best for** | Everyone who can install Node.js | Trying Seneed, or computers where you can't install Node.js |

Use full mode if you can. To use Seneed without Node.js, go to the [basic mode guide](#basic-mode-without-nodejs) instead of continuing here.

### Step 2: Connect your AI agent

**Claude Code** is already connected. Type `/seneed:help` to check, then go to [step 3](#step-3-set-up-your-project).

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

> **How to type commands.** This guide uses the Claude Code form, `/seneed:review`.
>
> | Your agent | How to type it |
> |---|---|
> | Claude Code | `/seneed:review` |
> | Gemini CLI | `/seneed:review`. It has `init`, `review`, `docs`, `api`, `ui` and `plan`; ask in plain words for the rest |
> | Cursor, Copilot, Windsurf | `/seneed-review`. Also `init`, `docs`, `api`, `ui` and `plan`; ask for the rest |
> | Codex and others | *"Review my changes with Seneed"* |
> | Terminal | `seneed review` |

### Step 3: Set up your project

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

### Step 4: Check and approve the rules

**1. Open `.seneed/standards.yaml`.** This is part of what Seneed wrote for the [sample Flutter app](examples/flutter/orders_app):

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

### Step 5: Review your code

**1. Change some code, then type:**

```
/seneed:review
```

**2. Read the result.** Here someone renamed a screen and used a data source directly in a BLoC:

```
Review REV-20261215-140554-eaq7: changes required
Files reviewed 2/2 | critical 0 high 2 medium 2 low 0 info 0 | introduced 4, pre-existing 0
  FIND-001 HIGH     .../pages/CustomerListScreen.dart    Inconsistent rename
  FIND-002 HIGH     .../bloc/order_bloc.dart:1           Forbidden dependency: presentation → data_sources
  FIND-003 MEDIUM   .../pages/CustomerListScreen.dart    File naming convention violation
  FIND-004 MEDIUM   .../pages/CustomerListScreen.dart:3  Missing required "_page.dart" suffix for a screen
Report: .seneed/reports/reviews/REV-20261215-140554-eaq7.md
```

| You see | It means |
|---|---|
| **changes required** | There is at least one serious problem to fix |
| **review suggested** | Nothing blocking, but some points need a look |
| **no blocking issues** | Nothing important was found |
| **incomplete** | Some checks could not run. The result says which and why |
| **introduced** | Problems your change added |
| **pre-existing** | Problems that were already there |

**3. Open the report** for the details. Each problem shows the code, why it matters and how to fix it.

**4. Fix the problems and review again.** Seneed never changes your code during a review. You can ask your agent: *"Fix FIND-002 from the Seneed review"*.

**Choose what to review:**

| Command | Reviews |
|---|---|
| `/seneed:review` | Everything you changed and have not committed |
| `/seneed:review staged` | Only what you added with `git add` |
| `/seneed:review branch develop` | Your branch compared with `develop` |
| `/seneed:review pr 125` | Pull request 125, without touching your files |
| `/seneed:review feature orders` | One feature |
| `/seneed:review file lib/main.dart` | One file |
| `/seneed:review dir lib/core` | One folder |
| `/seneed:review all` | The whole project |

**Choose what to look for** by adding one or more words at the end: `style`, `architecture`, `business`, `security`, `performance`, `api` or `tests`.

```
/seneed:review style                      # quick check, no AI
/seneed:review pr 125 security            # only security problems in a pull request
/seneed:review branch develop api tests   # API and test problems in your branch
```

### Step 6: Generate documentation

```
/seneed:docs all
```

Seneed writes these files in your `docs` folder, or [where you say](#choose-where-files-are-saved):

| Command | Creates | For |
|---|---|---|
| `/seneed:docs dev` | `docs/developer/`: setup, structure, architecture, standards, adding a feature | Developers |
| `/seneed:docs tech` | `docs/technical/`: architecture, data flow, integrations | Technical leads |
| `/seneed:docs business` | `docs/business/`: features, roles, workflows | Product and business |
| `/seneed:docs onboarding` | `docs/onboarding/guide.md` | New team members |
| `/seneed:docs feature orders` | `docs/features/orders.md` | Anyone working on that feature |
| `/seneed:docs all` | All of the above | |

**After your code changes**, refresh them with:

```
/seneed:docs update
```

You can edit the documents by hand. `update` keeps the sections you changed and tells you which ones they are.

In a terminal, `seneed docs all` writes the tables, lists and diagrams. The explanations need an AI agent.

### Step 7: Document your API

Seneed finds the API calls in your code, so you don't need the backend's files.

**See the API in Swagger:**

1. Type `/seneed:api swagger`.
2. Start the page with one of these commands, in a terminal in your project folder. In Claude Code, you can ask *"Start the Seneed Swagger page"* instead:
   ```bash
   # if you installed Seneed with npm
   node "$(npm root -g)/seneed/plugins/seneed/tools/swagger-explorer/serve.mjs" docs/api --port 8080

   # or, if you have Python
   python -m http.server 8080 --bind 127.0.0.1 --directory docs/api
   ```
3. Open <http://localhost:8080> in your browser.

**Use it in Postman:**

1. Type `/seneed:api postman`.
2. In Postman, import `docs/api/postman_collection.json` and `docs/api/postman_environment.json`.
3. Set `baseUrl` and `token` in the environment.

**Only need the OpenAPI file?** Type `/seneed:api openapi`. It creates `docs/api/openapi.json`.

To choose between development, staging and production servers, [add your environments](docs/configuration.md#configyaml).

### Step 8: Handle a new backend version

Use this when the backend team sends you a new API file. It can be OpenAPI, Swagger or Postman.

**1. Import the API you use today.** You do this once:

```
/seneed:api import backend/openapi-v1.yaml --as baseline
```

**2. Import the new version:**

```
/seneed:api import backend/openapi-v2.yaml --as new_version
```

**3. See what will break:**

```
/seneed:api breaking
```

```
breaking 6 | potentially breaking 3 | non-breaking 2 | informational 1 | unknown 0
  CHG-001 breaking    POST /api/v1/orders/{orderId}/cancel   endpoint_removed
  CHG-003 breaking    GET /api/v1/customers                  field_removed [].full_name
  CHG-007 breaking    GET /api/v1/orders                     type_changed [].total_amount
```

Seneed knows which fields your app reads. Removing a field you use is breaking; removing one you never read is not.

**4. See which of your files to change:**

```
/seneed:api impact
```

**5. Write a "What's new" page for your team:**

```
/seneed:api changelog
```

**No file from the backend team?** Compare your own code instead. This shows how your API calls changed since `main`: `/seneed:api diff rev:main source`.

The [API guide](docs/api-guide.md) explains every option.

### Step 9: Extract your app's UI

Seneed reads your source code and collects the colors, fonts, text styles, spacing, themes, icons and images, and every screen.

```
/seneed:ui scan
```

```
Colors       11 named, 3 written directly
Fonts        Cairo
Screens      3
Problems     7
    #1E88E5 is written directly. Use AppColors.primary. lib/.../order_list_page.dart:19
    #1E88E6 is almost the same as AppColors.primary (#1E88E5). lib/.../order_tile.dart:14
```

| Command | What you get |
|---|---|
| `/seneed:ui scan` | Colors, fonts, styles, spacing, themes and UI problems |
| `/seneed:ui screens` | Every screen: file, feature, route and the screens it opens |
| `/seneed:ui screen OrderListPage` | Everything about one screen: components, texts, colors, navigation |
| `/seneed:ui report` | Files in `docs/ui`: a design guide, a screen list with a map, `design-tokens.json`, and `index.html` to open in your browser |

Seneed doesn't run your app or take screenshots. When it can't read something, such as a route built at run time, it lists it as unresolved instead of guessing.

### Step 10: Plan a new feature

Seneed prepares the feature with you before any code is written:

```
/seneed:plan new "cancel order", use docs/requirements.pdf
```

1. **It understands the whole project first**: features, screens, API calls, your files, and any part Seneed can't analyse itself, such as a backend. It shows you a short summary to correct.
2. **It asks** about what is missing, such as users, business rules, screens, API, errors and tests, until nothing is open.
3. **You read** the full details. Approve them, or say what to change. Each change makes a new version.
4. **It writes the final plan**: tasks in order, the files to change, tests, and when each task is done.

Only you can approve, and there is no final plan before that. Seneed writes the plan, not the code.

**Mobile and backend together?** Open the folder that contains both, and one plan covers both.

| Command | What it does |
|---|---|
| `/seneed:plan new "cancel order"` | Start. You can also describe the feature in your own words |
| `/seneed:plan resume cancel-order` | Continue later |
| `/seneed:plan changes cancel-order "make the reason optional"` | Ask for a change |
| `/seneed:plan approve cancel-order` | Approve the details |
| `/seneed:plan list` | See every plan |

The plans are in `docs/plans`. Commit the `.seneed` folder too, so a teammate can continue a plan.

### Step 11: Set it up for your team

One person does parts 1, 2 and 4. Each developer does part 3.

**1. Share the rules.** Commit the `.seneed` folder. It already leaves out reports and temporary files.

```bash
git add .seneed
git commit -m "Add Seneed standards"
```

Your teammates then do [step 1](#step-1-install-seneed) and [step 2](#step-2-connect-your-ai-agent) on their computers, and type `/seneed:sync` once so Seneed reads the project. They don't need steps 3 and 4.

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

Problems appear on the changed lines of the pull request. This uses no AI and needs no secrets. [More options, and an AI review for pull requests](docs/github-integration.md)

## Basic mode (without Node.js)

In basic mode, your AI agent does Seneed's work by itself. It follows written instructions that tell it which files to read, which rules to check and how to write the result. Nothing is installed except, in Claude Code, the plugin.

> **Basic mode is experimental.** We have not measured how many problems it finds. The AI can miss problems or give a different answer next time. Every result starts with *"Basic mode: AI only, not verified by Seneed"*.

### What works in basic mode

| I want to… | Full mode | Basic mode |
|---|---|---|
| Set up a project and propose rules | ✅ | ✅ |
| Approve the rules | ✅ | ✅ |
| Review my code | ✅ Fixed checks + AI | 🟡 AI only |
| Check that the AI didn't invent a problem | ✅ Seneed checks it | 🟡 The AI checks itself |
| Write and update documentation | ✅ | 🟡 AI only |
| Swagger, Postman and backend changes (`api`) | ✅ | ❌ |
| Extract the UI (`ui`) and plan features (`plan`) | ✅ | ❌ |
| Hide known problems (`config baseline`) | ✅ | ❌ |
| Check every commit (`setup hooks`) | ✅ | ❌ |
| Check pull requests on GitHub | ✅ | ✅ GitHub's computers have Node.js |

You still need **git**, and the GitHub CLI if you review pull requests by number.

### 1. Start it

**Claude Code**

1. Install the plugin:
   ```
   /plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
   /plugin install seneed@seneed-devkit
   ```
2. Open your project and type `/seneed:init`.
3. Seneed sees that Node.js is missing and asks what you prefer. Choose **Continue in basic mode**. It asks only once per project.

**Codex, Cursor, Copilot, Gemini CLI, Windsurf and others**

1. Open [SENEED-BASIC.md](plugins/seneed/modules/basic/SENEED-BASIC.md) on GitHub and click **Download raw file**.
2. In your project, create a folder named `.seneed` and put the file in it: `.seneed/SENEED-BASIC.md`.
3. Tell your agent:
   > Read .seneed/SENEED-BASIC.md and initialize Seneed for this project
4. It asks whether to install Node.js or continue. Choose **Continue in basic mode**.
5. It offers to add a few lines to `AGENTS.md`. Say yes, so that later you can simply say "Seneed" without naming the file.

### 2. Check and approve the rules

The agent counts how your files are named and organized, then writes the rules it found to `.seneed/standards.yaml`.

1. Open that file and correct anything that is wrong. [Step 4](#step-4-check-and-approve-the-rules) shows an example.
2. Approve it. In Claude Code, type `/seneed:config approve`. In other agents, say *"Approve the Seneed standards"*.

### 3. Review your code

| Claude Code | Other agents | Reviews |
|---|---|---|
| `/seneed:review` | *"Review my changes with Seneed"* | Everything you have not committed |
| `/seneed:review branch develop` | *"Review my branch against develop with Seneed"* | Your branch |
| `/seneed:review pr 125` | *"Review pull request 125 with Seneed"* | A pull request |
| `/seneed:review feature orders` | *"Review the orders feature with Seneed"* | One feature |
| `/seneed:review style` | *"Check only naming and structure with Seneed"* | Names, folders and structure |

The agent then:

1. finds the files you changed;
2. checks each file against each rule: names, folders, layers, secrets and broken files;
3. looks for deeper problems in architecture, security, performance and business rules;
4. looks up every problem in your code again, and removes any it can't find;
5. saves a report in `.seneed/reports/reviews/`, in a file whose name starts with `BASIC-`.

A problem in the report looks like this:

```markdown
### FIND-001 · HIGH · Forbidden dependency: presentation → data_sources

- **Rule:** FLUTTER-ARCH-001
- **File:** `lib/features/orders/presentation/bloc/order_bloc.dart:5`
- **Introduced by this change:** yes
- **Code:** `import '../../data/datasources/order_remote_data_source.dart';`
- **Why:** Presentation talks to repositories or use cases.
- **Fix:** Depend on the repository or a use case.
```

Read the **Not checked** part at the end of the report too. A review never changes your code.

### 4. Write documentation

| Claude Code | Other agents | Writes |
|---|---|---|
| `/seneed:docs dev` | *"Write the Seneed developer docs"* | Setup, structure, architecture, standards, adding a feature |
| `/seneed:docs tech` | *"Write the Seneed technical docs"* | Architecture, data flow, integrations |
| `/seneed:docs business` | *"Write the Seneed business docs"* | Features, roles, workflows |
| `/seneed:docs onboarding` | *"Write the Seneed onboarding guide"* | A guide for new team members |
| `/seneed:docs feature orders` | *"Document the orders feature with Seneed"* | One feature |
| `/seneed:docs all` | *"Write all the Seneed docs"* | All of the above |
| `/seneed:docs update` | *"Update the Seneed docs"* | Corrects the documents after your code changed |

The documents go in your `docs` folder, under the same names as in full mode. What to expect:

- **Each fact names its file**, for example `lib/main.dart:12`, so you can check it.
- **Business documents show how sure they are.** *Approved* comes from your own notes in `.seneed/context/`. *Observed* was seen in the code. *Inferred* is a conclusion. *Unknown* needs an answer from your team.
- **Each document starts with a hidden comment**, `<!-- Written by Seneed basic mode on … -->`. Leave it there: Seneed uses it to recognize its own documents.
- **Your own documents are left alone.** Seneed skips any document without that comment.
- **You can edit the documents.** `update` should change only what no longer matches the code, and it lists its changes. The AI is doing this by hand, so look at the result with `git diff` before you commit.

### 5. Switch to full mode later

1. Install [Node.js](https://nodejs.org) (choose LTS).
2. **Claude Code:** restart it. Seneed now uses full mode by itself.
   **Other agents:** run these in a terminal in your project folder, then restart the agent:
   ```bash
   npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
   seneed setup
   ```

Your settings, rules and approval stay as they are. Full mode doesn't overwrite documents written in basic mode. To get the full version of one, delete it and run `/seneed:docs` again.

### When only some of your team has Node.js

Someone who has it runs this in the project folder:

```bash
seneed setup basic
```

Then commit `AGENTS.md` and the `.seneed` folder. Agents use full mode where Node.js is installed, and basic mode where it isn't. Claude Code users don't need this: the plugin handles it.

## All commands

| Command | What it does |
|---|---|
| `/seneed:init` | Set up Seneed in a project |
| `/seneed:config` | Show the current settings and rules |
| `/seneed:config approve` | Approve the rules |
| `/seneed:config baseline` | Hide today's known problems |
| `/seneed:config list` | See every setting ([change one](#change-a-setting)) |
| `/seneed:config set git.base_branch develop` | Change one setting |
| `/seneed:config validate` | Check your settings files for mistakes |
| `/seneed:review` | Review code ([options](#step-5-review-your-code)) |
| `/seneed:docs` | Write documentation ([options](#step-6-generate-documentation)) |
| `/seneed:api` | Document and compare APIs ([options](#step-7-document-your-api)) |
| `/seneed:ui` | Colors, fonts, styles and screens ([options](#step-9-extract-your-apps-ui)) |
| `/seneed:plan` | Prepare a new feature ([options](#step-10-plan-a-new-feature)) |
| `/seneed:scan`, `/seneed:sync` | Read the project again. Use `sync` if a review says the project index is stale |
| `/seneed:help` | Show help, also for one command: `/seneed:help review` |

Every command also works in a terminal: `/seneed:review pr 125` becomes `seneed review pr 125`. [Full reference](docs/commands.md)

## Settings and files

### The `.seneed` folder

| Path | What it is | Commit it? |
|---|---|---|
| `standards.yaml` | Your team's rules, and who approved them | Yes |
| `config.yaml` | Settings | Yes |
| `context/` | Your business rules and notes. Seneed reads them and never invents them | Yes |
| `review-baseline.json` | Known problems that reviews hide | Yes |
| `api/contracts/` | Backend API versions you imported | Yes |
| `plans/` | Your feature plans: answers, versions and approvals | Yes |
| `SENEED-BASIC.md` | Basic mode instructions, if you added them | Yes |
| `reports/` | Review and API reports | No |
| `index/`, `cache/` | Seneed's own working files | No |

You don't have to remember this: `.seneed/.gitignore` already leaves out what should not be committed.

### Choose where files are saved

Seneed saves files in the folders from your settings, without asking. To use another place, say so in your own words:

| You write | Saved in |
|---|---|
| `/seneed:ui report` | `docs/ui`, the default |
| `/seneed:ui report save it in design/mobile` | `design/mobile`, this time only |
| `/seneed:plan new "cancel order", put it in plans/sprint-5` | `plans/sprint-5/cancel-order` |
| `/seneed:docs dev always save in documentation` | `documentation`, from now on |

This works for `docs`, `api`, `ui` and `plan`. `/seneed:docs update` and a plan you continue later use the place you chose before.

Seneed asks first if the place is outside your project, or if it would replace a file it didn't write.

In a terminal, add `--output design/mobile`, and `--save-default` to keep it.

### Change a setting

Use the way you like:

| | Example |
|---|---|
| **In your own words** | `/seneed:config save plans in planning/features` |
| **With the exact name** | `/seneed:config set output.plans planning/features` |
| **By hand** | Edit `.seneed/config.yaml`, then type `/seneed:config validate` |

`/seneed:config list` shows every setting with its value, default and allowed values. `/seneed:config reset output.plans` restores a default. A wrong value is refused, and your comments in the file are kept.

### Useful settings

| Setting | What it does | Example |
|---|---|---|
| `output.docs`, `output.api`, `output.ui`, `output.plans` | Folders where files are saved | `docs/ui` |
| `git.base_branch` | Your main branch | `develop` |
| `review.default_scope` | What `/seneed:review` reviews when you add nothing: `local`, `staged` or `branch` | `branch` |
| `review.minimum_severity` | Leaves out less important problems | `medium` |
| `review.ignore` | Files to skip | `["**/*.g.dart", "build/**"]` |
| `review.checks.performance` | Turns one kind of check on or off | `false` |
| `review.max_files` | The most files in one review | `800` |
| `api.environments` | Servers to choose from in Swagger and Postman | [Example](docs/configuration.md#configyaml) |

### Turn off a rule, or allow an exception

Each problem shows its rule, such as `FLUTTER-NAMING-004`. Use that name in `.seneed/standards.yaml`:

```yaml
rules:
  FLUTTER-NAMING-004: { enabled: false }        # turn the rule off
  FLUTTER-ARCH-001: { severity: critical }      # make it more important

exceptions:                                     # allow it in some folders only
  - rule: FLUTTER-NAMING-001
    paths: ["lib/legacy/**"]
    reason: Old module, will be replaced
    approved_by: Sara
```

Security rules for secrets can't be turned off. [All settings](docs/configuration.md)

## Words Seneed uses

| Word | Meaning |
|---|---|
| **Standards** | Your team's rules for names, folders and layers |
| **Approve** | Say that the rules are right. Only a person can do this |
| **Finding** | One problem, with a number such as `FIND-002` |
| **Severity** | How serious it is: critical, high, medium, low, info |
| **Defect / risk / clarification** | A confirmed problem / a possible problem / a question for your team |
| **Baseline (review)** | The list of old problems that reviews hide |
| **Baseline (API)** | The backend API version your app uses today |
| **Scope** | What to review: your changes, a branch, a feature… |
| **Filter** | What to look for: `style`, `security`… |
| **MCP** | The standard way AI agents connect to tools like Seneed |
| **Full / basic mode** | With Node.js / without it, AI only |

## Common problems

| Problem | What to do |
|---|---|
| Seneed says "Basic mode" but you installed Node.js | Restart your agent. If it isn't Claude Code, also run `seneed setup` ([details](#5-switch-to-full-mode-later)) |
| Claude Code doesn't know `/seneed:` commands | Type `/plugin` and check that `seneed` is installed and enabled |
| Your agent doesn't see Seneed | Restart it, then ask it to *"run seneed_help"*. If that fails, run `seneed doctor` in a terminal |
| `seneed` is not recognized in the terminal | Install it ([step 1](#step-1-install-seneed)) and open a new terminal |
| "GitHub CLI (gh) is not installed" | Install it and run `gh auth login`, or use `/seneed:review branch develop` |
| "Unknown feature" | Type `/seneed:sync`, then try again. The message lists the features Seneed knows |
| "Base branch was not found" | Run `git fetch origin develop`, with your branch name |
| The review ignores your rules | Approve them: `/seneed:config approve` |
| `dart analyze` was skipped | Run `flutter pub get` |

[More help](docs/troubleshooting.md)

**To update:** in Claude Code, type `/plugin marketplace update seneed-devkit`, then update the plugin from `/plugin`. Otherwise, run the `npm install` line from step 1 again.

**To remove:** in Claude Code, type `/plugin uninstall seneed@seneed-devkit`. Otherwise, run `npm uninstall -g seneed`. Delete the `.seneed` folder to remove its data from a project.

## How it works

1. **Fixed checks run first.** Naming, layers, secrets and API changes are checked by code, not AI, so the same input gives the same answer.
2. **AI agents go deeper.** They look at architecture, business rules, security and performance.
3. **Seneed checks the AI.** An AI finding that quotes code which isn't in your files is rejected.

And three promises:

- **You decide the rules.** Seneed proposes standards; your team approves them.
- **Your work is safe.** Reviews only read code, and doc updates keep the sections you edited.
- **No guessing.** Docs mark what is approved, seen in the code, inferred or unknown.

## Supported technologies

| | Flutter | Android | iOS |
|---|---|---|---|
| Understand the project | ✅ | 🟡 | 🟡 |
| Fixed review checks | ✅ | 🟡 | 🟡 |
| AI review | ✅ | ✅ | ✅ |
| Documentation | ✅ | 🟡 | 🟡 |
| Read API calls from | Dio, Retrofit, `http` | 🟡 Retrofit | 🟡 URLSession, Alamofire, Moya |
| Read the UI from | Widgets, themes, go_router, GetX, named routes | 🟡 Compose, XML resources and layouts, navigation graphs | 🟡 SwiftUI, UIKit, asset catalogs, storyboards |
| Plan features (also backend and web) | ✅ | ✅ | ✅ |

🟡 Partial: common patterns work, with gaps listed in [engineering packs](docs/engineering-packs.md). You can [add your own technology](docs/create-a-pack.md) without changing Seneed itself.

## Privacy

- Seneed has no telemetry and never calls your APIs. The Swagger page does so only when you press *Execute*.
- Detected secrets are hidden in reports and imported API files.
- Your AI agent sends the code it reads to its own AI provider, as it normally does. Terminal and CI checks use no AI.

[Security details](SECURITY.md)

## Learn more

| | |
|---|---|
| **Using Seneed** | [All skills](docs/skills.md) · [Walkthrough](docs/quick-start.md) · [Commands](docs/commands.md) · [API guide](docs/api-guide.md) · [Configuration](docs/configuration.md) · [Troubleshooting](docs/troubleshooting.md) |
| **Setting it up** | [Each AI agent](docs/ai-agents.md) · [Claude Code plugin](docs/installation.md) · [GitHub and CI](docs/github-integration.md) |
| **Extending it** | [Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Create a pack](docs/create-a-pack.md) · [Development](docs/development.md) |
| **Project** | [Status and roadmap](IMPLEMENTATION.md) · [Changelog](CHANGELOG.md) |

**Good to know:** this is an early release (0.2.0). The AI review has not yet been measured on real pull requests, so treat its findings as advice.

## License

[MIT](LICENSE). Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

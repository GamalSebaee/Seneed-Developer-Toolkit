# All Seneed skills

A skill is one job that Seneed does with your AI agent. There are ten. This page explains what each one
does, what it needs first, and what to type.

**On this page:** [Give your agent the repo link](#give-your-agent-the-repo-link) · [Use a local folder](#use-a-local-folder) · [Which skill do I need?](#which-skill-do-i-need) · [What each skill needs first](#what-each-skill-needs-first) · Skills: [init](#init) · [config](#config) · [scan](#scan) · [sync](#sync) · [review](#review) · [docs](#docs) · [api](#api) · [ui](#ui) · [plan](#plan) · [help](#help)

## Give your agent the repo link

You can use any skill without setting up your agent first. This works in Codex and in other agents that
can run commands on your computer. You need git and [Node.js](https://nodejs.org) 18.17 or later.

1. Open **your project** in the agent, not the Seneed repo.
2. Ask which skills you can use:

   ```
   Check this repo and read its AGENTS.md:
   https://github.com/GamalSebaee/Seneed-Developer-Toolkit
   If you can't open the link, tell me how to clone it, then ask me for the folder path.

   List all the skills I can use in my project, and what each one needs first.
   ```

3. Then use one, in the same chat:

   ```
   Use the plan skill to prepare a development plan for this feature:
   customers can cancel an order before it ships.
   Plan both the mobile app and the backend.
   ```

The agent downloads Seneed to a folder outside your project, reads the instructions of that skill, and
runs it on your project. It may ask for permission to download and to run commands.

**In a new chat,** start with the link again, then ask.

### Use a local folder

Use this when your agent can't go online or open links, or when you already downloaded the repo.

1. In a terminal, go to any folder **outside your project** and clone Seneed. You do this once:

   ```bash
   git clone https://github.com/GamalSebaee/Seneed-Developer-Toolkit.git
   ```

2. Open **your project** in the agent, and give it the full path of the new folder:

   ```
   Seneed is on my computer, in this folder:
   D:\Tools\Seneed-Developer-Toolkit

   Read the AGENTS.md file in that folder and follow it. Use the local files, don't go online.

   List all the skills I can use in my project, and what each one needs first.
   ```

3. Ask for a skill in the same chat, as above.

If the agent says it can't read the folder, allow access to it or add it to the workspace as a second folder.
In a new chat, paste the message again. To update Seneed, run `git pull` in its folder.

### Requests you can copy

| I want to… | Ask |
|---|---|
| Set up my project | *Use the init skill to set up my project* |
| Review my changes | *Use the review skill to check my changes, security only* |
| Write documentation | *Use the docs skill to write an onboarding guide, and save it in handbook* |
| See my API in Swagger | *Use the api skill to create a Swagger page* |
| Know what a new backend breaks | *Use the api skill to compare backend/v1.yaml, which we use today, with the new version backend/v2.yaml* |
| Get my colors, fonts and screens | *Use the ui skill to write a full report, and save it in design* |
| Plan a feature | *Use the plan skill for "cancel order", with docs/requirements.pdf* |

If you will use Seneed often, [set it up once](setup.md). It is faster, and you can
type short commands such as `/seneed:review`.

## Which skill do I need?

| I want to… | Skill | Changes my code? |
|---|---|---|
| Set up Seneed in a project | [`init`](#init) | No. Creates `.seneed/` |
| Approve the rules, change a setting | [`config`](#config) | No |
| Let Seneed read the project again | [`scan`](#scan), [`sync`](#sync) | No |
| Find problems in my changes | [`review`](#review) | No |
| Write or update documentation | [`docs`](#docs) | No. Writes documents |
| Document my API, compare backend versions | [`api`](#api) | No. Writes API files |
| Collect colors, fonts, styles and screens | [`ui`](#ui) | No. Writes a report if you ask |
| Prepare a new feature | [`plan`](#plan) | No. Writes a plan |
| See what Seneed can do | [`help`](#help) | No |

**A good order for a new project:** `init` → approve the rules with `config` → write your business rules in
`.seneed/context/business.md` → then `review`, `docs`, `api`, `ui` or `plan`, whenever you need them.

## What each skill needs first

| Skill | Must have | Better results with |
|---|---|---|
| `init` | A Flutter, Android or iOS project | git |
| `config` | `init` | |
| `scan`, `sync` | A Flutter, Android or iOS project | `init` |
| `review` | git, and changes to review | Approved rules, and your business rules |
| `docs` | A Flutter, Android or iOS project | `init`, and your business rules |
| `api` | A Flutter, Android or iOS project | For comparing: the backend's OpenAPI, Swagger or Postman file |
| `ui` | A Flutter, Android or iOS project | |
| `plan` | Your feature in a few words | Approved rules, your business rules, and requirement or design files |
| `help` | Nothing | |

You don't need to run `scan` before the others: each skill reads the project again by itself when it
changed. Run every skill from the main folder of your project.

### Backend and web projects

Seneed's own analysis covers Flutter, Android and iOS. In a backend or web project:

- **`plan` works.** Your AI agent reads that code itself, and Seneed checks the steps, the approval and the
  files in the tasks.
- **The other skills don't work there yet**, unless you [add your technology](create-a-pack.md).
- **Mobile and backend together:** open the folder that contains both, so one plan covers both. If they are
  in separate places, give the agent the backend's folder, or attach its API file.

---

## init

**Sets up Seneed in your project.** It finds your technologies, libraries, features, architecture and naming
style, and proposes rules for you to check.

- **Needs first:** nothing.
- **Type:** `/seneed:init`, or *"Set up Seneed in this project"*.
- **You get:** a `.seneed/` folder with `standards.yaml` (proposed rules), `config.yaml` (settings) and
  `context/` (a place for your business rules).
- **Then:** read `standards.yaml`, correct it, and approve it with [`config`](#config). Until then, reviews
  use only Seneed's default rules.

| Example | What it does |
|---|---|
| `/seneed:init --dry-run` | Shows what it would do, without writing files |

## config

**Shows and changes settings, and approves your rules.**

- **Needs first:** `init`.
- **Type:** `/seneed:config`, or *"Show the Seneed settings"*.

| Example | What it does |
|---|---|
| `/seneed:config approve` | Approves the rules in `standards.yaml`. Only a person should decide this |
| `/seneed:config list` | Shows every setting, its value and the allowed values |
| `/seneed:config save plans in planning/features` | Changes a setting in your own words |
| `/seneed:config set git.base_branch develop` | Changes a setting by its exact name |
| `/seneed:config reset output.docs` | Restores the default |
| `/seneed:config validate` | Checks the files after you edit them by hand |
| `/seneed:config baseline` | Records today's problems, so reviews show only new ones |

## scan

**Reads the whole project again** and lists its technologies, features and files.

- **Needs first:** a supported project.
- **Type:** `/seneed:scan`, or *"Scan this project with Seneed"*.
- **You get:** a short summary. The details are in `.seneed/index/`.
- **Use it when** you want to see how Seneed understands your project.

## sync

**Reads only what changed** since the last time. Faster than `scan`.

- **Type:** `/seneed:sync`, or *"Update Seneed's project index"*.
- **Use it when** you join a project that already uses Seneed, or a review says the index is stale.

## review

**Finds problems in your code**: naming, architecture, security, performance, API use, business rules and
missing tests. It never changes your code.

- **Needs first:** git. Approve your rules for the best result. For pull requests, also the
  [GitHub CLI](https://cli.github.com).
- **Type:** `/seneed:review`, or *"Review my changes with Seneed"*.
- **You get:** each problem with its file, line, severity and how to fix it.

| Example | What it reviews |
|---|---|
| `/seneed:review` | Your changes that are not committed |
| `/seneed:review pr 125` | A pull request |
| `/seneed:review branch develop` | Your branch compared with `develop` |
| `/seneed:review feature orders` | One feature |
| `/seneed:review all` | The whole project |
| `/seneed:review pr 125 security` | Only security. Also: `style`, `architecture`, `business`, `performance`, `api`, `tests` |

## docs

**Writes documentation from your code, and keeps it up to date.** Your edits are kept.

- **Needs first:** a supported project. Seneed never invents business rules: write them in
  `.seneed/context/business.md` if you want them in the documents.
- **Type:** `/seneed:docs all`, or *"Write the project documentation with Seneed"*.
- **You get:** Markdown files in `docs/`, or [where you say](settings.md#choose-where-files-are-saved).

| Example | What it writes |
|---|---|
| `/seneed:docs dev` | Setup, structure, architecture and standards, for developers |
| `/seneed:docs tech` | Architecture, data flow and integrations |
| `/seneed:docs business` | Features, roles and workflows |
| `/seneed:docs onboarding` | A guide for new team members |
| `/seneed:docs feature orders` | One feature |
| `/seneed:docs update` | Refreshes the documents after your code changed |

## api

**Finds the API calls in your app, documents them, and shows what a new backend version breaks.** It never
sends requests to your API.

- **Needs first:** an app that calls an API. To compare versions, import the backend's file.
- **Type:** `/seneed:api swagger`, or *"Create a Swagger page for this app with Seneed"*.
- **You get:** files in `docs/api/`. Reports of comparisons are in `.seneed/reports/api/`.

| Example | What it does |
|---|---|
| `/seneed:api scan` | Lists the endpoints that your app calls |
| `/seneed:api swagger` | Creates a Swagger page |
| `/seneed:api postman` | Creates Postman files |
| `/seneed:api openapi` | Creates only the OpenAPI file |
| `/seneed:api import v1.yaml --as baseline` | Saves the backend version you use today |
| `/seneed:api import v2.yaml --as new_version` | Saves the new version |
| `/seneed:api breaking` | Shows what will break |
| `/seneed:api impact` | Shows which of your files to change |
| `/seneed:api changelog` | Writes a "What's new" page |

More in the [API guide](api-guide.md).

## ui

**Collects the colors, fonts, text styles, spacing, themes, icons and images of your app, and every
screen.** It reads the code. It does not run the app or take screenshots.

- **Needs first:** a supported project. In Android and iOS, [most common patterns are read](engineering-packs.md#native-android-and-ios-in-detail).
- **Type:** `/seneed:ui report`, or *"Extract the UI of this app with Seneed"*.
- **You get:** an answer in the chat. `report` also writes files in `docs/ui/`: a design guide, a list of
  screens with a map, `design-tokens.json` for design tools, and a page to open in your browser.

| Example | What it does |
|---|---|
| `/seneed:ui scan` | Colors, fonts, styles, and problems such as two colors that are almost the same |
| `/seneed:ui screens` | Every screen, its route and the screens it opens |
| `/seneed:ui screen OrderListPage` | Everything about one screen |
| `/seneed:ui report save it in design` | Writes the files in `design/` |

## plan

**Prepares a new feature before you write code.** It writes the plan, not the code.

- **Needs first:** your idea, in a few words. Add files if you have them: requirements, designs or API
  documents. With approved rules, the plan also follows your team's names and folders.
- **Type:** `/seneed:plan new "cancel order", use docs/requirements.pdf`, or *"Plan this feature with
  Seneed: ..."*.

What happens:

1. **It understands the whole project first.** Seneed lists the features, screens and API calls. Your agent
   then reads the related code, and every part that Seneed can't analyse, such as the backend. It shows you a
   short summary to correct. Seneed doesn't accept the plan without this step, and checks that the files it
   names exist.
2. **It asks you** about what is missing: users, scope, business rules, screens, API, errors, security,
   release and acceptance criteria. It doesn't guess: you must confirm every assumption.
3. **You read the full details.** Approve them, or say what to change. Each change makes a new version.
4. **It writes the final plan:** tasks in order, the files to create or change, the tests, and when each task
   is done. For mobile and backend together, each task says which part it belongs to.

- **You get:** `details.md` and `plan.md` in `docs/plans/<feature>/`, or where you say.

| Example | What it does |
|---|---|
| `/seneed:plan new "cancel order"` | Starts a plan |
| `/seneed:plan resume cancel-order` | Continues later |
| `/seneed:plan changes cancel-order "make the reason optional"` | Asks for a change |
| `/seneed:plan approve cancel-order` | Approves the details. Only you can decide this |
| `/seneed:plan list` | Shows every plan and its state |

**To build the feature:** when the plan is ready, ask your agent *"Execute docs/plans/cancel-order/plan.md, one
task at a time"*. Then check the result with `/seneed:review`.

## help

**Shows the commands and what Seneed supports.**

- **Type:** `/seneed:help`, or `/seneed:help review` for one skill.

---

**How to type commands in your agent:** see [how to type commands](setup.md#how-to-type-commands).
**Every option:** see the [command reference](commands.md).

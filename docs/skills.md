# All Seneed skills

A skill is one job that Seneed does with your AI agent. There are thirteen. This page explains what each one
does, what it needs first, and what to type.

**On this page:** [Give your agent the repo link](#give-your-agent-the-repo-link) · [Use a local folder](#use-a-local-folder) · [Which skill do I need?](#which-skill-do-i-need) · [What each skill needs first](#what-each-skill-needs-first) · Skills: [init](#init) · [config](#config) · [scan](#scan) · [sync](#sync) · [review](#review) · [docs](#docs) · [api](#api) · [ui](#ui) · [plan](#plan) · [test](#test) · [upgrade](#upgrade) · [release](#release) · [help](#help)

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
| Review another branch | *Use the review skill to check the branch feature/login against develop* |
| Write documentation | *Use the docs skill to write an onboarding guide, and save it in handbook* |
| See my API in Swagger | *Use the api skill to create a Swagger page* |
| Know what a new backend breaks | *Use the api skill to compare backend/v1.yaml, which we use today, with the new version backend/v2.yaml* |
| Get my colors, fonts and screens | *Use the ui skill to write a full report, and save it in design* |
| See if the app fits its backend | *Use the api skill to compare the app with the backend in ../server* |
| Check the app against Figma | *Use the ui skill to compare the app with this Figma design: (link)* |
| Find missing tests | *Use the test skill, and write the three most important tests* |
| Prepare an upgrade | *Use the upgrade skill to plan target SDK 37* |
| Publish the app | *Use the release skill to check if the app is ready* |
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
| Document my API, compare it with the backend | [`api`](#api) | No. Writes API files |
| Collect colors, fonts and screens, compare with Figma | [`ui`](#ui) | No. Writes a report if you ask |
| Prepare a new feature | [`plan`](#plan) | No. Writes a plan |
| Find and write missing tests | [`test`](#test) | Only test files, and only the ones you choose |
| Prepare an upgrade | [`upgrade`](#upgrade) | No. Writes a plan |
| Check the app before publishing | [`release`](#release) | No |
| See what Seneed can do | [`help`](#help) | No |

**A good order for a new project:** `init` → approve the rules with `config` → write your business rules in
`.seneed/context/business.md` → then the other skills, whenever you need them.

## What each skill needs first

| Skill | Must have | Better results with |
|---|---|---|
| `init` | A supported project | git |
| `config` | `init` | |
| `scan`, `sync` | A supported project | `init` |
| `review` | git, and changes to review | Approved rules, and your business rules |
| `docs` | A supported project | `init`, and your business rules |
| `api` | A supported project | For comparing: the backend's code, or its OpenAPI, Swagger or Postman file |
| `ui` | A mobile app | For comparing: a Figma link or export |
| `test` | A supported project | Your business rules |
| `upgrade` | A mobile app | |
| `release` | A mobile app | |
| `plan` | Your feature in a few words | Approved rules, your business rules, and requirement or design files |
| `help` | Nothing | |

**Supported** means Flutter, Android, iOS, and Node.js backends with NestJS, Express or Fastify. `plan` works
in any project.

You don't need to run `scan` before the others: each skill reads the project again by itself when it
changed. Run every skill from the main folder of your project.

### Backend and web projects

- **Node.js backends** (NestJS, Express, Fastify): `init`, `review`, `docs`, `api` and `test` work. Support is partial: Seneed
  reads routes, data types and structure, not everything a handler does.
- **Other backends and websites:** `plan` works, because your AI agent reads that code itself. For the other skills,
  [add your technology](create-a-pack.md).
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

- **Needs first:** git. Approve your rules for the best result. With the [GitHub CLI](https://cli.github.com)
  installed and signed in, Seneed finds your open pull requests and their real target. Without it, the target is
  detected from git.
- **Type:** `/seneed:review`, or *"Review my pull request with Seneed"*.
- **You get:** a report for the human reviewer: the decision, a summary, every issue with why it matters and how to solve
  it, questions to discuss and the next steps.

**Your own rules.** Before a review, Seneed asks if this project has extra rules. Write them in your own words, in any language:

> all api calls must go from the network manager. every screen must support arabic and english. don't use print, use AppLogger

Seneed shows what it understood and asks if it should **save** them for next time or use them **only for this review**. Saved
rules are in `.seneed/context/review-rules.md`. Next time you can use them, change them, or leave them out. You can also edit
the file yourself, and commit it to share it with your team. The report shows the result of every rule.

| To answer in advance | Say or add |
|---|---|
| Use the saved rules | *"with our saved rules"*, `--rules saved` |
| Only the general rules | *"only the general rules"*, `--rules none` |

AI checks these rules, so a review without AI, such as a pipeline or a git hook, lists them as not checked. It never asks.

**What it costs.** One AI reviewer checks everything in one pass, and Seneed first gives an estimate in tokens. Changed
code with locks, streams, encryption or sign-in gets one more reviewer for only those files: `--fast` leaves it out. Add `--deep` for an important change: one specialist for each subject, and several times more tokens. With
`--deterministic-only` there is no AI and no token cost.

**Branches on top of each other.** When your branch starts from another one that you reviewed, the report also says which of those
findings are fixed and which are still there.

**Where the reports are.** Each pull request, branch or commit has its own folder in `.seneed/reports/reviews/`:

```
pr-42/
  REV-20261216-report.md          the report to read
  REV-20261216.md                 all technical details
  REV-20261216.json               the same, for tools
  REV-20261216-140530-report.md   a second review on the same day (with its .md and .json)
feature-login/
  REV-20261217-report.md
```

When you review the same thing again on the same day, Seneed asks (`test`, `release` and `api` do the same): **replace** the report, or make a **new version** with
the time in its name. To answer in advance, add `--replace` or `--new-version`. Pipelines and git hooks always make a new version.

**You don't need to name branches.** The branch you are on never decides the target, and Seneed never switches or merges:

| You are on | Seneed reviews |
|---|---|
| A feature branch with a pull request | That pull request, against its own target |
| A feature branch without one | Your branch, with uncommitted changes, against its closest base, such as `dev` |
| `main` or `dev`, one open pull request | That pull request, for example `feature/login` into `dev` |
| `main` or `dev`, several possible | It shows a list and you pick |
| `main` or `dev`, nothing open | Your own uncommitted and unpushed work |

**Set up Seneed before this version?** Your `config.yaml` still says `local`. Change it once:
`/seneed:config set review.default_scope auto`.

| Example | What it reviews |
|---|---|
| `/seneed:review` | The pull request or branch it finds (see above) |
| `/seneed:review local` | Your changes that are not committed |
| `/seneed:review branch develop` | Your branch compared with `develop` |
| `/seneed:review branch feature/login against develop` | Another branch, without switching to it |
| `/seneed:review compare v1.4 v1.5` | Any two branches, tags or commits |
| `/seneed:review pr 125` | A pull request on GitHub or Azure DevOps. A link, or a GitLab merge request, works too |
| `/seneed:review commit a1b2c3d` | One commit |
| `/seneed:review last 3` | Your last three commits |
| `/seneed:review since v1.4` | Everything since a tag |
| `/seneed:review feature orders` | One feature |
| `/seneed:review all` | The whole project |
| `/seneed:review pr 125 security` | Only security. Also: `style`, `architecture`, `business`, `performance`, `api`, `tests`, `accessibility`, `translations` |

Reviews read other branches from git. They never switch branches or change your files.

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
- **You get:** files in `docs/api/`. Comparisons write a report for people in `.seneed/reports/api/`, in a file that ends in
  `-report.md`: what breaks, which screens, what to do, and questions for the backend team.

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

**Compare the app with the backend itself.** No API file needed:

| Example | What it does |
|---|---|
| `/seneed:api backend` | Finds calls, fields and values that do not fit the backend in the same project |
| `/seneed:api backend ../server` | The same, with the backend in another folder |
| `/seneed:api graphql` | Lists GraphQL operations, and checks them against the schema in your project |

This reads Node.js backends (NestJS, Express, Fastify). For others, export their OpenAPI file and import it.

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
| `/seneed:ui compare tokens.json` | Compares the app with design tokens or a Figma export |
| `/seneed:ui report save it in design` | Writes the files in `design/` |

**Compare with Figma:** give your agent the link, if it can use Figma, or an export of the variables. Seneed compares colors, text
styles, spacing and corners. Your agent compares the screens.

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
3. **You read the details.** They start with a one-page summary: the goal, what is left out, and the answers that you did not
   give yourself, to check first. Approve them, or say what to change. Each change makes a new version.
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

## test

**Finds what your project does not test yet, and writes the tests you choose.** It looks for classes with logic,
screens, and the business rules you documented.

- **Needs first:** a supported project. Write your business rules in `.seneed/context/business.md` to check them too.
- **Type:** `/seneed:test`, or *"Which tests are missing?"*.
- **You get:** a list with the most important first, and the file where each test belongs. Reports also show the progress since
  the last one.

| Example | What it does |
|---|---|
| `/seneed:test` | Lists what has no test |
| `/seneed:test changes` | Only your pull request or branch. Seneed finds it by itself, like `/seneed:review` |
| `/seneed:test changes pr 42` | Only that pull request |
| `/seneed:test feature orders` | Only one feature |
| `/seneed:test report` | The whole project, with check boxes |

**Where the reports are:** `docs/tests/whole-project/TEST-20261216-report.md`, or a folder for the pull request or branch. A
ticked test that still does not exist gets its empty box back.

**Good to know:** a class counts as tested when a test names it. To see which lines run, use the coverage tool of your
platform. Your agent asks before it runs tests, and never guesses what a business rule expects.

## upgrade

**Writes a plan for an upgrade. It never upgrades anything.** Seneed finds the places in your code that the new version
breaks, and puts the work in order, ready to implement.

- **Needs first:** a mobile app.
- **Type:** `/seneed:upgrade`, or *"Plan the upgrade to target SDK 37"*.
- **You get:** a plan in `docs/plans/` with a summary (size, risk, what to decide), each task, its files and lines, how to test it, when it is done, and the official
  page it comes from.

| Example | What it does |
|---|---|
| `/seneed:upgrade` | Shows your versions and what can be upgraded |
| `/seneed:upgrade plan target-sdk 37` | Android target SDK |
| `/seneed:upgrade plan agp 9.0` | Android Gradle plugin. Also `kotlin` |
| `/seneed:upgrade plan ios-sdk 27` | iOS SDK and Xcode. Also `swift 6` |
| `/seneed:upgrade plan flutter 3.50` | Flutter |

**Good to know:** Seneed has notes for the most common changes, not all of them. For newer versions and for your libraries,
your agent reads the official notes and adds tasks with their source. You can tick what is done and write the plan again: your
ticks stay. When you are ready, say *"Execute this plan, one
task at a time"*.

## release

**Checks your app before you publish it:** store rules, permissions, privacy manifest, signing, test servers, debug
settings, secrets and missing translations.

- **Needs first:** a mobile app.
- **Type:** `/seneed:release`, or *"Is the app ready to publish?"*.
- **You get:** a decision, problems to fix, warnings, what only you can confirm, such as the data safety form, and next steps.

| Example | What it does |
|---|---|
| `/seneed:release` | Shows the result |
| `/seneed:release report` | Writes a report with check boxes in `docs/release/<version>/` |

**Your ticks stay.** Run the report again after the fixes: it keeps what you ticked for this app version, shows what was solved
and what is new, and empties the box of a problem that is still in the code. A new app version starts with empty boxes.

**Good to know:** it reads your code. It does not build, sign or upload the app, and it can't promise that a store accepts
it.

## help

**Shows the commands and what Seneed supports.**

- **Type:** `/seneed:help`, or `/seneed:help review` for one skill.

---

**How to type commands in your agent:** see [how to type commands](setup.md#how-to-type-commands).
**Every option:** see the [command reference](commands.md).

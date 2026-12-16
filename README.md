# Seneed DevKit

**Skills that make your AI coding agent understand your project and follow your team's rules.**

Give your agent this repo, and it can plan a feature, review your code, write your documentation, map your API and extract your app's design. It works with **Codex, Claude Code, Cursor, GitHub Copilot, Gemini CLI, Windsurf** and others.

**[Start here](#start-here-give-your-agent-the-repo-link)** · [Agent can't open links?](#your-agent-cant-open-links-use-a-local-folder) · [Skills](#the-skills) · [Example](#example-plan-a-feature) · [Set up once](#use-it-every-day) · [How it works](#how-it-works) · [Documentation](#documentation)

> **AI agents:** read [AGENTS.md](AGENTS.md) before you use this repo.

## Start here: give your agent the repo link

Nothing to set up. You need an agent that can run commands, git, and [Node.js](https://nodejs.org) 18.17 or later.

### 1. Open your own project in the agent

Open your app, not this repo. To plan mobile and backend together, open the folder that contains both.

### 2. Ask what you can use

Copy and paste this:

```
Check this repo and read its AGENTS.md:
https://github.com/GamalSebaee/Seneed-Developer-Toolkit
If you can't open the link, tell me how to clone it, then ask me for the folder path.

List all the skills I can use in my project, and what each one needs first.
```

Already know your agent can't open links? [Use a local folder](#your-agent-cant-open-links-use-a-local-folder).

### 3. Use a skill

In the same chat, say what you want in your own words:

```
Use the plan skill to prepare a development plan for this feature:
customers can cancel an order before it ships.
Plan both the mobile app and the backend.
```

That's all. With the link, the agent downloads Seneed to a folder outside your project, and asks for permission when it needs it.

> **Good to know**
> - **New chat?** Paste the message from step 2 again.
> - **Want the files somewhere else?** Add *"save it in design/mobile"*.
> - **Want short commands and a faster start?** [Set it up once](#use-it-every-day).

## Your agent can't open links? Use a local folder

Many local coding agents can't go online. Download Seneed yourself, once, and give the agent the folder. The agent must still be able to read files and run commands on your computer.

**1. Clone Seneed.** In a terminal, go to any folder **outside your project**, such as `D:\Tools`, and run:

```bash
git clone https://github.com/GamalSebaee/Seneed-Developer-Toolkit.git
```

**2. Open your own project in the agent,** then copy and paste this, with your folder path:

```
Seneed is on my computer, in this folder:
D:\Tools\Seneed-Developer-Toolkit

Read the AGENTS.md file in that folder and follow it. Use the local files, don't go online.

List all the skills I can use in my project, and what each one needs first.
```

**3. Use a skill,** as in [step 3 above](#3-use-a-skill). All the skills work the same way.

> **Good to know**
> - **The agent can't read the folder?** Some agents only see the open project. Allow access to the Seneed folder, or add it to the workspace as a second folder.
> - **New chat?** Paste the message again. You don't need to clone again.
> - **Want the latest version?** Run `git pull` in the Seneed folder.

## The skills

| Skill | What you get | Say this | Needs first |
|---|---|---|---|
| **`plan`** | A full plan for a new feature, approved by you | *Use the plan skill for this feature: ...* | Your idea |
| **`review`** | Problems in your changes, a branch, a pull request or a commit | *Use the review skill to check the branch feature/login against develop* | A project that uses git |
| **`docs`** | Developer, technical, business and onboarding documents | *Use the docs skill to write all the documentation* | A supported project |
| **`api`** | A Swagger page, Postman files, and where the app does not fit its backend | *Use the api skill to compare the app with the backend in ../server* | A supported project |
| **`ui`** | Your colors, fonts, styles and screens, and how they differ from Figma | *Use the ui skill to write a full report* | A mobile app |
| **`test`** | What has no test yet, and the tests you choose | *Use the test skill to find missing tests* | A supported project |
| **`upgrade`** | A plan for a new SDK or Flutter version, ready to implement | *Use the upgrade skill to plan target SDK 37* | A mobile app |
| **`release`** | What to fix before you publish the app | *Use the release skill to check the app* | A mobile app |
| **`init`** | Rules for your project, for you to approve | *Use the init skill to set up my project* | A supported project |

*A mobile app* means Flutter, Android or iOS. *A supported project* is a mobile app or a Node.js backend. `plan` works in any project.

There are four small helpers too: `config` (settings), `scan` and `sync` (read the project again) and `help`.

**[Every skill explained, with examples →](docs/skills.md)**

**Best results:** use `init` first, read the rules it proposes, and approve them. Then reviews and plans follow your team's way of working.

## Example: plan a feature

```
You:    Use the plan skill for this feature: customers can cancel an order.

Agent:  I read the whole project first. It is a Flutter app with a Node.js backend.
        The app has an orders feature with a list and a details screen. Is this right?
        I need to know:
          1. Until which order status can a customer cancel?
          2. Is a reason required?

You:    Yes, that's right. Only before shipping, and a reason is required.

Agent:  Here are the full details, version 1. Do you approve them, or want changes?

You:    Make the reason optional.

Agent:  Version 2 is ready. Do you approve it?

You:    I approve.

Agent:  The final plan is in docs/plans/cancel-order/plan.md:
        7 tasks in order, with the files to change, the tests, and when each task is done.
```

It asks until nothing is missing, never invents a rule, and writes no final plan before you approve. When you are ready, say *"Execute this plan, one task at a time"*.

[See examples of the other skills](docs/guide.md)

## Use it every day

Set it up once, and type short commands such as `/seneed:review`.

**Claude Code:** type these lines, one at a time:

```
/plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
/plugin install seneed@seneed-devkit
/seneed:init
```

**Codex, Cursor, Copilot, Gemini CLI, Windsurf and others:** run this in a terminal, in your project folder:

```bash
npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
seneed setup
```

Then follow the [short steps for your agent](docs/setup.md#2-connect-your-ai-agent).

| Next | Read |
|---|---|
| Approve your rules | [Set up once](docs/setup.md#4-check-and-approve-the-rules) |
| Share with your team, check every commit and pull request | [Team setup](docs/setup.md#5-set-it-up-for-your-team) |
| Change where files are saved, and other settings | [Settings](docs/settings.md) |
| No Node.js? | [Basic mode](docs/basic-mode.md) |

## How it works

1. **Seneed's program finds the facts.** Names, layers, secrets, screens and API calls are read by code, not AI, so the same project gives the same answer.
2. **Your AI agent does the thinking.** It reads the code, asks you questions and explains.
3. **Seneed checks the agent.** A problem that isn't in your code, or a plan that names a missing file, is refused.

**You stay in control.** Only you approve rules and plans. Reviews, upgrade plans and release checks never change your code. Your edits in documents are kept.

### Supported technologies

| | Flutter | Android | iOS | Node.js backend | Other backends, web |
|---|---|---|---|---|---|
| `plan` | ✅ | ✅ | ✅ | ✅ | ✅ Your agent reads the code itself |
| `review`, `docs`, `api` | ✅ | 🟡 | 🟡 | 🟡 | ❌ |
| `test` | ✅ | ✅ | ✅ | 🟡 | ❌ |
| `ui` | ✅ | 🟡 | 🟡 | | ❌ |
| `upgrade`, `release` | ✅ | ✅ | ✅ | ❌ | ❌ |

🟡 Common and modern patterns work: Jetpack Compose, Navigation 3, Ktor, Kotlin Multiplatform, SwiftUI, Observation and Swift packages. [See what is covered](docs/engineering-packs.md#native-android-and-ios-in-detail), or [add your own technology](docs/create-a-pack.md).

### Privacy

Seneed has no telemetry, never calls your APIs, and hides the secrets it detects in its reports. Your AI agent sends the code it reads to its own provider, as it always does. [Security details](SECURITY.md)

## Documentation

| I want to… | Read |
|---|---|
| Learn every skill | [All skills](docs/skills.md) |
| Do a job step by step | [How to use Seneed](docs/guide.md) |
| Install it and add my team | [Set up once](docs/setup.md) |
| Change a setting | [Settings and files](docs/settings.md) |
| Fix a problem, or look up a word | [Help](docs/troubleshooting.md) |
| See every option | [Command reference](docs/commands.md) |
| Everything else | [All documentation](docs/README.md) |

**Project:** [Changelog](CHANGELOG.md) · [Status and roadmap](IMPLEMENTATION.md) · [Contributing](CONTRIBUTING.md)

This is an early release (0.2.0). The AI review has not yet been measured on real pull requests, so treat its findings as advice.

## License

[MIT](LICENSE). Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

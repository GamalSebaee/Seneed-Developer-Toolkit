# Basic mode (without Node.js)

In basic mode, your AI agent does Seneed's work by itself. It follows written instructions that tell it which files to read, which rules to check and how to write the result. Nothing is installed except, in Claude Code, the plugin.

> **Basic mode is experimental.** We have not measured how many problems it finds. The AI can miss problems or give a different answer next time. Every result starts with *"Basic mode: AI only, not verified by Seneed"*.

## What works in basic mode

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
| Check pull requests on GitHub or Azure DevOps | ✅ | ✅ [Their computers have Node.js](azure-devops.md) |

You still need **git**, and the GitHub CLI if you review pull requests by number.

## 1. Start it

**Claude Code**

1. Install the plugin:
   ```
   /plugin marketplace add GamalSebaee/Seneed-Developer-Toolkit
   /plugin install seneed@seneed-devkit
   ```
2. Open your project and type `/seneed:init`.
3. Seneed sees that Node.js is missing and asks what you prefer. Choose **Continue in basic mode**. It asks only once per project.

**Codex, Cursor, Copilot, Gemini CLI, Windsurf and others**

1. Open [SENEED-BASIC.md](../plugins/seneed/modules/basic/SENEED-BASIC.md) on GitHub and click **Download raw file**.
2. In your project, create a folder named `.seneed` and put the file in it: `.seneed/SENEED-BASIC.md`.
3. Tell your agent:
   > Read .seneed/SENEED-BASIC.md and initialize Seneed for this project
4. It asks whether to install Node.js or continue. Choose **Continue in basic mode**.
5. It offers to add a few lines to `AGENTS.md`. Say yes, so that later you can simply say "Seneed" without naming the file.

## 2. Check and approve the rules

The agent counts how your files are named and organized, then writes the rules it found to `.seneed/standards.yaml`.

1. Open that file and correct anything that is wrong. [The setup guide](setup.md#4-check-and-approve-the-rules) shows an example.
2. Approve it. In Claude Code, type `/seneed:config approve`. In other agents, say *"Approve the Seneed standards"*.

## 3. Review your code

| Claude Code | Other agents | Reviews |
|---|---|---|
| `/seneed:review` | *"Review my changes with Seneed"* | Your pull request or branch against its target, or what you have not committed |
| `/seneed:review branch develop` | *"Review my branch against develop with Seneed"* | Your branch |
| `/seneed:review pr 125` | *"Review pull request 125 with Seneed"* | A pull request |
| `/seneed:review feature orders` | *"Review the orders feature with Seneed"* | One feature |
| `/seneed:review style` | *"Check only naming and structure with Seneed"* | Names, folders and structure |

**Keep each review small.** Without Seneed's program, the AI finds more and uses fewer tokens when you ask for one thing: one
feature, one folder, or one subject such as *"Check only security in my changes with Seneed"*.

The agent then:

1. finds the files you changed;
2. checks each file against each rule: names, folders, layers, secrets and broken files;
3. looks for deeper problems in architecture, security, performance and business rules;
4. looks up every problem in your code again, and removes any it can't find;
5. saves a report in `.seneed/reports/reviews/<pull request or branch>/`, in a file whose name starts with `BASIC-`.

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

## 4. Write documentation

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

## 5. Switch to full mode later

1. Install [Node.js](https://nodejs.org) (choose LTS).
2. **Claude Code:** restart it. Seneed now uses full mode by itself.
   **Other agents:** run these in a terminal in your project folder, then restart the agent:
   ```bash
   npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
   seneed setup
   ```

Your settings, rules and approval stay as they are. Full mode doesn't overwrite documents written in basic mode. To get the full version of one, delete it and run `/seneed:docs` again.

## When only some of your team has Node.js

Someone who has it runs this in the project folder:

```bash
seneed setup basic
```

Then commit `AGENTS.md` and the `.seneed` folder. Agents use full mode where Node.js is installed, and basic mode where it isn't. Claude Code users don't need this: the plugin handles it.

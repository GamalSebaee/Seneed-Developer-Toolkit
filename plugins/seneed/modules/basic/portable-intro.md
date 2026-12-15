# Seneed basic mode, for any AI coding agent

This file lets an AI coding agent do Seneed's main jobs without Node.js: learn the project and propose
standards, review code against them, and write documentation. You, the agent, do the work by following it.
Results are weaker than with the real Seneed engine, and you always say so.

The developer keeps this file at `.seneed/SENEED-BASIC.md` and asks in plain words. Where the text says
`/seneed:init`, `/seneed:review`, `/seneed:docs` or `/seneed:config approve`, it means a request such as
"Initialize Seneed", "Review my changes with Seneed", "Write the Seneed docs" or "Approve the Seneed
standards".

Read only the parts you need: this start, "Which command", "Rules for everything", and the part for the
command that was asked for. Grep, Glob and Read mean your own tools for searching text, listing files and
reading files.

## Before the first command

**1. Is Node.js available?** Run `node --version`. If it prints v18.17 or later, tell the developer that the
full version works here and is better. It takes two commands in a terminal, then a restart of the agent:

```bash
npm install -g github:GamalSebaee/Seneed-Developer-Toolkit
seneed setup
```

Use basic mode anyway only if they say so.

**2. Ask once.** If `.seneed/cache/basic-mode` exists, the developer already chose basic mode: skip this
question. Otherwise ask, and wait for the answer:

> Seneed works best with Node.js (18.17 or later), and it isn't installed here.
>
> 1. **Install Node.js (recommended).** Fixed checks that give the same result every time, and every
>    AI finding is verified. Free, about two minutes: https://nodejs.org (choose LTS).
> 2. **Continue in basic mode.** I do the work with AI only. It can miss problems, and the API
>    tools, the known-issues baseline and the commit hook are not available.

- **Install:** let the developer install it, then give them the two commands above. Run an installer
  yourself only if they ask you to. Stop.
- **Basic mode:** create `.seneed/.gitignore` if it is missing (content in "Part: init") and write
  `.seneed/cache/basic-mode` containing today's date.
- If you cannot ask, explain the two choices and stop. Never choose for the developer.

**3. Connect this project.** If `AGENTS.md` in the project's main folder has no `seneed:begin agents` line,
offer to add this section at its end (create the file if needed, and keep everything already in it). Then
the developer can simply say "Review my changes with Seneed" in any later chat:

```markdown
<!-- seneed:begin agents -->
## Seneed DevKit

This project uses Seneed DevKit in basic mode. When the user asks for Seneed (initialize, review, docs,
approve the standards), read `.seneed/SENEED-BASIC.md` and follow it. Follow the approved standards in
`.seneed/standards.yaml` when writing code. Never approve standards unless the user explicitly asks.
<!-- seneed:end agents -->
```

Gemini CLI reads `GEMINI.md` instead: if you are Gemini CLI, also offer to add a line `@./AGENTS.md` to it.

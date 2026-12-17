# Help: problems and words

**On this page:** [Common problems](#common-problems) · [Words Seneed uses](#words-seneed-uses)

## Common problems

| Problem | What to do |
|---|---|
| Claude Code doesn't know `/seneed:` commands | Type `/plugin` and check that `seneed` is installed and enabled |
| Your agent can't open the repo link | Clone the repo and give the agent [the local folder](skills.md#use-a-local-folder) |
| Your agent can't read the Seneed folder | Allow access to it in your agent, or add it to the workspace as a second folder |
| Your agent doesn't see Seneed | Restart it, then ask it to *"run seneed_help"*. If that fails, run `seneed doctor` in a terminal |
| `seneed` is not recognized in the terminal | [Install it](setup.md#1-install-seneed) and open a new terminal |
| `node: command not found` | Install [Node.js](https://nodejs.org) 18.17 or later, then restart your agent |
| Seneed says "Basic mode" but you installed Node.js | Restart your agent. If it isn't Claude Code, also run `seneed setup` ([details](basic-mode.md#5-switch-to-full-mode-later)) |
| The review ignores your rules, or says they are proposed | Read `.seneed/standards.yaml`, then approve it: `/seneed:config approve` |
| "GitHub CLI (gh) is not installed" | Install it and run `gh auth login`, or use `/seneed:review branch develop` |
| "Base branch was not found" | Run `git fetch origin develop`, with your branch name, or [set your main branch](settings.md#change-a-setting) |
| "Project index is stale" or "Unknown feature" | Type `/seneed:sync`, then try again |
| `dart analyze` was skipped | Run `flutter pub get` |

## More problems

| Problem | What to do |
|---|---|
| Status `partially_completed` | Some checks failed, some files were left out, or the AI part did not finish. The report says which, and why. A linter that did not run is only a note |
| Pack errors in `/seneed:help` | `/seneed:config validate` shows the file and the field to correct |
| Internal error | Run the command in a terminal with `SENEED_DEBUG=1` to see the details. Logs are in `.seneed/cache/executions/` |

Something else? [Open an issue](https://github.com/GamalSebaee/Seneed-Developer-Toolkit/issues).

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

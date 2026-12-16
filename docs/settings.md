# Settings and files

The settings people change most. Every setting is in the [configuration reference](configuration.md).

**On this page:** [Choose where files are saved](#choose-where-files-are-saved) · [Change a setting](#change-a-setting) · [Useful settings](#useful-settings) · [Turn off a rule](#turn-off-a-rule-or-allow-an-exception) · [The .seneed folder](#the-seneed-folder)

## Choose where files are saved

Seneed saves files in the folders from your settings, without asking. To use another place, say so in your own words:

| You write | Saved in |
|---|---|
| `/seneed:ui report` | `docs/ui`, the default |
| `/seneed:ui report save it in design/mobile` | `design/mobile`, this time only |
| `/seneed:plan new "cancel order", put it in plans/sprint-5` | `plans/sprint-5/cancel-order` |
| `/seneed:docs dev always save in documentation` | `documentation`, from now on |

This works for `docs`, `api`, `ui`, `plan`, `test`, `upgrade` and `release`. `/seneed:docs update` and a plan you continue later use the place you chose before.

Seneed asks first if the place is outside your project, or if it would replace a file it didn't write.

In a terminal, add `--output design/mobile`, and `--save-default` to keep it.

## Change a setting

Use the way you like:

| | Example |
|---|---|
| **In your own words** | `/seneed:config save plans in planning/features` |
| **With the exact name** | `/seneed:config set output.plans planning/features` |
| **By hand** | Edit `.seneed/config.yaml`, then type `/seneed:config validate` |

`/seneed:config list` shows every setting with its value, default and allowed values. `/seneed:config reset output.plans` restores a default. A wrong value is refused, and your comments in the file are kept.

## Useful settings

| Setting | What it does | Example |
|---|---|---|
| `output.docs`, `output.api`, `output.ui`, `output.plans`, `output.tests`, `output.release` | Folders where files are saved | `docs/ui` |
| `git.base_branch` | Your main branch | `develop` |
| `review.default_scope` | What `/seneed:review` reviews when you add nothing: `auto` (finds the pull request or branch and its target), `local` (not committed), `staged` or `branch` | `auto` |
| `review.minimum_severity` | Leaves out less important problems | `medium` |
| `review.ignore` | Files to skip | `["**/*.g.dart", "build/**"]` |
| `review.checks.performance` | Turns one kind of check on or off | `false` |
| `review.max_files` | The most files in one review | `800` |
| `api.environments` | Servers to choose from in Swagger and Postman | [Example](configuration.md#configyaml) |

## Turn off a rule, or allow an exception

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

Security rules for secrets can't be turned off. [All settings](configuration.md)

## The `.seneed` folder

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

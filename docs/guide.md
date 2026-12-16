# How to use Seneed

Each part of this page is one job, with real examples. These pages use the Claude Code form, `/seneed:review`. In another agent, see [how to type commands](setup.md#how-to-type-commands).

**On this page:** [Review code](#review-your-code) · [Write documentation](#write-documentation) · [Document your API](#document-your-api) · [Handle a new backend version](#handle-a-new-backend-version) · [Extract the UI](#extract-your-apps-ui) · [Plan a feature](#plan-a-new-feature) · [All commands](#all-commands)

**Before you start:** [set up your project](setup.md). For what each skill needs, see [all skills](skills.md#what-each-skill-needs-first).

## Review your code

**1. Change some code, then type:**

```
/seneed:review
```

**2. Read the result.** Here someone renamed a screen and used a data source directly in a BLoC:

```
Review feature-login.REV-20261215: changes required
Files reviewed 2/2 | critical 0 high 2 medium 2 low 0 info 0 | introduced 4, pre-existing 0
  FIND-001 HIGH     .../pages/CustomerListScreen.dart    Inconsistent rename
  FIND-002 HIGH     .../bloc/order_bloc.dart:1           Forbidden dependency: presentation → data_sources
  FIND-003 MEDIUM   .../pages/CustomerListScreen.dart    File naming convention violation
  FIND-004 MEDIUM   .../pages/CustomerListScreen.dart:3  Missing required "_page.dart" suffix for a screen
Report to read: .seneed/reports/reviews/feature-login/REV-20261215-report.md
Full details: .seneed/reports/reviews/feature-login/REV-20261215.md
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
| `/seneed:review` | Your pull request or branch against its target, found by itself |
| `/seneed:review local` | Everything you changed and have not committed |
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

## Write documentation

```
/seneed:docs all
```

Seneed writes these files in your `docs` folder, or [where you say](settings.md#choose-where-files-are-saved):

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

## Document your API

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

To choose between development, staging and production servers, [add your environments](configuration.md#configyaml).

## Handle a new backend version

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

The [API guide](api-guide.md) explains every option.

## Extract your app's UI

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

## Plan a new feature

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

## All commands

| Command | What it does |
|---|---|
| `/seneed:init` | Set up Seneed in a project |
| `/seneed:config` | Show the current settings and rules |
| `/seneed:config approve` | Approve the rules |
| `/seneed:config baseline` | Hide today's known problems |
| `/seneed:config list` | See every setting ([change one](settings.md#change-a-setting)) |
| `/seneed:config set git.base_branch develop` | Change one setting |
| `/seneed:config validate` | Check your settings files for mistakes |
| `/seneed:review` | Review code ([options](#review-your-code)) |
| `/seneed:docs` | Write documentation ([options](#write-documentation)) |
| `/seneed:api` | Document and compare APIs ([options](#document-your-api)) |
| `/seneed:ui` | Colors, fonts, styles and screens ([options](#extract-your-apps-ui)) |
| `/seneed:plan` | Prepare a new feature ([options](#plan-a-new-feature)) |
| `/seneed:scan`, `/seneed:sync` | Read the project again. Use `sync` if a review says the project index is stale |
| `/seneed:help` | Show help, also for one command: `/seneed:help review` |

Every command also works in a terminal: `/seneed:review pr 125` becomes `seneed review pr 125`. [Full reference](commands.md)

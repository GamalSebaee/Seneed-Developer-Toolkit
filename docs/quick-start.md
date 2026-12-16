# Quick start

This walkthrough uses the sample app in [examples/flutter/orders_app](../examples/flutter/orders_app).
It works the same way in your own project.

## 1. Initialize

```
/seneed:init
```

Seneed detects:

- the Flutter app at the root, with `android/` and `ios/` as **embedded hosts** (not three apps),
- libraries (bloc, get_it, dio, go_router...), Clean Architecture with feature-first folders,
- features (`orders`, `customers`),
- naming conventions measured in the code: snake_case files, `_page.dart` for screens,
  `_repository.dart` for repositories...

It writes `.seneed/config.yaml` and a **proposed** `.seneed/standards.yaml`. Every value carries
provenance: `detected` (measured), `inferred` (proposed from the pattern, for example forbidding
`_screen.dart` because the code uses `_page.dart`), or `default`.

## 2. Review and approve the standards

Open `.seneed/standards.yaml`, correct anything that is not how your team works, then:

```
/seneed:config approve
```

Until you approve, reviews apply only toolkit and pack defaults and say so in their limitations,
with the checks that could not run.
Commit `.seneed/config.yaml`, `.seneed/standards.yaml` and `.seneed/context/`.

## 3. Review changes

Rename `customer_list_page.dart` to `CustomerListScreen.dart`, then:

```
/seneed:review
```

The deterministic phase reports the file naming violation, the missing `_page.dart` suffix and
the inconsistent rename, with evidence and a suggested fix. The AI phase (architecture, security,
performance, Flutter specialists) runs next. Its findings are validated against the code, then
merged into the same reports in `.seneed/reports/reviews/`, in a folder for each pull request or branch. Read the file that ends in
`-report.md`: it has the decision, every issue with its solution, and the next steps. The other `.md` and the `.json` have
all the details.

## 4. Pull requests and branches

```
/seneed:review
/seneed:review pr 125
/seneed:review branch develop
```

Without a name, Seneed finds the pull request or branch and its target by itself, whatever branch you are on.

They read the reviewed code straight from git objects: your branch and working tree are never
touched. Standards come from the base revision, so a PR cannot relax the rules it is checked
against. Changes to `.seneed/standards.yaml` inside a PR are listed separately for human approval.

## 5. Keep knowledge fresh

```
/seneed:sync
```

Document business rules in `.seneed/context/business.md` so `/seneed:review business` can check
changes against them. Seneed never invents business rules.

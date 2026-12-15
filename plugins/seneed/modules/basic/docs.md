# Basic mode: docs

You write the documents yourself. The output folder is the one the developer names, or
`output.docs` in `.seneed/config.yaml` (`documentation.output` in older files), or `docs`.

| Operation | Files |
|---|---|
| `dev` | `developer/overview.md`, `setup.md`, `architecture.md`, `structure.md`, `standards.md`, `new-feature.md` |
| `tech` | `technical/architecture.md`, `data-flow.md`, `integrations.md` |
| `business` | `business/overview.md`, `features.md`, `roles.md`, `workflows/<feature>.md` |
| `onboarding` | `onboarding/guide.md` |
| `feature <name>` | `features/<name>.md`: components, screens, data flow, APIs, tests |
| `all` | all of these, for every feature |
| `update` | refresh the documents that basic mode wrote earlier |

No operation: show this table and ask which one to run. An unknown feature: list the known ones and stop.

## Writing a new document

1. Read the sources before you write: dependency files, entry point, folder tree, the feature's files,
   and `.seneed/standards.yaml` and `.seneed/context/`.
2. Put this comment on the first line, with today's date:

   ```markdown
   <!-- Written by Seneed basic mode on 2026-01-31. To replace it with a full-mode document, delete this file and run /seneed:docs again. -->
   ```

   Do not write `seneed:doc`, `seneed:begin` or `seneed:end` markers: they belong to full mode.
3. Second, the visible label: `> Basic mode: AI only, not verified by Seneed.`
4. Cite the file behind each fact, as `path` or `path:line`. Use mermaid for diagrams. Write commands
   only if the project really has them.
5. In business documents, label every statement **Approved** (written in `.seneed/context/`),
   **Observed** (seen in code, with the file), **Inferred** or **Unknown**. Never present what the code
   does as a business requirement.
6. Never copy a secret into a document.

## Documents that already exist

- **Without the comment above:** a person or full mode wrote it. Leave it alone and list it as skipped.
- **With the comment, and the operation is `update`:** someone may have edited it since. Change only
  statements that the code now contradicts, and add what is new. Keep everything else word for word,
  including text you would phrase differently. List each change you made.
- **With the comment, and another operation:** leave it alone and suggest `/seneed:docs update`.
- `--force` replaces documents that have the comment. Never add it yourself, and never replace the others.

## Check before you finish

For each document, confirm with Glob that every file path you cited exists. Correct or remove what does not.

## Answer

Start with the basic-mode label. List the files written, changed and skipped, and for `update` the
features that have no document yet. Do not paste the documents.

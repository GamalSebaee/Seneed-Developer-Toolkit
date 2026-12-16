# Planning an upgrade

The result is a plan that is ready to implement. **Do not change the project**: no version, no code, no dependency.
Implementing the plan is a separate request from the developer.

1. Run `upgrade check` and show the versions, and the store rule if there is one. If the developer did not name a
   target, recommend one and ask.
2. Run `upgrade plan <target> [version]`. It writes the plan and returns the tasks.
3. **Complete the plan** when one of these is true:
   - `needs_research` is true: read the official notes at `reference` for the versions Seneed has no notes for. If
     you cannot go online, say so and leave the note in the plan.
   - The project uses libraries that must change too: read their own release notes.
   - A place in the plan looks wrong: open the file. Tell the developer about a false match instead of hiding it.

   For each extra change that affects this project, write one task. It names real files, and its `description` has the
   link of the official page. Never write a task from memory. Save the tasks as JSON and run the same command again
   with `--input <file>`:

   ```json
   {
     "tasks": [
       {
         "id": "update-hilt",
         "title": "Update Hilt",
         "description": "What to do and why. Source: https://...",
         "files": [{ "path": "gradle/libs.versions.toml", "action": "modify" }],
         "depends_on": ["prepare"],
         "tests": ["What to test"],
         "done_when": ["The check that shows it is finished"]
       }
     ],
     "risks": ["Anything that may stop the upgrade"]
   }
   ```

   Without `depends_on`, a task comes after the version change.
4. Show the developer: from and to, the size and risk from the summary, what they must decide first, how many places change, the order of the tasks, what only a person can check, and
   where the plan is. Say clearly that nothing was changed. They can start with *"Execute this plan, one task at a
   time"*.

# The team's own review rules (internal)

Follow this when a review answers with `status: "choice_needed"` and `kind: "team_rules"`. It means that Seneed asks, before
the review, if this project has its own rules. They are checked next to the general rules.

1. **Ask.** Show `message` and the `options` as a short numbered list, or with your question tool, in the developer's language.
   With saved rules, also show them (`saved_rules`). Never answer for the developer. Skip the question only when they already
   answered it in their request, for example "with our saved rules", "only the general rules", or with the rules themselves.

2. **They use the general rules, the saved rules, or no saved rules:** run the review again with the `arguments` of that
   option. You are done here.

3. **They write rules, or say what to add or change** (the option with `needs_rules`). Let them write freely, in any language.
   Their message can have one rule or many. Then:
   - Split it into separate rules, each in one clear sentence that can be checked in code. Keep their meaning, and keep names
     such as `NetworkManager` exactly. Never add a rule that they did not ask for.
   - Ask about a rule that nobody could check, such as "the code must be clean": what would they reject in a review?
   - When there are saved rules, start from the file at `rules_file`. Keep every rule and number that they did not mention.
   - Importance: use what they say. Otherwise choose `high` for crashes, data and security, `medium` for the rest, and say so.

4. **Show what you understood**, as a short numbered list with the importance. For saved rules, show only what is new, changed or
   removed. Ask in the same message, unless they already said it:
   1. Save for next time
   2. Only this review

   Wait for the answer. If they correct something, show the list again.

5. **Write the draft** to `draft_file` with your file tool. Write all rules that this review must use, also the saved ones:

   ```markdown
   ## TEAM-001: API calls go only through NetworkManager

   - Importance: high
   - Applies to: all Swift files

   ## No text is written directly in a screen

   - Importance: medium
   - Applies to: screens

   Texts come from Localizable.strings, in Arabic and in English.
   ```

   A new rule has no number: Seneed adds it. The reason or an example can follow, but keep it short, because every review
   reads it.

6. **Run the review again** with the `arguments` of that option. Add `--save-rules` only when they chose to save. Seneed checks the
   draft, saves it as `.seneed/context/review-rules.md`, and says in `team_rules.changes` what was added, changed and removed.
   If it refuses, correct the draft.

7. **After the review**, show `team_rules.rules` as a small table: the rule and its `result`. When the rules were saved for the
   first time, say once that committing `.seneed/context/review-rules.md` shares them with the team.

With MCP tools, steps 5 and 6 are one call: `seneed_review` again with the same arguments and `rules_text` (the draft), and
`save_rules: true` to save. For the other answers use `rules: "saved"` or `rules: "none"`.

**Changing the saved rules without a review:** edit `.seneed/context/review-rules.md` in the same format, show the change first, and
do not start a review.

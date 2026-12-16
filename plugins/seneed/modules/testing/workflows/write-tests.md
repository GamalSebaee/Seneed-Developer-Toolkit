# Writing the missing tests

Follow this after the developer chose what to test. `$SENEED` is the Seneed command line; with MCP tools, use
`seneed_test` instead.

1. **Agree on the list.** Show the gaps, high priority first, and ask which ones to write. Suggest up to five to
   begin with. Do not write tests before they chose.
2. **Read before you write**, for each class:
   - the class itself and what it depends on,
   - two or three existing tests of the same kind: copy their style, names, helpers and mocks,
   - the business rules in `.seneed/context/`.
   No tests exist yet? Use the libraries in `frameworks`. If one is missing, say which dependency is needed and ask.
3. **Write each test in `suggested_file`**, or where similar tests of the project are.
   - One behaviour per test, and a name that says what must happen.
   - Cover `cases` and `not_mentioned`, but only what the class really does.
   - For a business rule, write its id in the test name or in a comment, for example `ORD-001`. That is how Seneed and
     your team find it again.
   - No real network, clock, random values or waiting for a fixed time.
4. **Never invent the expected result.** It comes from a documented rule, the developer, or behaviour that is clearly
   intended. If the code and a rule disagree, or you are not sure, stop and ask: a test that locks in a bug is worse
   than no test.
5. **Change test files only.** If a class cannot be tested without changing it, explain why and ask first.
6. **Running tests executes project code.** Ask before you run them, and run only the new ones first. Say plainly which
   tests pass, fail, or were not run. Never weaken or delete a test to make it pass.
7. Run `$SENEED test scan --json` again and report what is covered now, what is still open, and any bug a test found.

# Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `/seneed:*` commands missing | Plugin not loaded. Run `/plugin` to check, or start with `claude --plugin-dir <path>/plugins/seneed`. |
| `node: command not found` | Install Node.js ≥ 18.17 and restart Claude Code so it sees the new `PATH`. |
| Seneed stays in basic mode after installing Node.js | Restart Claude Code. The choice in `.seneed/cache/basic-mode` is ignored when `node` works. |
| "GitHub CLI (gh) is not installed" | Install `gh` and run `gh auth login`, or use `/seneed:review branch <base>`. |
| "Base branch "x" was not found" | Run `git fetch origin x`, or set `git.base_branch` with `/seneed:config set`. |
| Review says "standards are proposed but not approved" | Review `.seneed/standards.yaml`, then `/seneed:config approve`. |
| `dart analyze` skipped | Run `flutter pub get` (needs `.dart_tool/package_config.json`). |
| "Project index is stale" | `/seneed:sync`. |
| Status `partially_completed` | Some checks were skipped or the AI phase did not finish. The report lists which, and why. |
| Pack errors in `/seneed:help` | `/seneed:config validate` shows the invalid file and field. |
| Internal error | Re-run the CLI with `SENEED_DEBUG=1` for a stack trace; execution logs are in `.seneed/cache/executions/`. |

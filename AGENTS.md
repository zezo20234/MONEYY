# Instructions for AI assistants

When a user asks to carry out an operation through the Money Command Center:

- Read `COMMAND_CENTER.md` and check `command-catalog.js` before submitting it.
- If the requested command is missing, implement it end to end in the main app executor and shared catalog, then document it in `COMMAND_CENTER.md`.
- Submit the requested operation through the normal Command Center flow after adding it. Do not write user data directly to Firebase or stop at an “unknown command” response when the command can be added.
- Keep the existing Zezo approval step. Never bypass it.
- Check that the target user and command details match the request before submission.
- For user popups, preserve the exact message/question and requested audience/type. Use `/popup responses <id>` to retrieve replies and `/popup close <id>` when asked to stop accepting them.
- For user review, use `/user inspect <username>` and `/history list <username> [limit]`; do not expose authentication credentials in summaries.

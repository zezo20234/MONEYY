# Instructions for AI assistants

When a user asks to carry out an operation through the Money Command Center:

- Read `COMMAND_CENTER.md` and check `command-catalog.js` before submitting it.
- If the requested command is missing, add it in the current task without handing the user an “unknown command” dead end: implement it end to end in the main app executor and shared catalog, then document it in `COMMAND_CENTER.md`.
- Keep new commands narrow and quick. Aim to finish a simple missing command in 10 seconds by reusing the existing parser, executor, and catalog patterns. Do not promise a 10-second finish for a change that needs broader design, deployment, or investigation; keep going and explain the real blocker if one appears.
- Submit the requested operation through the normal Command Center flow after adding it. Do not write user data directly to Firebase or stop at an “unknown command” response when the command can be added.
- Zezo approval is required by default. Respect the Zezo-only Settings toggle `Always allow commands`: only when it is explicitly on may pending Command Center requests run automatically; when it is off or unavailable, keep the approval prompt.
- Check that the target user and command details match the request before submission.
- For user popups, preserve the exact message/question and requested audience/type. Use `/popup responses <id>` to retrieve replies and `/popup close <id>` when asked to stop accepting them.
- For user review, use `/user inspect <username>` and `/history list <username> [limit]`; do not expose authentication credentials in summaries.

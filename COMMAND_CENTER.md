# Command Center

The command page and the Codex terminal helper use the same slash-command catalog in `command-catalog.js`. The main app performs each operation. Zezo approval is required unless Zezo has turned on **Always allow commands** in Settings.

## Instructions for AI assistants

When the user asks to perform an operation through Command Center, check this guide and `command-catalog.js` first. If the requested command is missing, add a narrowly scoped command end to end: implement it in the main app executor, expose and normalize it in the shared catalog, and document it here. Then submit the user's requested command through the normal Command Center flow instead of writing user data directly to Firebase. Do not stop at an “unknown command” response when the missing command can be added. The app asks Zezo to approve unless Zezo explicitly enabled **Always allow commands** in Settings; never change or bypass that setting yourself.

## Fast command authoring for AI consoles

Codex, Claude, and Devin can add a missing command when their session has this Money repository open and can edit its files. For a simple command, aim to finish the end-to-end addition in 10 seconds by following the patterns already in `index.html` and `command-catalog.js`. Keep changes narrow:

1. Add the executor branch and focused handler in `index.html`.
2. Add the slash syntax, suggestion, and normalization in `command-catalog.js`.
3. Document the command here, then submit the user's requested operation through the flow below.

If the command is more complex, continue the work and say why it needs longer; never claim the 10-second target is guaranteed. Do not add arbitrary database-path writes. The app uses the Zezo approval setting described above for submitted commands.

For Devin, add the short instruction from `DEVIN_SETUP.md` to the repository's Devin Knowledge so it is included in Devin sessions. Claude Code reads the project `CLAUDE.md`, which imports `AGENTS.md` and this guide.

## Browser

Run `start-command-center.cmd` to open the page through the local HTTP server. Do not open `coder-command-center.html` by double-clicking it: browsers block its Firebase and catalog module imports from `file://`, so Firebase cannot connect. Type `/` to show commands, then keep typing to filter (for example, `/bal`). Use ↑/↓ and Enter, or click a suggestion. Fill in the remaining values and submit. `help` and `/help` show the available list.

## Terminal helper

Requires Node.js 18 or newer. From this folder:

```powershell
node tools/coder.js help
node tools/coder.js "/balance get Zezo"
node tools/coder.js --submit-only "/users list"
```

The normal form waits up to two minutes for a result and prints it. `--submit-only` queues the command and exits. The main app asks Zezo to approve unless **Always allow commands** is enabled in Settings. The helper only writes to `coderCommands/pending`; it does not directly modify user records. Do not re-submit just because the wait times out: check the app first, since the request may still be processing.

To request one approval for several commands, use `/batch` with a JSON list of 2–10 slash commands, for example:

```powershell
node tools/coder.js --submit-only '/batch ["/balance get Zezo", "/users list"]'
```

Zezo sees every command together and can approve or reject the whole batch. Approved commands run in order and stop at the first error; successful commands before an error are not rolled back. Nested batches are not allowed.

## Deploy

Keep `command-catalog.js` beside `index.html` and `coder-command-center.html`, and include `tools/coder.js` for local terminal use. Deploy the HTML pages and catalog file together so the browser imports resolve.

## Allowance recovery

Use `/allowance undo-last <username>` (or `undo last allowance for <username>`) to remove that user's newest allowance entry. It reverses the saved Hangout/Savings split, removes the allowance's linked goal deposit and older separate automatic-transfer records, and updates the related goal progress. The command stops without changes if the old record is missing split details or reversing it would make a balance negative.

## Popups and user review

- Popup audience can be `all`, `all-except-zezo`, or one exact username.
- `/popup normal <audience> <message>` sends a message with a Dismiss button locked for five seconds.
- `/popup yes-no <audience> <question>` collects Yes/No responses; `/popup short-answer <audience> <question>` collects a typed reply of up to 240 characters. Answer and Dismiss buttons stay locked for five seconds.
- `/rate-us launch <audience>` asks for a 1–5 rating with optional “why” and app-idea text boxes. After a user submits a rating, Money shows a thank-you popup. Use `/popup responses <id>` to see each user's rating and feedback.
- `/popup list`, `/popup responses <id>`, and `/popup close <id>` let you review and close popups. Closing one keeps its saved responses available.
- The standalone Command Center also has a **Popup History & Replies** view with each popup's audience, recipients, confirmed views, dismissals, and answers. New views record when the popup opened; older popups with a response count as seen.
- The **Activity History** view shows everything done in the app across all users: purchases, add money, allowance, transfers, balance edits, goal and shared-goal changes, transaction edits (with a field-by-field before → after), deletions, settings changes, account resets, and every command run from the Command Center or admin console. Filter by user, kind, or free text. Events are recorded in `appAuditLog` by the main app, so deploy the updated `index.html` for new event types to appear.
- `/user inspect <username>` shows balances, safe settings, goals, and recent activity. `/history list <username> [limit|all]` shows full transaction details (100 by default, up to 500 by number, or all up to 1000).
- `/setup rerun <username>` asks that user to complete the expanded Setup Guide. `/setup rerun all` asks every account; users with Money open see it immediately, and others see it when they open Money. Both require Zezo's approval through the normal Command Center flow.

All popup creation and close commands still go through Zezo approval. Popup replies are stored under the popup so the Command Center can read them.

## Scheduled app updates

- `/update schedule <JSON payload>` schedules a release for every user and sends the Discord announcement when it publishes. The command is Zezo-only and still waits for Zezo approval.
- `/update publish <JSON payload>` publishes a release for every user now and sends the Discord announcement. It refuses a version older than the current release.
- `/update republish <version> <announcement>` reminds users still behind the live version and sends another Discord announcement. Users already on that version do not see a duplicate update popup.
- `/update cancel` cancels the pending release, also through Zezo approval.
- Payload fields: `version`, `sendAt` (ISO date/time with a timezone offset), `slides` (1–6 objects with `icon`, `title`, and `body`), and `announcement`.
- Example: `/update schedule {"version":"4.5","sendAt":"2026-12-06T16:15:00+03:00","slides":[{"icon":"🏠","title":"Home choices","body":"Choose which balance card and shortcut appear first."}],"announcement":"🚀 **{version}** is here! Open Money and tap the update pop-up to see what is new."}`
- This uses the existing `appUpdates/scheduled` delivery path. Schedule after deploying the release files; users who install the update reload the currently deployed app.

## Current coverage

The catalog mirrors operations implemented by the app: user listing/inspection/deletion/reset, setup guide reruns for one or all users, balances, savings, allowance (including undoing the latest allowance and linked automatic effects), transfers, financial week and hangout limit, goals, full transaction history review, popup creation/review/close, scheduled app updates, points, minimum savings, and a global AI on/off switch. The global switch is stored at `appSettings/aiDisabled` and blocks AI requests from app versions that include this change. Deploy the updated `index.html` and `command-catalog.js` so each device can use these commands. It intentionally does not offer arbitrary database path writes.

## Quick commands

- `/add-zezo` — Adds +2 SAR to Zezo's savings balance. No arguments needed. Uses the natural form "add 2 sar to zezo".
- `/ai rate-purchases [username|all]` — Rates all unrated purchases from December 1, 2026 onwards for a specific user or all users (Zezo, Asser, Mussa). Requires an AI API key to be set in Settings. Processes 5 purchases at a time to prevent lag.
- `/current money <username> <amount>` — Sets the user's total money balance without affecting transactions. Adjusts savings to match the target total (keeps hangout the same if possible). Uses the natural form "set current money for {username} to {amount}". Useful for fixing balance discrepancies without adding history entries.
- `/popup normal <all|all-except-zezo|username> <message> [delay:Ns] [button:"text"]` — Sends a message popup with customizable delay (default 5s, max 60s) and button text (default "Dismiss").
- `/popup delete last` — Deletes the most recently created popup before anyone sees it. Removes it from all recipient mailboxes and archives it under `commandPopups/deleted`.
- `/discord send all <message>` — Sends a Discord message to all users who have Discord connected. Useful for announcements.

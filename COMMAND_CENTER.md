# Command Center

The command page and the Codex terminal helper use the same slash-command catalog in `command-catalog.js`. The main app still performs the operation, and the Zezo approval popup is required for every submitted command.

## Instructions for AI assistants

When the user asks to perform an operation through Command Center, check this guide and `command-catalog.js` first. If the requested command is missing, add a narrowly scoped command end to end: implement it in the main app executor, expose and normalize it in the shared catalog, and document it here. Then submit the user's requested command through the normal Command Center flow instead of writing user data directly to Firebase. Do not stop at an “unknown command” response when the missing command can be added. The existing Zezo approval step still applies; do not bypass it.

## Browser

Open `coder-command-center.html`, type `/` to show commands, then keep typing to filter (for example, `/bal`). Use ↑/↓ and Enter, or click a suggestion. Fill in the remaining values and submit. `help` and `/help` show the available list.

## Terminal helper

Requires Node.js 18 or newer. From this folder:

```powershell
node tools/coder.js help
node tools/coder.js "/balance get Zezo"
node tools/coder.js --submit-only "/users list"
```

The normal form waits up to two minutes for approval and prints the result. `--submit-only` queues the command and exits, while the main app still asks for approval. The helper only writes to `coderCommands/pending`; it does not directly modify user records. Do not re-submit just because the wait times out: check the app first, since the approval may still be open.

## Deploy

Keep `command-catalog.js` beside `index.html` and `coder-command-center.html`, and include `tools/coder.js` for local terminal use. Deploy the HTML pages and catalog file together so the browser imports resolve.

## Allowance recovery

Use `/allowance undo-last <username>` (or `undo last allowance for <username>`) to remove that user's newest allowance entry. It reverses the saved Hangout/Savings split, removes the allowance's linked goal deposit and older separate automatic-transfer records, and updates the related goal progress. The command stops without changes if the old record is missing split details or reversing it would make a balance negative.

## Popups and user review

- `/popup normal <all|username> <message>` sends a message with a Dismiss button locked for five seconds.
- `/popup yes-no <all|username> <question>` collects Yes/No responses; `/popup short-answer <all|username> <question>` collects a typed reply of up to 240 characters. Answer and Dismiss buttons stay locked for five seconds.
- `/popup list`, `/popup responses <id>`, and `/popup close <id>` let you review and close popups. Closing one keeps its saved responses available.
- `/user inspect <username>` shows balances, safe settings, goals, and recent activity. `/history list <username> [limit|all]` shows full transaction details (100 by default, up to 500 by number, or all up to 1000).

All popup creation and close commands still go through Zezo approval. Popup replies are stored under the popup so the Command Center can read them.

## Current coverage

The catalog mirrors operations implemented by the app: user listing/inspection/deletion/reset, balances, savings, allowance (including undoing the latest allowance and linked automatic effects), transfers, financial week and hangout limit, goals, full transaction history review, popup creation/review/close, points, minimum savings, and a global AI on/off switch. The global switch is stored at `appSettings/aiDisabled` and blocks AI requests from app versions that include this change. Deploy the updated `index.html` and `command-catalog.js` so each device can use these commands. It intentionally does not offer arbitrary database path writes.

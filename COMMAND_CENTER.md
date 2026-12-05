# Command Center

The command page and the Codex terminal helper use the same slash-command catalog in `command-catalog.js`. The main app still performs the operation, and the Zezo approval popup is required for every submitted command.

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

## Current coverage

The catalog mirrors operations implemented by the app: user listing/deletion/reset, balances, savings, allowance, transfers, financial week and hangout limit, goals, history, points, minimum savings, and a global AI on/off switch. The global switch is stored at `appSettings/aiDisabled` and blocks AI requests from app versions that include this change. Deploy the updated `index.html` so each device honors it. It intentionally does not offer arbitrary database path writes.

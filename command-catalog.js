// Shared slash-command reference and normalization for the browser and CLI.
// Each entry maps to a command the main app's executor actually supports.
export const COMMAND_CATALOG = [
    { syntax: '/help', description: 'Show this command list', natural: 'help' },
    { syntax: '/batch <JSON list of slash commands>', description: 'Ask once to approve or reject 2–10 commands that run in order', natural: 'batch {JSON list of 2–10 slash commands}', destructive: true },
    { syntax: '/users list', description: 'List account names', natural: 'list users' },
    { syntax: '/user inspect <username>', description: 'View balances, preferences, goals, and recent transactions', natural: 'inspect user {username}' },
    { syntax: '/setup rerun <username|all>', description: 'Ask one user or every app user to complete the Setup Guide; open apps show it immediately', natural: 'rerun setup guide for {username|all}', destructive: true },
    { syntax: '/history list <username> [limit|all]', description: 'View a user\'s transactions', natural: 'list transactions for {username} [limit|all]' },
    { syntax: '/ai status', description: 'Read the global AI switch status', natural: 'get ai status' },
    { syntax: '/ai disable all', description: 'Turn off AI features for every app user', natural: 'disable ai for all', destructive: true },
    { syntax: '/ai enable all', description: 'Turn AI features back on for every app user', natural: 'enable ai for all', destructive: true },
    { syntax: '/user delete <username>', description: 'Delete a user and all their app data', natural: 'delete user {username}', destructive: true },
    { syntax: '/user reset <username>', description: 'Reset a user by deleting all their app data', natural: 'reset {username}', destructive: true },
    { syntax: '/balance get <username>', description: 'Read hangout and savings balances', natural: 'get balance for {username}' },
    { syntax: '/balance set <category> <username> <amount>', description: 'Set hangout or savings balance', natural: 'set {category} for {username} to {amount}', destructive: true },
    { syntax: '/balance add <amount> <category> <username>', description: 'Add to hangout or savings', natural: 'add {amount} to {category} for {username}' },
    { syntax: '/balance subtract <amount> <category> <username>', description: 'Subtract from hangout or savings', natural: 'subtract {amount} from {category} for {username}', destructive: true },
    { syntax: '/save <amount>', description: "Add to Zezo's savings", natural: 'save {amount}' },
    { syntax: '/add-zezo', description: 'Add +2 SAR to Zezo', natural: 'add 2 sar to zezo' },
    { syntax: '/allowance give <username> <amount>', description: 'Add allowance to hangout balance', natural: 'give {username} {amount} allowance' },
    { syntax: '/allowance undo-last <username>', description: 'Undo the latest allowance and its linked automatic transfers or goal deposits', natural: 'undo last allowance for {username}', destructive: true },
    { syntax: '/popup normal <all|all-except-zezo|username> <message> [delay:Ns] [button:"text"]', description: 'Send a message popup with customizable delay and button text', natural: 'popup normal {all|all-except-zezo|username} {message} [delay:Ns] [button:"text"]', destructive: true },
    { syntax: '/popup yes-no <all|all-except-zezo|username> <message> [delay:Ns]', description: 'Ask a yes/no question and collect responses', natural: 'popup yes-no {all|all-except-zezo|username} {message} [delay:Ns]', destructive: true },
    { syntax: '/popup short-answer <all|all-except-zezo|username> <question> [delay:Ns]', description: 'Ask a short-answer question and collect typed responses', natural: 'popup short-answer {all|all-except-zezo|username} {question} [delay:Ns]', destructive: true },
    { syntax: '/rate-us launch <all|all-except-zezo|username>', description: 'Ask for a 1–5 rating and feedback, then show a thank-you popup', natural: 'launch rate us for {all|all-except-zezo|username}', destructive: true },
    { syntax: '/popup list', description: 'List popup messages, audiences, and status' },
    { syntax: '/popup responses <id>', description: 'View responses to a popup' },
    { syntax: '/popup close <id>', description: 'Close a popup so no more responses are accepted', destructive: true },
    { syntax: '/popup delete last', description: 'Delete the most recently created popup before anyone sees it', natural: 'popup delete last', destructive: true },
    { syntax: '/discord send all <message>', description: 'Send a Discord message to all users who have Discord connected', natural: 'discord send all {message}', destructive: true },
    { syntax: '/update schedule <JSON payload>', description: 'Schedule a version update for everyone and post its announcement to Discord at the chosen Riyadh time', natural: 'schedule app update {JSON payload}', destructive: true },
    { syntax: '/update publish <JSON payload>', description: 'Publish a version update to everyone now and post its Discord announcement', natural: 'publish app update {JSON payload}', destructive: true },
    { syntax: '/update republish <version> <announcement>', description: 'Re-send the current release to users who have not installed it and post another Discord announcement', natural: 'republish app update {version} {announcement}', destructive: true },
    { syntax: '/update cancel', description: 'Cancel the scheduled app update before it publishes', natural: 'cancel scheduled app update', destructive: true },
    { syntax: '/transfer <amount> <from> <to> <username>', description: 'Move money between balance categories', natural: 'transfer {amount} from {from} to {to} for {username}' },
    { syntax: '/week set <1-4>', description: 'Set the current financial week', natural: 'reset week to {week}', destructive: true },
    { syntax: '/hangout-limit set <amount>', description: 'Set the global hangout limit', natural: 'set hangout limit to {amount}', destructive: true },
    { syntax: '/goal add <name> <target> <username>', description: 'Add a savings goal for a user', natural: 'add goal {name} with target {amount} for {username}' },
    { syntax: '/goal delete <name> <username>', description: 'Delete a savings goal', natural: 'delete goal {name} for {username}', destructive: true },
    { syntax: '/history clear <username>', description: 'Delete all transaction history', natural: 'clear history for {username}', destructive: true },
    { syntax: '/history delete-last <username>', description: 'Delete the most recent transaction', natural: 'delete last transaction for {username}', destructive: true },
    { syntax: '/points get <username>', description: 'Read earned points', natural: 'get points for {username}' },
    { syntax: '/points add <amount> <username>', description: 'Add reward points', natural: 'add {amount} points to {username}' },
    { syntax: '/points remove <amount> <username>', description: 'Remove reward points', natural: 'remove {amount} points from {username}', destructive: true },
    { syntax: '/current money <username> <amount>', description: 'Set user\'s total money without affecting transactions', natural: 'set current money for {username} to {amount}', destructive: true },
    { syntax: '/minimum-savings set <amount> <username>', description: "Set a user's minimum savings", natural: 'set minimum savings to {amount} for {username}', destructive: true },
    { syntax: '/ai rate-purchases [username|all]', description: 'Rate all unrated purchases for a user or all users', natural: 'rate purchases for {username|all}', destructive: true }
];

const words = (value) => String(value || '').trim().split(/\s+/).filter(Boolean);

function quoteGoalName(parts) {
    if (parts.length < 1) throw new Error('Add a goal name.');
    return parts.join(' ');
}

// Convert slash forms into the natural-language grammar already executed by index.html.
export function normalizeCommand(input) {
    const text = String(input || '').trim();
    if (!text.startsWith('/')) return text;
    const [root, action, ...args] = words(text.slice(1));
    const lowerRoot = (root || '').toLowerCase();
    const lowerAction = (action || '').toLowerCase();
    const need = (count, usage) => {
        if (args.length < count) throw new Error(`Usage: ${usage}`);
    };
    if (lowerRoot === 'help' && !action) return 'help';
    if (lowerRoot === 'batch') {
        const rawBatch = text.replace(/^\/batch\s*/i, '');
        let items;
        try { items = JSON.parse(rawBatch); }
        catch { throw new Error('Use /batch followed by a JSON list of slash commands, for example: /batch ["/balance get Zezo", "/users list"]'); }
        if (!Array.isArray(items) || items.length < 2 || items.length > 10 || items.some((item) => typeof item !== 'string' || !item.trim().startsWith('/'))) {
            throw new Error('A batch needs 2–10 slash commands in a JSON list.');
        }
        const normalized = items.map((item) => normalizeCommand(item.trim()));
        if (normalized.some((item) => /^batch\s/i.test(item))) throw new Error('Nested batches are not allowed.');
        return `batch ${JSON.stringify(normalized)}`;
    }
    if (lowerRoot === 'users' && lowerAction === 'list') return 'list users';
    if (lowerRoot === 'user' && lowerAction === 'inspect') {
        need(1, '/user inspect <username>'); return `inspect user ${args[0]}`;
    }
    if (lowerRoot === 'setup' && lowerAction === 'rerun') {
        need(1, '/setup rerun <username|all>'); return `rerun setup guide for ${args[0]}`;
    }
    if (lowerRoot === 'ai' && lowerAction === 'status') return 'get ai status';
    if (lowerRoot === 'ai' && ['disable', 'enable'].includes(lowerAction) && String(args[0] || '').toLowerCase() === 'all') {
        return lowerAction === 'disable' ? 'disable ai for all' : 'enable ai for all';
    }
    if (lowerRoot === 'user' && ['delete', 'reset'].includes(lowerAction)) {
        need(1, `/user ${lowerAction} <username>`);
        return lowerAction === 'delete' ? `delete user ${args[0]}` : `reset ${args[0]}`;
    }
    if (lowerRoot === 'balance' && lowerAction === 'get') {
        need(1, '/balance get <username>'); return `get balance for ${args[0]}`;
    }
    if (lowerRoot === 'balance' && lowerAction === 'set') {
        need(3, '/balance set <category> <username> <amount>'); return `set ${args[0]} for ${args[1]} to ${args[2]}`;
    }
    if (lowerRoot === 'balance' && ['add', 'subtract'].includes(lowerAction)) {
        need(3, `/balance ${lowerAction} <amount> <category> <username>`);
        return lowerAction === 'add' ? `add ${args[0]} to ${args[1]} for ${args[2]}` : `subtract ${args[0]} from ${args[1]} for ${args[2]}`;
    }
    if (lowerRoot === 'save') { need(1, '/save <amount>'); return `save ${args[0]}`; }
    if (lowerRoot === 'add-zezo') { return 'add 2 sar to zezo'; }
    if (lowerRoot === 'allowance' && lowerAction === 'give') {
        need(2, '/allowance give <username> <amount>'); return `give ${args[0]} ${args[1]} allowance`;
    }
    if (lowerRoot === 'allowance' && ['undo-last', 'remove-last'].includes(lowerAction)) {
        need(1, `/allowance ${lowerAction} <username>`); return `undo last allowance for ${args[0]}`;
    }
    if (lowerRoot === 'popup') {
        if (lowerAction === 'list') return 'popup list';
        if (lowerAction === 'delete' && String(args[0] || '').toLowerCase() === 'last') return 'popup delete last';
        if (['normal', 'yes-no', 'short-answer'].includes(lowerAction)) {
            need(2, `/popup ${lowerAction} <all|username> <message> [delay:Ns] [button:"text"]`);
            const message = args.slice(1).join(' ').trim();
            if (!message) throw new Error(`Add the message or question: /popup ${lowerAction} <all|username> <message> [delay:Ns] [button:"text"]`);
            return `popup ${lowerAction} ${args[0]} ${message}`;
        }
        if (['responses', 'close'].includes(lowerAction)) {
            need(1, `/popup ${lowerAction} <id>`); return `popup ${lowerAction} ${args[0]}`;
        }
    }
    if (lowerRoot === 'discord' && lowerAction === 'send' && String(args[0] || '').toLowerCase() === 'all') {
        need(1, '/discord send all <message>');
        const message = args.slice(1).join(' ').trim();
        if (!message) throw new Error('Add the message: /discord send all <message>');
        return `discord send all ${message}`;
    }
    if (lowerRoot === 'rate-us' && lowerAction === 'launch') {
        need(1, '/rate-us launch <all|all-except-zezo|username>');
        return `launch rate us ${args[0]}`;
    }
    if (lowerRoot === 'update' && lowerAction === 'schedule') {
        const payload = text.replace(/^\/update\s+schedule\s*/i, '').trim();
        if (!payload.startsWith('{')) throw new Error('Use /update schedule followed by a JSON object with version, sendAt, slides, and announcement.');
        try { JSON.parse(payload); }
        catch { throw new Error('The update payload must be valid JSON.'); }
        return `schedule app update ${payload}`;
    }
    if (lowerRoot === 'update' && lowerAction === 'publish') {
        const payload = text.replace(/^\/update\s+publish\s*/i, '').trim();
        if (!payload.startsWith('{')) throw new Error('Use /update publish followed by a JSON object with version, slides, and announcement.');
        try { JSON.parse(payload); }
        catch { throw new Error('The update payload must be valid JSON.'); }
        return `publish app update ${payload}`;
    }
    if (lowerRoot === 'update' && lowerAction === 'republish') {
        need(2, '/update republish <version> <announcement>');
        return `republish app update ${args[0]} ${args.slice(1).join(' ')}`;
    }
    if (lowerRoot === 'update' && lowerAction === 'cancel') return 'cancel scheduled app update';
    if (lowerRoot === 'transfer') {
        need(4, '/transfer <amount> <from> <to> <username>'); return `transfer ${args[0]} from ${args[1]} to ${args[2]} for ${args[3]}`;
    }
    if (lowerRoot === 'week' && lowerAction === 'set') {
        need(1, '/week set <1-4>'); return `reset week to ${args[0]}`;
    }
    if (lowerRoot === 'hangout-limit' && lowerAction === 'set') {
        need(1, '/hangout-limit set <amount>'); return `set hangout limit to ${args[0]}`;
    }
    if (lowerRoot === 'goal' && lowerAction === 'add') {
        need(3, '/goal add <name...> <target> <username>');
        const username = args.at(-1), amount = args.at(-2), name = quoteGoalName(args.slice(0, -2));
        return `add goal ${name} with target ${amount} for ${username}`;
    }
    if (lowerRoot === 'goal' && lowerAction === 'delete') {
        need(2, '/goal delete <name...> <username>');
        const username = args.at(-1), name = quoteGoalName(args.slice(0, -1)); return `delete goal ${name} for ${username}`;
    }
    if (lowerRoot === 'history' && ['clear', 'delete-last'].includes(lowerAction)) {
        need(1, `/history ${lowerAction} <username>`);
        return lowerAction === 'clear' ? `clear history for ${args[0]}` : `delete last transaction for ${args[0]}`;
    }
    if (lowerRoot === 'history' && lowerAction === 'list') {
        need(1, '/history list <username> [limit|all]');
        return `list transactions for ${args[0]}${args[1] ? ` ${args[1]}` : ''}`;
    }
    if (lowerRoot === 'points' && lowerAction === 'get') {
        need(1, '/points get <username>'); return `get points for ${args[0]}`;
    }
    if (lowerRoot === 'points' && ['add', 'remove'].includes(lowerAction)) {
        need(2, `/points ${lowerAction} <amount> <username>`);
        return lowerAction === 'add' ? `add ${args[0]} points to ${args[1]}` : `remove ${args[0]} points from ${args[1]}`;
    }
    if (lowerRoot === 'current' && lowerAction === 'money') {
        need(2, '/current money <username> <amount>'); return `set current money for ${args[0]} to ${args[1]}`;
    }
    if (lowerRoot === 'minimum-savings' && lowerAction === 'set') {
        need(2, '/minimum-savings set <amount> <username>'); return `set minimum savings to ${args[0]} for ${args[1]}`;
    }
    if (lowerRoot === 'ai' && lowerAction === 'rate-purchases') {
        need(1, '/ai rate-purchases <username|all>'); return `rate purchases for ${args[0]}`;
    }
    throw new Error(`Unknown slash command: /${[root, action].filter(Boolean).join(' ')}`);
}

export function getCommandSuggestions(input) {
    const query = String(input || '').trim().toLowerCase();
    return COMMAND_CATALOG.filter((item) => item.syntax.toLowerCase().startsWith(query));
}

export function formatCommandHelp() {
    return COMMAND_CATALOG.map((item) => `${item.syntax} — ${item.description}${item.destructive ? ' [approval required]' : ''}`).join('\n');
}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
    const start = html.indexOf(startMarker);
    const end = html.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `Expected source markers: ${startMarker}`);
    return html.slice(start, end);
}

const sampleHistory = [
    { title: 'Newest', amount: -3, category: 'hangout', type: 'Purchase', date: '2026-12-11' },
    { title: 'Second newest', amount: -2, category: 'savings', type: 'Purchase', date: '2026-12-11' },
    { title: 'Third newest', amount: 5, category: 'hangout', type: 'Add Money', date: '2026-12-10' },
    { title: 'Oldest', amount: -1, category: 'hangout', type: 'Purchase', date: '2026-12-01' }
];

test('Overview shows the newest three transactions first', () => {
    const element = { innerHTML: '' };
    const context = {
        history: sampleHistory,
        window: {},
        document: { getElementById: () => element },
        r2: value => Number(value || 0),
        transactionPriceRatingHtml: () => ''
    };
    vm.runInNewContext(sourceBetween(
        'window.updateRecentTransactions = function ()',
        'window.updateActionsTab = function ()'
    ), context);

    context.window.updateRecentTransactions();

    const positions = ['Newest', 'Second newest', 'Third newest'].map(title => element.innerHTML.indexOf(title));
    assert.ok(positions.every((position, index) => position >= 0 && (!index || position > positions[index - 1])));
    assert.ok(!element.innerHTML.includes('Oldest'));
});

test('Actions rows pass each transaction key to edit and swipe controls', () => {
    const element = { innerHTML: '' };
    const keys = ['key-new', 'key-second', 'key-third', 'key-old'];
    const context = {
        history: sampleHistory,
        historyKeys: keys,
        window: {},
        document: { getElementById: () => element },
        r2: value => Number(value || 0),
        transactionPriceRatingHtml: () => '',
        initSwipeHandlers() {}
    };
    vm.runInNewContext(sourceBetween(
        'window.updateActionsTab = function ()',
        'window.updateBudgetsTab = function ()'
    ), context);

    context.window.updateActionsTab();

    assert.equal((element.innerHTML.match(/class="swipe-container"/g) || []).length, keys.length);
    for (const key of keys) {
        assert.ok(element.innerHTML.includes(`data-key="${key}"`));
        assert.ok(element.innerHTML.includes(`editActionTransaction('${key}', event)`));
    }
    assert.ok(!element.innerHTML.includes('swipe-delete'));
    assert.ok(!element.innerHTML.includes('transaction-edit-btn'));
});

test('Actions month and bucket filters show only matching transactions', () => {
    const element = { innerHTML: '' };
    const filterButton = { textContent: '' };
    const context = {
        history: sampleHistory,
        historyKeys: ['key-new', 'key-second', 'key-third', 'key-old'],
        window: { actionsFilterState: { month: '2026-12', category: 'savings' } },
        document: { getElementById: id => id === 'actionsTransactionsList' ? element : id === 'actionsFilterButton' ? filterButton : null },
        r2: value => Number(value || 0),
        closeModal() {},
        transactionPriceRatingHtml: () => '',
        initSwipeHandlers() {}
    };
    vm.runInNewContext(sourceBetween(
        'window.actionsFilterState = window.actionsFilterState',
        'window.updateBudgetsTab = function ()'
    ), context);

    context.window.updateActionsTab();

    assert.ok(element.innerHTML.includes('Second newest'));
    assert.ok(!element.innerHTML.includes('Newest'));
    assert.ok(!element.innerHTML.includes('Oldest'));
    assert.match(filterButton.textContent, /2026-12.*Savings/);
});

test('Tapping a transaction resolves its key to the matching full-editor record', () => {
    let openedIndex = -1;
    let propagationStopped = false;
    const context = {
        historyKeys: ['first-key', 'target-key', 'third-key'],
        window: { openEditTransaction: index => { openedIndex = index; } },
        showNotification() {}
    };
    vm.runInNewContext(sourceBetween(
        'window.editActionTransaction = function (key, event)',
        '// Modified confirmNewTransaction to handle both add and edit'
    ), context);

    context.window.editActionTransaction('target-key', { stopPropagation: () => { propagationStopped = true; } });

    assert.equal(openedIndex, 1);
    assert.equal(propagationStopped, true);
});

test('Delete confirmation preserves a canceled transaction and reverses a confirmed one', async () => {
    const history = [{ title: 'Test purchase', amount: -5, category: 'hangout', type: 'Purchase' }];
    const historyKeys = ['test-key'];
    const balances = { hangout: 20, savings: 12 };
    let accepted = false;
    let persistedDelete;
    const context = {
        history,
        historyKeys,
        balances,
        currentUser: { username: 'tester' },
        window: {},
        confirm: () => accepted,
        r2: value => Math.round(value * 100) / 100,
        cacheUserDataLocally() {},
        saveBalances() {},
        persistHistoryDelete: async (...args) => { persistedDelete = args; },
        playMoneySound() {},
        showNotification() {},
        updateOverviewTab() {},
        updateActionsTab() {},
        updateBudgetsTab() {}
    };
    vm.runInNewContext(sourceBetween(
        'window.confirmDeleteTransaction = async function (key)',
        '// ===== Swipe-to-Delete Handlers ====='
    ), context);

    await context.window.confirmDeleteTransaction('test-key');
    assert.equal(history.length, 1);
    assert.equal(balances.hangout, 20);

    accepted = true;
    await context.window.confirmDeleteTransaction('test-key');
    assert.equal(history.length, 0);
    assert.equal(historyKeys.length, 0);
    assert.equal(balances.hangout, 25);
    assert.deepEqual(persistedDelete, ['tester', 'test-key']);
});

test('Confirmed Firebase deletion removes the history child and keeps an offline retry', async () => {
    let storedPath;
    let storedValue;
    const pending = [];
    const context = {
        isOnline: true,
        ref: (_database, path) => path,
        database: {},
        set: async (path, value) => { storedPath = path; storedValue = value; },
        addPendingDelete: (_username, key) => pending.push(key)
    };
    vm.runInNewContext(sourceBetween(
        'async function persistHistoryDelete(username, key)',
        'let flushInProgress = false'
    ), context);

    await context.persistHistoryDelete('tester', 'firebase-key');

    assert.equal(storedPath, 'users/tester/history/firebase-key');
    assert.equal(storedValue, null);
    assert.deepEqual(pending, ['firebase-key']);
});

test('Monthly savings uses the allowance plan before any allowance is logged', () => {
    const context = {
        monthlyBudgets: { hangout: 80, savings: 0 },
        userPreferences: { monthlyIncome: 150 },
        r2: value => Math.round(value * 100) / 100
    };
    vm.runInNewContext(sourceBetween(
        'function getPlannedMonthlySavings()',
        'window.updateBudgetCards = function (prefix)'
    ), context);
    assert.equal(context.getPlannedMonthlySavings(), 70);

    context.monthlyBudgets.savings = 48;
    assert.equal(context.getPlannedMonthlySavings(), 48);
});

test('Overview summary uses live balances and recorded spending instead of AI guesses', () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const content = { textContent: '' };
    const status = { textContent: '' };
    const context = {
        currentUser: { username: 'tester' },
        history: [
            { title: 'Hangout purchase', amount: -10.5, category: 'hangout', type: 'Purchase', date: today },
            { title: 'Savings purchase', amount: -2, category: 'savings', type: 'Purchase', date: today },
            { title: 'Allowance', amount: 150, category: 'hangout', type: 'Add Money', date: today }
        ],
        balances: { hangout: 85, savings: 81.43 },
        monthlyBudgets: { hangout: 80 },
        window: {},
        document: { getElementById: id => id === 'overviewAIContent' ? content : id === 'aiOverviewStatus' ? status : null },
        r2: value => Math.round(value * 100) / 100
    };
    vm.runInNewContext(sourceBetween(
        'window.autoGenerateOverviewAI = function ()',
        '// ===== Update Tabs Data ====='
    ), context);

    context.window.autoGenerateOverviewAI();

    assert.match(content.textContent, /166\.43 SAR/);
    assert.match(content.textContent, /10\.5 of the 80 SAR monthly budget/);
    assert.match(content.textContent, /12\.5 SAR spent/);
    assert.doesNotMatch(content.textContent, /no income or spending/i);
    assert.equal(status.textContent, 'Live data');
});

test('Phone navigation covers the screen bottom and delete triggers at halfway', () => {
    assert.match(html, /\.bottom-nav\s*\{[^}]*bottom:\s*0;[^}]*background:\s*#141419;/s);
    assert.match(html, /diff\s*>=\s*container\.clientWidth\s*\*\s*0\.5/);
    assert.match(html, /\.swipe-content\s*\{[^}]*transition:\s*transform\s+420ms\s+cubic-bezier\(0\.22,\s*1\.25,\s*0\.36,\s*1\)/s);
    assert.match(html, /background-color:\s*rgba\(255,\s*71,\s*87,\s*var\(--swipe-reveal-alpha,\s*0\)\)/);
    assert.match(html, /setProperty\('--swipe-reveal-alpha'/);
    assert.match(html, /id="actionsFilterButton" onclick="openActionsFilterModal\(\)"/);
    assert.ok(!html.includes('swipe-delete-btn'));
});

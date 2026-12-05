#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { formatCommandHelp, normalizeCommand } from '../command-catalog.js';

const DATABASE_URL = 'https://money-e560a-default-rtdb.firebaseio.com';
const REQUEST_TIMEOUT_MS = 2 * 60 * 1000;
const POLL_INTERVAL_MS = 1500;

async function firebase(path, method = 'GET', body) {
    const response = await fetch(`${DATABASE_URL}/${path}.json`, {
        method,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`Firebase returned HTTP ${response.status}`);
    return response.json();
}

function printHelp() {
    console.log('Coder Command Center CLI');
    console.log('Read-only help: node tools/coder.js help');
    console.log('Submit a command for approval: node tools/coder.js "/balance get Zezo"');
    console.log('Submit without waiting: node tools/coder.js --submit-only "/users list"');
    console.log('The app still requires Zezo to approve each submitted command.');
    console.log('');
    console.log(formatCommandHelp());
}

async function main() {
    const args = process.argv.slice(2);
    const submitOnly = args[0] === '--submit-only';
    if (submitOnly) args.shift();
    const input = args.join(' ').trim();
    if (!input || ['help', '--help', '-h'].includes(input.toLowerCase())) {
        printHelp();
        return;
    }

    let command;
    try { command = normalizeCommand(input); }
    catch (error) { throw new Error(error.message); }

    const current = await firebase('coderCommands/pending');
    if (current && current.status === 'pending') {
        throw new Error('Another command is waiting for approval. Wait for it to finish before submitting another.');
    }

    const requestId = randomUUID();
    await firebase('coderCommands/pending', 'PUT', {
        requestId,
        command,
        timestamp: Date.now(),
        status: 'pending',
        source: 'coder-cli'
    });
    console.log(`Submitted: ${command}`);
    console.log('Waiting for Zezo to approve or reject it in the main app.');

    if (submitOnly) {
        console.log(`Request ID: ${requestId}`);
        return;
    }

    const deadline = Date.now() + REQUEST_TIMEOUT_MS;
    while (Date.now() < deadline) {
        const response = await firebase('coderCommands/response');
        if (response && response.requestId === requestId) {
            console.log(`${response.status === 'approved' ? 'APPROVED' : 'REJECTED'}: ${response.message}`);
            if (response.status !== 'approved') process.exitCode = 2;
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    console.log(`Still waiting. Request ID: ${requestId}`);
    console.log('The command was not resubmitted; check the approval popup before trying again.');
    process.exitCode = 3;
}

main().catch((error) => {
    console.error(`Command not submitted: ${error.message}`);
    process.exitCode = 1;
});

import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import handler from '../api/discord-interactions.js';
import { sendDiscordNotice, sendSignInApprovalCard } from '../api/lib/discord.js';

function responseRecorder() {
    return {
        code: 200,
        headers: {},
        body: undefined,
        ended: false,
        setHeader(name, value) { this.headers[name] = value; return this; },
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; },
        end() { this.ended = true; return this; }
    };
}

test('Discord interaction endpoint verifies signed PING and returns PONG', async () => {
    const previousKey = process.env.DISCORD_APPLICATION_PUBLIC_KEY;
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    process.env.DISCORD_APPLICATION_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
    const rawBody = Buffer.from(JSON.stringify({ type: 1 }));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = sign(null, Buffer.concat([Buffer.from(timestamp), rawBody]), privateKey).toString('hex');
    const req = { method: 'POST', rawBody, headers: { 'x-signature-timestamp': timestamp, 'x-signature-ed25519': signature } };
    const res = responseRecorder();
    try {
        await handler(req, res);
        assert.equal(res.code, 200);
        assert.deepEqual(res.body, { type: 1 });
    } finally {
        if (previousKey === undefined) delete process.env.DISCORD_APPLICATION_PUBLIC_KEY;
        else process.env.DISCORD_APPLICATION_PUBLIC_KEY = previousKey;
    }
});

test('Discord rejects a changed interaction body', async () => {
    const previousKey = process.env.DISCORD_APPLICATION_PUBLIC_KEY;
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    process.env.DISCORD_APPLICATION_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = sign(null, Buffer.from(`${timestamp}{"type":1}`), privateKey).toString('hex');
    const res = responseRecorder();
    try {
        await handler({ method: 'POST', rawBody: Buffer.from('{"type":2}'), headers: { 'x-signature-timestamp': timestamp, 'x-signature-ed25519': signature } }, res);
        assert.equal(res.code, 401);
    } finally {
        if (previousKey === undefined) delete process.env.DISCORD_APPLICATION_PUBLIC_KEY;
        else process.env.DISCORD_APPLICATION_PUBLIC_KEY = previousKey;
    }
});

test('sign-in card is sent to the account channel with accept and decline buttons', async () => {
    const before = { config: process.env.DISCORD_AUTH_USERS_JSON, token: process.env.DISCORD_BOT_TOKEN };
    process.env.DISCORD_AUTH_USERS_JSON = JSON.stringify({ Asser: { userId: '12345678901234567', channelId: '22345678901234567' } });
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    const originalFetch = globalThis.fetch;
    let posted;
    globalThis.fetch = async (url, options) => {
        posted = { url: String(url), body: JSON.parse(options.body) };
        return { ok: true, json: async () => ({ id: 'message-id' }) };
    };
    try {
        await sendSignInApprovalCard({ requestId: 'A'.repeat(32), username: 'Asser', deviceName: 'iPhone · Safari', location: 'GPS 1.00000, 2.00000 (±5 m)', expiresAt: Date.now() + 600000 });
        assert.match(posted.url, /channels\/22345678901234567\/messages$/);
        assert.equal(posted.body.components[0].components[0].custom_id, `money-auth:${'A'.repeat(32)}:accept`);
        assert.equal(posted.body.components[0].components[1].custom_id, `money-auth:${'A'.repeat(32)}:decline`);
        assert.match(posted.body.content, /GPS 1\.00000, 2\.00000/);
    } finally {
        globalThis.fetch = originalFetch;
        if (before.config === undefined) delete process.env.DISCORD_AUTH_USERS_JSON; else process.env.DISCORD_AUTH_USERS_JSON = before.config;
        if (before.token === undefined) delete process.env.DISCORD_BOT_TOKEN; else process.env.DISCORD_BOT_TOKEN = before.token;
    }
});

test('admin-only sign-in notice targets Zezo, while transaction notices target both channels', async () => {
    const before = { config: process.env.DISCORD_AUTH_USERS_JSON, token: process.env.DISCORD_BOT_TOKEN };
    process.env.DISCORD_AUTH_USERS_JSON = JSON.stringify({
        Zezo: { userId: '12345678901234567', channelId: '22345678901234567' },
        Asser: { userId: '32345678901234567', channelId: '42345678901234567' }
    });
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    const originalFetch = globalThis.fetch;
    const channels = [];
    globalThis.fetch = async url => { channels.push(String(url)); return { ok: true, json: async () => ({}) }; };
    try {
        assert.equal(await sendDiscordNotice('Asser', 'New sign-in', ['Device: iPhone'], true), true);
        assert.deepEqual(channels, ['https://discord.com/api/v10/channels/22345678901234567/messages']);
        channels.length = 0;
        assert.equal(await sendDiscordNotice('Asser', 'Purchase 15 SAR', ['Details: snack']), true);
        assert.deepEqual(channels.sort(), [
            'https://discord.com/api/v10/channels/22345678901234567/messages',
            'https://discord.com/api/v10/channels/42345678901234567/messages'
        ]);
    } finally {
        globalThis.fetch = originalFetch;
        if (before.config === undefined) delete process.env.DISCORD_AUTH_USERS_JSON; else process.env.DISCORD_AUTH_USERS_JSON = before.config;
        if (before.token === undefined) delete process.env.DISCORD_BOT_TOKEN; else process.env.DISCORD_BOT_TOKEN = before.token;
    }
});

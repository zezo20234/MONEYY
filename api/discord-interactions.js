import { createPublicKey, verify } from 'node:crypto';
import { handleDiscordApproval } from './auth-approval.js';
import { discordUserConfig, discordUsernameForChannel } from './lib/discord.js';

export const config = { api: { bodyParser: false } };
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

async function readRawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (typeof req.rawBody === 'string') return Buffer.from(req.rawBody);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16_384) throw new Error('Interaction request is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function validSignature(rawBody, timestamp, signature) {
  const publicKey = process.env.DISCORD_APPLICATION_PUBLIC_KEY || '';
  if (!/^[a-f\d]{64}$/i.test(publicKey) || !/^[a-f\d]{128}$/i.test(signature || '') || !/^\d{10,13}$/.test(timestamp || '')) return false;
  const timeMs = Number(timestamp.length === 13 ? timestamp : `${timestamp}000`);
  if (!Number.isFinite(timeMs) || Math.abs(Date.now() - timeMs) > 5 * 60_000) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKey, 'hex')]), format: 'der', type: 'spki' });
    return verify(null, Buffer.concat([Buffer.from(timestamp), rawBody]), key, Buffer.from(signature, 'hex'));
  } catch { return false; }
}

async function interactionCallback(interaction, data) {
  const response = await fetch(`https://discord.com/api/v10/interactions/${interaction.id}/${interaction.token}/callback`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(5000)
  });
  return response.ok || response.status === 204;
}

async function updateOriginal(interaction, content) {
  const applicationId = process.env.DISCORD_APPLICATION_ID || '';
  if (!/^\d{17,20}$/.test(applicationId)) return false;
  const response = await fetch(`https://discord.com/api/v10/webhooks/${applicationId}/${interaction.token}/messages/@original`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] }, components: [] }),
    signal: AbortSignal.timeout(5000)
  });
  return response.ok;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const rawBody = await readRawBody(req);
    const timestamp = req.headers?.['x-signature-timestamp'] || '';
    const signature = req.headers?.['x-signature-ed25519'] || '';
    if (!validSignature(rawBody, timestamp, signature)) return res.status(401).json({ error: 'Invalid Discord signature.' });
    const interaction = JSON.parse(rawBody.toString('utf8'));
    if (interaction.type === 1) return res.status(200).json({ type: 1 });
    if (interaction.type !== 3) return res.status(400).json({ error: 'Unsupported Discord interaction.' });
    const match = /^money-auth:([A-Za-z0-9_-]{32}):(accept|decline)$/.exec(interaction.data?.custom_id || '');
    if (!match) return res.status(200).json({ type: 4, data: { content: 'This Money approval button is invalid.', flags: 64 } });

    const discordUserId = interaction.member?.user?.id || interaction.user?.id || '';
    const channelId = interaction.channel_id || interaction.message?.channel_id || '';
    const owner = discordUserConfig(discordUsernameForChannel(channelId));
    if (!owner || owner.userId !== String(discordUserId)) {
      return res.status(200).json({ type: 4, data: { content: 'Only the account owner can approve this sign-in in their private channel.', flags: 64 } });
    }

    const deferOk = await interactionCallback(interaction, { type: 6 });
    if (!deferOk) return res.status(503).json({ error: 'Discord could not defer the approval.' });
    const result = await handleDiscordApproval({
      requestId: match[1], choice: match[2], discordUserId, channelId
    });
    const content = result.ok
      ? (result.status === 'discord_approved' ? `✅ ${result.username} approved this Money sign-in. Money will finish sign-in on the waiting device.` : `⛔ ${result.username} declined this Money sign-in.`)
      : `⚠️ ${result.message}`;
    await updateOriginal(interaction, content);
    return res.status(200).end();
  } catch (error) {
    console.error('Discord interaction failed:', error?.name || 'unknown');
    return res.status(400).json({ error: 'Discord interaction could not be processed.' });
  }
}

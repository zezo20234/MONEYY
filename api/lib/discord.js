const USERNAMES = new Set(['Zezo', 'Lilly', 'Asser']);
const DISCORD_API = 'https://discord.com/api/v10';

function parseUserConfig() {
  let config;
  try { config = JSON.parse(process.env.DISCORD_AUTH_USERS_JSON || '{}'); }
  catch { throw new Error('Discord user/channel configuration is invalid.'); }
  return config;
}

export function discordUserConfig(username) {
  if (!USERNAMES.has(username)) return null;
  const config = parseUserConfig()[username];
  if (!config || !/^\d{17,20}$/.test(String(config.userId || '')) || !/^\d{17,20}$/.test(String(config.channelId || ''))) return null;
  return { userId: String(config.userId), channelId: String(config.channelId) };
}

export function discordUsernameForChannel(channelId) {
  if (!/^\d{17,20}$/.test(String(channelId || ''))) return '';
  const config = parseUserConfig();
  for (const username of USERNAMES) {
    const target = config[username];
    if (String(target?.channelId || '') === String(channelId)) return username;
  }
  return '';
}

export async function postDiscordChannel(channelId, payload) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !/^\d{17,20}$/.test(String(channelId || ''))) throw new Error('Discord bot is not configured for this channel.');
  const response = await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) {
    console.error('Discord channel message failed:', response.status);
    throw new Error('Discord notification could not be delivered.');
  }
  return response.json().catch(() => ({}));
}

const WEBHOOK_ENV = Object.freeze({ Zezo: 'DISCORD_WEBHOOK_ZEZO', Lilly: 'DISCORD_WEBHOOK_LILLY', Asser: 'DISCORD_WEBHOOK_ASSER' });

function userWebhook(username) {
  const key = WEBHOOK_ENV[username];
  const url = key ? String(process.env[key] || '').trim() : '';
  if (!url) return '';
  if (!/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) {
    throw new Error(`The ${username} Discord webhook environment variable is invalid.`);
  }
  return url;
}

async function postUserWebhook(username, content) {
  const url = userWebhook(username);
  if (!url) throw new Error(`The ${username} Discord webhook is not configured.`);
  const response = await fetch(`${url}?wait=true`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Money', content: String(content || '').slice(0, 1900), allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) {
    console.error('Discord webhook delivery failed:', username, response.status);
    throw new Error(`Discord webhook delivery failed for ${username}.`);
  }
  return response.json().catch(() => ({}));
}

export async function sendDiscordUserMessage(username, content) {
  if (!USERNAMES.has(username)) throw new Error('Unknown Money user.');
  if (!String(content || '').trim()) return false;
  await postUserWebhook(username, content);
  return true;
}

export async function sendSignInApprovalCard({ requestId, username, deviceName, location, expiresAt }) {
  const target = discordUserConfig(username);
  if (!target) throw new Error(`Discord channel is not configured for ${username}.`);
  const text = [
    `**Money sign-in approval requested for ${username}**`,
    `Device: ${String(deviceName || 'Unknown device').slice(0, 180)}`,
    `Location: ${String(location || 'Unavailable').slice(0, 220)}`,
    `Expires: <t:${Math.floor(expiresAt / 1000)}:R>`,
    'Approve only if you started this sign-in.'
  ].join('\n');
  return postDiscordChannel(target.channelId, {
    content: text,
    allowed_mentions: { parse: [] },
    components: [{ type: 1, components: [
      { type: 2, style: 3, label: 'Accept', custom_id: `money-auth:${requestId}:accept` },
      { type: 2, style: 4, label: 'Decline', custom_id: `money-auth:${requestId}:decline` }
    ] }]
  });
}

export async function sendDiscordNotice(username, subject, lines, adminOnly = false) {
  const content = [`**Money security alert**`, String(subject || '').slice(0, 180), `Account: ${username}`, ...lines.map((line) => String(line || '').replace(/[<>]/g, '').slice(0, 240))].join('\n').slice(0, 1900);
  const targets = [...new Set(['Zezo', ...(!adminOnly && USERNAMES.has(username) ? [username] : [])])];
  const results = await Promise.allSettled(targets.map(async (target) => {
    if (userWebhook(target)) return postUserWebhook(target, content);
    const fallback = discordUserConfig(target);
    if (!fallback) throw new Error(`No Discord destination is configured for ${target}.`);
    return postDiscordChannel(fallback.channelId, { content, allowed_mentions: { parse: [] } });
  }));
  return results.every((result) => result.status === 'fulfilled');
}

export { DISCORD_API, USERNAMES };

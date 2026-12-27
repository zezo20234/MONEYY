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
  const admin = discordUserConfig('Zezo');
  if (!admin) throw new Error('Zezo Discord alert channel is not configured.');
  const assigned = !adminOnly && USERNAMES.has(username) ? discordUserConfig(username) : null;
  const targets = new Map([[admin.channelId, 'Zezo']]);
  if (assigned && assigned.channelId !== admin.channelId) targets.set(assigned.channelId, username);
  const content = [`**Money security alert**`, String(subject || '').slice(0, 180), `Account: ${username}`, ...lines.map((line) => String(line || '').replace(/[<>]/g, '').slice(0, 240))].join('\n').slice(0, 1900);
  const results = await Promise.allSettled([...targets.keys()].map((channelId) => postDiscordChannel(channelId, {
    content, allowed_mentions: { parse: [] }
  })));
  return results.every((result) => result.status === 'fulfilled');
}

export { DISCORD_API, USERNAMES };

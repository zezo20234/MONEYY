import { createSign } from 'node:crypto';

const PROJECT_ID = 'money-e560a';
const DB_URL = (process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com').replace(/\/$/, '');
const ALLOWED_USERS = new Set(['Zezo', 'Lilly', 'Asser']);
const RESEND_TEST_FROM = 'Money <onboarding@resend.dev>';
let accessToken = '';
let accessTokenExpiry = 0;
let zezoEmailCache = '';
let zezoEmailCacheExpiry = 0;
const sentEvents = new Map();
const publicEventLimits = new Map();

function clean(value, max = 100) {
  return String(value || '').replace(/[<>]/g, ' ').replace(/[\r\n]/g, ' ').trim().slice(0, max);
}
function readServiceAccount() {
  const encoded = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_B64;
  if (!encoded) throw new Error('Server Firebase credential is missing.');
  const account = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  if (account.project_id !== PROJECT_ID || !account.client_email || !account.private_key) {
    throw new Error('Server Firebase credential is invalid.');
  }
  return account;
}

function base64url(value) { return Buffer.from(value).toString('base64url'); }

async function getGoogleAccessToken() {
  if (accessToken && accessTokenExpiry > Date.now() + 60_000) return accessToken;
  const account = readServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  }))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(account.private_key).toString('base64url')}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(7000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error('Google service authorization failed.');
  accessToken = data.access_token;
  accessTokenExpiry = Date.now() + Number(data.expires_in || 3600) * 1000;
  return accessToken;
}

async function adminLookup(match) {
  const token = await getGoogleAccessToken();
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(match), signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) return null;
  const result = await response.json().catch(() => ({}));
  const user = result.users?.[0];
  if (!user) return null;
  let claims = {};
  try { claims = JSON.parse(user.customAttributes || '{}'); } catch { }
  return { uid: user.localId, email: user.email || '', username: claims.username || '', disabled: !!user.disabled };
}

async function verifyIdToken(idToken) {
  const apiKey = process.env.FIREBASE_API_KEY;
  if (!apiKey || typeof idToken !== 'string' || idToken.length > 8192) return null;
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }), signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) return null;
  const info = await response.json().catch(() => ({}));
  const account = info.users?.[0];
  const parts = idToken.split('.');
  if (!account || parts.length !== 3) return null;
  let claims;
  try { claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
  if (claims.aud !== PROJECT_ID || claims.iss !== `https://securetoken.google.com/${PROJECT_ID}` || claims.sub !== account.localId || Number(claims.exp) * 1000 <= Date.now()) return null;
  const user = await adminLookup({ localId: [account.localId] });
  if (!user || user.disabled || user.uid !== account.localId || !ALLOWED_USERS.has(user.username)) return null;
  return { ...user, authTime: Number(claims.auth_time) || 0 };
}

async function findZezoEmail() {
  if (zezoEmailCache && zezoEmailCacheExpiry > Date.now()) return zezoEmailCache;
  const token = await getGoogleAccessToken();
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:batchGet?maxResults=1000`, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) throw new Error('Firebase accounts could not be listed.');
  const data = await response.json().catch(() => ({}));
  const user = data.users?.find((item) => {
    try { return JSON.parse(item.customAttributes || '{}').username === 'Zezo'; } catch { return false; }
  });
  if (user?.email) zezoEmailCache = user.email;
  if (!zezoEmailCache) throw new Error('Zezo account email could not be found.');
  zezoEmailCacheExpiry = Date.now() + 10 * 60_000;
  return zezoEmailCache;
}

async function findUserDiscordWebhook(username) {
  if (!ALLOWED_USERS.has(username)) return '';
  const token = await getGoogleAccessToken();
  const url = new URL(`${DB_URL}/users/${encodeURIComponent(username)}/discordWebhook.json`);
  url.searchParams.set('access_token', token);
  const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!response.ok) return '';
  const webhook = await response.json().catch(() => '');
  return typeof webhook === 'string' && /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(webhook.trim())
    ? webhook.trim() : '';
}

function reserveEvent(key, now = Date.now()) {
  const previous = sentEvents.get(key);
  if (previous && now - previous < 24 * 60 * 60_000) return false;
  sentEvents.set(key, now);
  for (const [event, time] of sentEvents) if (now - time > 24 * 60 * 60_000) sentEvents.delete(event);
  return true;
}

async function sendMessage(subject, lines, userEmail = '', username = '', sendToDiscord = false) {
  const discordSucceeded = sendToDiscord ? await sendDiscordMessage(subject, lines, username) : false;
  let emailSucceeded = false;
  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    try {
      const zezoEmail = await findZezoEmail();
      const recipients = [...new Set([userEmail, zezoEmail].filter(Boolean))];
      const from = process.env.AUTH_EMAIL_FROM || RESEND_TEST_FROM;
      const body = { from, to: recipients, subject, text: lines.join('\n') };
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(7000)
      });
      if (response.ok) emailSucceeded = true;
      // Resend's test sender can reject sibling inboxes; still attempt Zezo's copy.
      else if (userEmail && userEmail.toLowerCase() !== zezoEmail.toLowerCase()) {
        const fallback = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, to: [zezoEmail] }), signal: AbortSignal.timeout(7000)
        });
        emailSucceeded = fallback.ok;
      }
    } catch (error) {
      console.error('Email alert delivery failed:', error?.name || 'unknown');
    }
  }
  if (!emailSucceeded && !discordSucceeded) throw new Error('Neither email nor Discord could deliver the notification.');
}

async function sendDiscordMessage(subject, lines, username) {
  const sharedWebhook = process.env.UPDATE_DISCORD_WEBHOOK;
  const recipients = [...new Set([username, 'Zezo'].filter((name) => ALLOWED_USERS.has(name)))];
  const content = `**Money account alert**\n${clean(subject, 150)}\nAssigned account: ${clean(username, 40)}\n${lines.map((line) => clean(line, 250)).join('\n')}`.slice(0, 1900);
  const delivered = new Set();
  const sentWebhooks = new Set();
  for (const name of recipients) {
    try {
      const personalWebhook = await findUserDiscordWebhook(name);
      if (!personalWebhook) continue;
      if (sentWebhooks.has(personalWebhook)) { delivered.add(name); continue; }
      const response = await fetch(personalWebhook, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(7000)
      });
      if (response.ok) { delivered.add(name); sentWebhooks.add(personalWebhook); }
      else console.error(`Discord delivery failed for ${name}:`, response.status);
    } catch (error) {
      console.error(`Discord delivery failed for ${name}:`, error?.name || 'unknown');
    }
  }
  const missing = recipients.filter((name) => !delivered.has(name));
  if (missing.length && sharedWebhook) {
    try {
      const response = await fetch(sharedWebhook, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(7000)
      });
      if (response.ok) for (const name of missing) delivered.add(name);
      else console.error('Shared Discord alert delivery failed:', response.status);
    } catch (error) {
      console.error('Shared Discord alert delivery failed:', error?.name || 'unknown');
    }
  }
  return recipients.length > 0 && recipients.every((name) => delivered.has(name));
}

function rateLimitPublic(key) {
  const now = Date.now();
  const last = publicEventLimits.get(key) || 0;
  if (now - last < 60_000) return false;
  publicEventLimits.set(key, now);
  return true;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};
  let user;
  let publicEmail = '';
  let publicType = '';

  if (body.type === 'passwordReset' || body.type === 'signInLinkRequested') {
    publicType = body.type;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return res.status(200).json({ ok: true });
    const ip = clean(req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'], 80).split(',')[0];
    if (!rateLimitPublic(`${publicType}:${ip}:${email}`)) return res.status(200).json({ ok: true });
    try { user = await adminLookup({ email: [email] }); } catch { return res.status(200).json({ ok: true }); }
    if (!user || user.disabled || !ALLOWED_USERS.has(user.username)) return res.status(200).json({ ok: true });
    publicEmail = user.email;
  } else {
    const authorization = req.headers?.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Sign in first.' });
    try { user = await verifyIdToken(token); } catch { user = null; }
    if (!user) return res.status(401).json({ error: 'Your sign-in expired. Sign in again.' });
  }

  let key;
  let subject;
  let lines;
  let userRecipient = publicEmail || user.email;
  if (publicType === 'passwordReset') {
    key = `passwordReset_${user.uid}_${Math.floor(Date.now() / 60000)}`;
    subject = `Money: ${user.username} requested a password reset`;
    lines = [`${user.username} requested a password reset email.`, 'Firebase sent the reset link directly to the account email address.', `Time: ${new Date().toISOString()}`];
  } else if (publicType === 'signInLinkRequested') {
    key = `signInLink_${user.uid}_${Math.floor(Date.now() / 60000)}`;
    subject = `Money: ${user.username} requested a sign-in link`;
    lines = [`${user.username} requested a passwordless sign-in link.`, 'The sign-in link itself is sent only to the account email.', `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'deviceLogin') {
    const deviceId = clean(body.deviceId, 80);
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(deviceId)) return res.status(400).json({ error: 'Invalid device.' });
    key = `device_${user.uid}_${deviceId}`;
    subject = `Money: ${user.username} signed in on a new device`;
    lines = [`${user.username} signed in on a new device.`, `Device: ${clean(body.deviceName, 60) || 'Unknown device'}`, `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'login') {
    if (!user.authTime) return res.status(400).json({ error: 'Invalid sign-in event.' });
    key = `login_${user.uid}_${user.authTime}`;
    const location = [clean(req.headers?.['x-vercel-ip-city'], 60), clean(req.headers?.['x-vercel-ip-country-region'], 60), clean(req.headers?.['x-vercel-ip-country'], 20)].filter(Boolean).join(', ') || 'Unavailable';
    subject = `Money: ${user.username} signed in`;
    lines = [`${user.username} signed in to Money.`, `Device: ${clean(body.deviceName, 60) || 'Unknown device'}`, `Approximate location: ${location}`, `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'largeTransaction') {
    const amount = Number(body.amount);
    const eventId = clean(body.eventId, 100);
    if (!(amount >= 15 && amount <= 1_000_000) || !/^[a-zA-Z0-9_-]{8,100}$/.test(eventId)) return res.status(400).json({ error: 'Invalid transaction alert.' });
    key = `purchase_${user.uid}_${eventId}`;
    subject = `Money: ${user.username} logged a purchase of ${amount} SAR`;
    lines = [`${user.username} logged a purchase of ${amount} SAR.`, `Details: ${clean(body.notes, 120) || 'Purchase'}`, `Category: ${clean(body.category, 40) || 'Unknown'}`, `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'accountCreated') {
    if (user.username !== 'Zezo') return res.status(403).json({ error: 'Only Zezo can report account provisioning.' });
    const newUsername = clean(body.username, 40);
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(newUsername)) return res.status(400).json({ error: 'Invalid account name.' });
    key = `account_${newUsername}_${Math.floor(Date.now() / 60000)}`;
    subject = `Money: new account ${newUsername} was created`;
    lines = [`A new Money account was created for ${newUsername}.`, `Created by: Zezo`, `Time: ${new Date().toISOString()}`];
    userRecipient = '';
  } else {
    return res.status(400).json({ error: 'Unsupported alert type.' });
  }

  if (!reserveEvent(key)) return res.status(200).json({ ok: true, duplicate: true });
  try {
    const discordAlert = ['passwordReset', 'signInLinkRequested', 'deviceLogin', 'login', 'largeTransaction', 'accountCreated'].includes(publicType || body.type);
    await sendMessage(subject, lines, userRecipient, user.username, discordAlert);
    return res.status(200).json({ ok: true });
  } catch (error) {
    sentEvents.delete(key);
    console.error('Email alert delivery failed:', error?.message || error?.name || 'unknown');
    return res.status(503).json({ error: 'Email notifications could not be delivered.' });
  }
}

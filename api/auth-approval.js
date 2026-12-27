import { createSign, randomBytes } from 'node:crypto';
import { discordUserConfig, sendSignInApprovalCard } from './lib/discord.js';

const PROJECT_ID = 'money-e560a';
const DB_URL = (process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com').replace(/\/$/, '');
const ALLOWED_USERS = new Set(['Zezo', 'Lilly', 'Asser']);
let serviceAccount;
let googleAccessToken;
let googleAccessTokenExpiresAt = 0;

function getServiceAccount() {
  if (serviceAccount) return serviceAccount;
  const encoded = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_B64;
  if (!encoded) throw new Error('Firebase Admin is not configured.');
  serviceAccount = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  if (serviceAccount.project_id !== PROJECT_ID) throw new Error('Firebase Admin project mismatch.');
  if (!serviceAccount.client_email || !serviceAccount.private_key) throw new Error('Firebase Admin credential is incomplete.');
  return serviceAccount;
}

function base64url(value) { return Buffer.from(value).toString('base64url'); }
async function getGoogleAccessToken() {
  if (googleAccessToken && googleAccessTokenExpiresAt > Date.now() + 60_000) return googleAccessToken;
  const account = getServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/userinfo.email',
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
  googleAccessToken = data.access_token;
  googleAccessTokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return googleAccessToken;
}

async function databaseRequest(path, method = 'GET', body, headers = {}) {
  const token = await getGoogleAccessToken();
  const url = new URL(`${DB_URL}/${path}.json`);
  url.searchParams.set('access_token', token);
  const response = await fetch(url, {
    method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(7000)
  });
  const value = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok && response.status !== 412) {
    const detail = typeof value?.error === 'string' ? value.error.replace(/[\r\n<>]/g, '').slice(0, 100) : 'Unknown response';
    throw new Error(`Realtime Database request failed (${response.status}): ${detail}`);
  }
  return { response, value, etag: response.headers.get('etag') };
}

function dbRef(path) {
  return {
    async get() { const result = await databaseRequest(path); return { val: () => result.value, forEach(callback) { if (result.value && typeof result.value === 'object') for (const [key, value] of Object.entries(result.value)) callback({ key, val: () => value }); } }; },
    async set(value) { await databaseRequest(path, 'PUT', value); },
    async update(value) { await databaseRequest(path, 'PATCH', value); },
    async remove() { await databaseRequest(path, 'DELETE'); },
    async transaction(updateFn) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const current = await databaseRequest(path, 'GET', undefined, { 'X-Firebase-ETag': 'true' });
        const next = updateFn(current.value);
        if (next === undefined) return { committed: false, snapshot: { val: () => current.value } };
        const written = await databaseRequest(path, 'PUT', next, { 'if-match': current.etag || 'null_etag' });
        if (written.response.status !== 412) return { committed: true, snapshot: { val: () => next } };
      }
      return { committed: false, snapshot: { val: () => null } };
    }
  };
}

async function lookupUser(match) {
  const token = await getGoogleAccessToken();
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(match), signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => ({}));
  const user = data.users?.[0];
  if (!user) return null;
  let customClaims = {};
  try { customClaims = JSON.parse(user.customAttributes || '{}'); } catch { }
  return { uid: user.localId, email: user.email, customClaims, disabled: !!user.disabled };
}

function createCustomToken(uid, claims) {
  const account = getServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({
    iss: account.client_email, sub: account.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now, exp: now + 3600, uid, claims
  }))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(account.private_key).toString('base64url')}`;
}

function clean(value, max = 100) {
  return String(value || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}
function cleanHeader(value, max = 80) {
  if (typeof value !== 'string') return '';
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { }
  return clean(decoded, max);
}
function validRequestId(value) { return typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value); }
function requestRef(requestId) { return dbRef(`authEmailLinkRequests/${requestId}`); }

async function removeExpiredRequests() {
  // Requests expire logically at their stored timestamp; avoid an indexed scan.
}

async function createRequest(req, body) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return { status: 400, error: 'Enter a valid account email.' };
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password || password.length > 512) return { status: 400, error: 'Enter your account password.' };
  const apiKey = process.env.FIREBASE_API_KEY;
  if (!apiKey) return { status: 503, error: 'Sign-in approval is temporarily unavailable.' };
  let user;
  try {
    const authResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }), signal: AbortSignal.timeout(7000)
    });
    if (!authResponse.ok) return { status: 401, error: 'Email or password is incorrect.' };
    const authResult = await authResponse.json();
    user = await lookupUser({ localId: [authResult.localId] });
  }
  catch { return { status: 503, error: 'Sign-in approval is temporarily unavailable.' }; }
  if (!user || String(user.email || '').toLowerCase() !== email) return { status: 401, error: 'Email or password is incorrect.' };
  const username = user.customClaims?.username;
  if (!ALLOWED_USERS.has(username) || user.disabled) return { status: 404, error: 'No Money account is linked to that email.' };

  const rateRef = dbRef(`authEmailLinkLimits/${user.uid}`);
  const now = Date.now();
  const rate = await rateRef.transaction((value) => {
    if (value?.lastRequestAt && now - value.lastRequestAt < 45_000) return;
    return { lastRequestAt: now };
  });
  if (!rate.committed) return { status: 429, error: 'Wait a moment before requesting another sign-in link.' };

  await removeExpiredRequests();
  const requestId = randomBytes(24).toString('base64url');
  const city = cleanHeader(req.headers?.['x-vercel-ip-city'], 60);
  const region = cleanHeader(req.headers?.['x-vercel-ip-country-region'], 60);
  const country = cleanHeader(req.headers?.['x-vercel-ip-country'], 20);
  let location = [city, region, country].filter(Boolean).join(', ') || 'Approximate location unavailable';
  const precise = body.preciseLocation || {};
  const latitude = Number(precise.latitude);
  const longitude = Number(precise.longitude);
  const accuracy = Number(precise.accuracy);
  if (Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100000) {
    const lat = latitude.toFixed(5);
    const lon = longitude.toFixed(5);
    location = `Device GPS ${lat}, ${lon} (accuracy ±${Math.round(accuracy)} m) · https://maps.google.com/?q=${lat},${lon}`;
  }
  const deviceName = clean(body.deviceName, 180) || 'Unknown device';
  const expiresAt = now + 10 * 60_000;
  await requestRef(requestId).set({
    uid: user.uid, username, status: 'pending', createdAt: now,
    expiresAt,
    deviceName,
    location
  });
  try {
    await sendSignInApprovalCard({ requestId, username, deviceName, location, expiresAt });
  } catch (error) {
    await requestRef(requestId).remove().catch(() => {});
    const reason = clean(error?.message || 'Discord delivery failed.', 160);
    console.error('Discord sign-in request delivery failed:', reason);
    return { status: 503, error: 'Discord sign-in approval is unavailable. Try again later.', reason };
  }
  return { status: 200, requestId };
}

async function getRequestDetails(body) {
  const requestId = body.requestId;
  if (!validRequestId(requestId)) return { status: 400, error: 'This sign-in link is invalid.' };
  const request = (await requestRef(requestId).get()).val();
  if (!request || request.expiresAt <= Date.now()) return { status: 410, error: 'This sign-in request expired. Request a new link from Money.' };
  return { status: 200, statusText: request.status, username: request.username, deviceName: request.deviceName, location: request.location, createdAt: request.createdAt };
}

async function declineRequest(body) {
  const requestId = body.requestId;
  if (!validRequestId(requestId)) return { status: 400, error: 'This sign-in link is invalid.' };
  const ref = requestRef(requestId);
  const result = await ref.transaction((value) => {
    if (!value || !['pending', 'discord_approved'].includes(value.status) || value.expiresAt <= Date.now()) return;
    return { ...value, status: 'declined', declinedAt: Date.now(), deviceName: null, location: null };
  });
  if (!result.committed) return { status: 409, error: 'This sign-in request was already handled.' };
  return { status: 200, ok: true };
}

export async function handleDiscordApproval({ requestId, choice, discordUserId, channelId }) {
  if (!validRequestId(requestId) || !['accept', 'decline'].includes(choice)) return { ok: false, message: 'This approval request is invalid.' };
  const initial = (await requestRef(requestId).get()).val();
  if (!initial || initial.expiresAt <= Date.now()) return { ok: false, message: 'This sign-in request expired.' };
  const target = discordUserConfig(initial.username);
  if (!target || target.userId !== String(discordUserId) || target.channelId !== String(channelId)) {
    return { ok: false, message: 'This private request is not assigned to this Discord account.' };
  }
  const nextStatus = choice === 'accept' ? 'discord_approved' : 'declined';
  const now = Date.now();
  const ref = requestRef(requestId);
  const result = await ref.transaction((value) => {
    if (!value || value.username !== initial.username || value.status !== 'pending' || value.expiresAt <= now) return;
    return { ...value, status: nextStatus, ...(choice === 'accept' ? { approvedAt: now } : { declinedAt: now, deviceName: null, location: null }) };
  });
  if (!result.committed) return { ok: false, message: 'This sign-in request was already handled or expired.' };
  return { ok: true, username: initial.username, status: nextStatus };
}

async function verifyApprovedRequest(body) {
  const requestId = body.requestId;
  if (!validRequestId(requestId)) return { status: 400, error: 'This sign-in request is invalid.' };
  const request = (await requestRef(requestId).get()).val();
  if (!request || request.status !== 'discord_approved' || request.expiresAt <= Date.now()) return { status: 401, error: 'This sign-in has not been approved in Discord or has expired.' };
  const ref = requestRef(requestId);
  try {
    const user = await lookupUser({ localId: [request.uid] });
    if (!user) return { status: 401, error: 'This account is not enabled for Money.' };
    const username = user.customClaims?.username;
    if (!ALLOWED_USERS.has(username) || user.disabled || user.uid !== request.uid || username !== request.username) return { status: 401, error: 'This account is not enabled for Money.' };
    const reserved = await ref.transaction((value) => {
      if (!value || value.status !== 'discord_approved' || value.expiresAt <= Date.now()) return;
      return { ...value, status: 'used', usedAt: Date.now() };
    });
    if (!reserved.committed) return { status: 409, error: 'This sign-in request was already used or expired.' };
    const customToken = createCustomToken(user.uid, { username });
    return { status: 200, customToken };
  } catch (error) {
    console.error('Discord approval sign-in exchange failed:', error?.name || 'unknown');
    return { status: 503, error: 'Could not finish sign-in. Start again.' };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = req.body || {};
    let result;
    if (body.action === 'request') result = await createRequest(req, body);
    else if (body.action === 'details') result = await getRequestDetails(body);
    else if (body.action === 'decline') result = await declineRequest(body);
    else if (body.action === 'verify') result = await verifyApprovedRequest(body);
    else result = { status: 400, error: 'Unsupported sign-in action.' };
    const { status, ...payload } = result;
    return res.status(status).json(payload);
  } catch (error) {
    let reason = 'Server-side Firebase authorization failed.';
    if (error?.message === 'Google service authorization failed.') reason = 'Google rejected the server credential.';
    else if (error?.message === 'Firebase Admin is not configured.') reason = 'The server credential is missing from Vercel.';
    else if (error?.message === 'Firebase Admin project mismatch.') reason = 'The server credential belongs to a different Firebase project.';
    else if (error?.message === 'Firebase Admin credential is incomplete.') reason = 'The server credential is incomplete.';
    else if (/^Realtime Database request failed \(\d+\): [\w ._-]+$/.test(error?.message || '')) reason = error.message;
    else if (error?.name === 'TimeoutError' || error?.name === 'AbortError') reason = 'Google or Firebase timed out.';
    console.error('Email approval request failed:', reason);
    return res.status(503).json({ error: 'Sign-in approval is temporarily unavailable.', reason });
  }
}

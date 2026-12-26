import { createHash, createHmac, createSign, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const PROJECT_ID = 'money-e560a';
const DB_URL = (process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com').replace(/\/$/, '');
const ALLOWED_USERS = new Set(['Zezo', 'Lilly', 'Asser']);
let codeSecret;
let serviceAccount;
let googleAccessToken;
let googleAccessTokenExpiresAt = 0;

function getServiceAccount() {
  if (serviceAccount) return serviceAccount;
  const encoded = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_B64;
  if (!encoded) throw new Error('Firebase Admin is not configured.');
  serviceAccount = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  if (serviceAccount.project_id !== PROJECT_ID) throw new Error('Firebase Admin project mismatch.');
  codeSecret = createHash('sha256').update(encoded).digest();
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
function codeHash(requestId, code) { return createHmac('sha256', codeSecret).update(`${requestId}:${code}`).digest(); }
function requestRef(requestId) { return dbRef(`authEmailLinkRequests/${requestId}`); }
function codeRef(requestId) { return dbRef(`authEmailLinkCodes/${requestId}`); }

async function removeExpiredRequests() {
  // Requests expire logically at their stored timestamp; avoid an indexed scan.
}

async function createRequest(req, body) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return { status: 400, error: 'Enter a valid account email.' };
  let user;
  try { user = await lookupUser({ email: [email] }); }
  catch { return { status: 503, error: 'Sign-in approval is temporarily unavailable.' }; }
  if (!user) return { status: 404, error: 'No Money account is linked to that email.' };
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
  const location = [city, region, country].filter(Boolean).join(', ') || 'Unavailable';
  await requestRef(requestId).set({
    email, uid: user.uid, username, status: 'pending', createdAt: now,
    expiresAt: now + 10 * 60_000,
    deviceName: clean(body.deviceName, 100) || 'Unknown device',
    location
  });
  return { status: 200, requestId };
}

async function getRequestDetails(body) {
  const requestId = body.requestId;
  if (!validRequestId(requestId)) return { status: 400, error: 'This sign-in link is invalid.' };
  const request = (await requestRef(requestId).get()).val();
  if (!request || request.expiresAt <= Date.now()) return { status: 410, error: 'This sign-in request expired. Request a new link from Money.' };
  return { status: 200, statusText: request.status, deviceName: request.deviceName, location: request.location, createdAt: request.createdAt };
}

async function approveRequest(body) {
  const requestId = body.requestId;
  const oobCode = typeof body.oobCode === 'string' ? body.oobCode : '';
  if (!validRequestId(requestId) || !oobCode || oobCode.length > 4096) return { status: 400, error: 'This sign-in link is invalid.' };
  const ref = requestRef(requestId);
  let request = (await ref.get()).val();
  if (!request || request.expiresAt <= Date.now()) return { status: 410, error: 'This sign-in request expired. Request a new link from Money.' };
  if (request.status !== 'pending') return { status: 409, error: 'This sign-in request was already handled. Request a new link from Money.' };
  let existing;
  try { existing = await lookupUser({ email: [request.email] }); }
  catch { return { status: 503, error: 'Sign-in approval is temporarily unavailable.' }; }
  if (!existing) return { status: 401, error: 'This email is not linked to a Money account.' };
  if (existing.uid !== request.uid || !ALLOWED_USERS.has(existing.customClaims?.username)) return { status: 401, error: 'This email is not linked to a Money account.' };

  const reserved = await ref.transaction((value) => {
    if (!value || value.status !== 'pending' || value.expiresAt <= Date.now()) return;
    return { ...value, status: 'checking' };
  });
  if (!reserved.committed) return { status: 409, error: 'This sign-in request was already handled.' };
  request = reserved.snapshot.val();

  try {
    const apiKey = process.env.FIREBASE_API_KEY;
    if (!apiKey) throw new Error('Firebase web API key is not configured.');
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: request.email, oobCode }),
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) {
      await ref.update({ status: 'pending' });
      return { status: 401, error: 'This email link is invalid or expired. Request a new link from Money.' };
    }
    const authResult = await response.json();
    if (authResult.localId !== request.uid) throw new Error('Email link account mismatch.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = Date.now();
    await codeRef(requestId).set({
      uid: request.uid, username: request.username,
      hash: codeHash(requestId, code).toString('hex'),
      createdAt: now, expiresAt: now + 5 * 60_000, attempts: 0
    });
    await ref.update({ status: 'approved', approvedAt: now, expiresAt: now + 5 * 60_000 });
    return { status: 200, code };
  } catch (error) {
    await codeRef(requestId).remove().catch(() => {});
    await ref.update({ status: 'pending' }).catch(() => {});
    console.error('Email-link approval failed:', error?.name || 'unknown');
    return { status: 503, error: 'Could not approve this sign-in. Try the link again.' };
  }
}

async function declineRequest(body) {
  const requestId = body.requestId;
  if (!validRequestId(requestId)) return { status: 400, error: 'This sign-in link is invalid.' };
  const ref = requestRef(requestId);
  const result = await ref.transaction((value) => {
    if (!value || !['pending', 'approved'].includes(value.status) || value.expiresAt <= Date.now()) return;
    return { ...value, status: 'declined', declinedAt: Date.now() };
  });
  if (!result.committed) return { status: 409, error: 'This sign-in request was already handled.' };
  await codeRef(requestId).remove().catch(() => {});
  return { status: 200, ok: true };
}

async function verifyCode(body) {
  const requestId = body.requestId;
  const code = typeof body.code === 'string' ? body.code : '';
  if (!validRequestId(requestId) || !/^\d{6}$/.test(code)) return { status: 400, error: 'Enter the 6-digit approval code.' };
  const request = (await requestRef(requestId).get()).val();
  if (!request || request.status !== 'approved' || request.expiresAt <= Date.now()) return { status: 401, error: 'This approval code expired. Request a new sign-in link.' };

  const ref = codeRef(requestId);
  let matchedUser = null;
  const expected = codeHash(requestId, code);
  const result = await ref.transaction((challenge) => {
    if (!challenge || challenge.used || challenge.expiresAt <= Date.now() || challenge.attempts >= 5) return;
    const stored = Buffer.from(challenge.hash || '', 'hex');
    if (stored.length === expected.length && timingSafeEqual(stored, expected)) {
      return { ...challenge, used: true, usedAt: Date.now() };
    }
    const attempts = Number(challenge.attempts || 0) + 1;
    return attempts >= 5 ? null : { ...challenge, attempts };
  });
  if (result.committed && result.snapshot.val()?.used) matchedUser = result.snapshot.val().uid;
  if (!result.committed || !matchedUser) return { status: 401, error: 'That code is incorrect or expired.' };

  try {
    const user = await lookupUser({ localId: [matchedUser] });
    if (!user) return { status: 401, error: 'This account is not enabled for Money.' };
    const username = user.customClaims?.username;
    if (!ALLOWED_USERS.has(username) || user.disabled || user.uid !== request.uid) return { status: 401, error: 'This account is not enabled for Money.' };
    await requestRef(requestId).update({ status: 'used', usedAt: Date.now() });
    const customToken = createCustomToken(user.uid, { username });
    await ref.remove().catch(() => {});
    return { status: 200, customToken };
  } catch (error) {
    console.error('Email-link code exchange failed:', error?.name || 'unknown');
    return { status: 503, error: 'Could not finish sign-in. Request a new link.' };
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
    else if (body.action === 'accept') result = await approveRequest(body);
    else if (body.action === 'decline') result = await declineRequest(body);
    else if (body.action === 'verify') result = await verifyCode(body);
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

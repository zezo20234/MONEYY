import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';

const PROJECT_ID = 'money-e560a';
const DB_URL = process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com';
const ALLOWED_USERS = new Set(['Zezo', 'Lilly', 'Asser']);
let app;
let codeSecret;

function adminApp() {
  if (app) return app;
  const encoded = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_B64;
  if (!encoded) throw new Error('Firebase Admin is not configured.');
  const serviceAccount = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  if (serviceAccount.project_id !== PROJECT_ID) throw new Error('Firebase Admin project mismatch.');
  codeSecret = createHash('sha256').update(encoded).digest();
  app = getApps().find((item) => item.name === 'money-email-approval') || initializeApp({
    credential: cert(serviceAccount), databaseURL: DB_URL
  }, 'money-email-approval');
  return app;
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
function requestRef(requestId) { return getDatabase(adminApp()).ref(`authEmailLinkRequests/${requestId}`); }
function codeRef(requestId) { return getDatabase(adminApp()).ref(`authEmailLinkCodes/${requestId}`); }

async function removeExpiredRequests() {
  const ref = getDatabase(adminApp()).ref('authEmailLinkRequests');
  const expired = await ref.orderByChild('expiresAt').endAt(Date.now()).limitToFirst(25).get();
  const updates = {};
  expired.forEach((child) => { updates[child.key] = null; });
  if (Object.keys(updates).length) await ref.update(updates);
}

async function createRequest(req, body) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return { status: 400, error: 'Enter a valid account email.' };
  let user;
  try { user = await getAuth(adminApp()).getUserByEmail(email); }
  catch { return { status: 404, error: 'No Money account is linked to that email.' }; }
  const username = user.customClaims?.username;
  if (!ALLOWED_USERS.has(username) || user.disabled) return { status: 404, error: 'No Money account is linked to that email.' };

  const rateRef = getDatabase(adminApp()).ref(`authEmailLinkLimits/${user.uid}`);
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
  try { existing = await getAuth(adminApp()).getUserByEmail(request.email); }
  catch { return { status: 401, error: 'This email is not linked to a Money account.' }; }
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
    const user = await getAuth(adminApp()).getUser(matchedUser);
    const username = user.customClaims?.username;
    if (!ALLOWED_USERS.has(username) || user.disabled || user.uid !== request.uid) return { status: 401, error: 'This account is not enabled for Money.' };
    await requestRef(requestId).update({ status: 'used', usedAt: Date.now() });
    const customToken = await getAuth(adminApp()).createCustomToken(user.uid, { username });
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
    console.error('Email approval request failed:', error?.name || 'unknown');
    return res.status(503).json({ error: 'Sign-in approval is temporarily unavailable.' });
  }
}

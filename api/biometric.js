import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server';

const PROJECT_ID = 'money-e560a';
const DB_URL = (process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com').replace(/\/$/, '');
const ALLOWED_USERS = new Set(['Zezo', 'Lilly', 'Asser']);
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const config = { api: { bodyParser: { sizeLimit: '64kb' } } };

function getAdmin() {
  const existing = getApps().find(app => app.name === 'money-biometric');
  if (existing) return existing;
  const encoded = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_B64;
  if (!encoded) throw new Error('Firebase Admin is not configured.');
  const serviceAccount = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  if (serviceAccount.project_id !== PROJECT_ID || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error('Firebase Admin credential is invalid.');
  }
  return initializeApp({ credential: cert(serviceAccount), databaseURL: DB_URL }, 'money-biometric');
}

function cleanName(value) {
  return String(value || '').replace(/[.#$\[\]/]/g, '').slice(0, 40);
}

function getOrigin(req) {
  const origin = req.headers?.origin;
  const host = String(req.headers?.host || '').toLowerCase();
  if (typeof origin !== 'string' || !host) throw new Error('Invalid origin.');
  const url = new URL(origin);
  if (url.host.toLowerCase() !== host || (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')) {
    throw new Error('Invalid origin.');
  }
  return { origin: url.origin, rpID: url.hostname };
}

async function authenticate(req) {
  const authorization = req.headers?.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token || token.length > 8192) return null;
  const auth = getAuth(getAdmin());
  const decoded = await auth.verifyIdToken(token, true);
  if (!['custom', 'password'].includes(decoded.firebase?.sign_in_provider)) return null;
  const username = cleanName(decoded.username);
  if (!ALLOWED_USERS.has(username)) return null;
  return { auth, uid: decoded.uid, username, email: decoded.email || `${username}@money.local` };
}

function accountRef(admin, uid) {
  // Keep WebAuthn keys and challenges in a server-only path. Realtime Database
  // rules intentionally have no client grant for authBiometric.
  return getDatabase(admin).ref(`authBiometric/${uid}`);
}

async function consumeChallenge(ref, action) {
  const result = await ref.child('challenge').transaction(value => {
    if (!value || value.action !== action || value.expiresAt <= Date.now() || value.consumed) return;
    return { ...value, consumed: true };
  });
  return result.committed ? result.snapshot.val() : null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await authenticate(req);
    if (!user) return res.status(401).json({ error: 'Sign in again to manage biometric unlock.' });
    const { origin, rpID } = getOrigin(req);
    const admin = getAdmin();
    const account = accountRef(admin, user.uid);
    const body = req.body || {};

    if (body.action === 'register-options') {
      const existing = (await account.child('credentials').get()).val() || {};
      const options = await generateRegistrationOptions({
        rpName: 'Money', rpID, userID: new TextEncoder().encode(user.uid),
        userName: user.email, userDisplayName: user.username,
        attestationType: 'none', supportedAlgorithmIDs: [-7, -257],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: Object.values(existing).map(item => ({ id: item.id, transports: item.transports || [] }))
      });
      await account.child('challenge').set({ action: 'register', challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS, consumed: false });
      return res.status(200).json(options);
    }

    if (body.action === 'register-verify') {
      const saved = await consumeChallenge(account, 'register');
      if (!saved) return res.status(410).json({ error: 'Setup expired. Start biometric setup again.' });
      const verification = await verifyRegistrationResponse({
        response: body.credential, expectedChallenge: saved.challenge,
        expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true
      });
      if (!verification.verified || !verification.registrationInfo) return res.status(400).json({ error: 'Device verification did not complete.' });
      const credential = verification.registrationInfo.credential;
      await account.child(`credentials/${credential.id}`).set({
        id: credential.id, publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter, transports: body.credential?.response?.transports || [],
        deviceType: verification.registrationInfo.credentialDeviceType,
        backedUp: verification.registrationInfo.credentialBackedUp,
        createdAt: Date.now()
      });
      await account.child('enabled').set(true);
      return res.status(200).json({ ok: true, enabled: true });
    }

    if (body.action === 'authentication-options') {
      const stored = (await account.child('credentials').get()).val() || {};
      if (body.credentialId && !/^[A-Za-z0-9_-]{20,200}$/.test(body.credentialId)) return res.status(400).json({ error: 'Invalid device credential.' });
      const credentials = body.credentialId
        ? (stored[body.credentialId] ? [stored[body.credentialId]] : [])
        : Object.values(stored);
      if (!credentials.length || (await account.child('enabled').get()).val() !== true) {
        return res.status(404).json({ error: 'Biometric unlock is not set up for this account.' });
      }
      const options = await generateAuthenticationOptions({
        rpID, allowCredentials: credentials.map(item => ({ id: item.id, transports: item.transports || [] })),
        userVerification: 'required'
      });
      await account.child('challenge').set({ action: 'authenticate', challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS, consumed: false });
      return res.status(200).json(options);
    }

    if (body.action === 'authentication-verify') {
      const saved = await consumeChallenge(account, 'authenticate');
      if (!saved) return res.status(410).json({ error: 'Unlock request expired. Try again.' });
      const response = body.credential;
      if (!/^[A-Za-z0-9_-]{20,200}$/.test(response?.id || '')) return res.status(400).json({ error: 'Invalid device credential.' });
      const stored = (await account.child(`credentials/${response.id}`).get()).val();
      if (!stored || !response || response.id !== stored.id) return res.status(401).json({ error: 'This device is not registered for biometric unlock.' });
      const verification = await verifyAuthenticationResponse({
        response, expectedChallenge: saved.challenge, expectedOrigin: origin, expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: stored.id,
          publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
          counter: Number(stored.counter) || 0,
          transports: stored.transports || []
        }
      });
      if (!verification.verified) return res.status(401).json({ error: 'Biometric verification failed.' });
      await account.child(`credentials/${stored.id}/counter`).set(verification.authenticationInfo.newCounter);
      await account.child(`credentials/${stored.id}/lastUsedAt`).set(Date.now());
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'disable') {
      const credentialId = String(body.credentialId || '');
      if (!credentialId || !/^[A-Za-z0-9_-]{20,200}$/.test(credentialId)) return res.status(400).json({ error: 'Invalid device credential.' });
      await account.child(`credentials/${credentialId}`).remove();
      const remaining = (await account.child('credentials').get()).val() || {};
      await account.child('enabled').set(Object.keys(remaining).length > 0);
      await account.child('challenge').remove();
      return res.status(200).json({ ok: true, enabled: Object.keys(remaining).length > 0 });
    }

    return res.status(400).json({ error: 'Unsupported biometric action.' });
  } catch (error) {
    console.error('Biometric request failed:', error?.name || 'unknown error');
    const message = error?.message === 'Firebase Admin is not configured.'
      ? 'Biometric service is not configured on the server.'
      : 'Biometric unlock could not complete. Try PIN unlock instead.';
    return res.status(503).json({ error: message });
  }
}

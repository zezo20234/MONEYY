import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';

const PROJECT_ID = 'money-e560a';
const DB_URL = process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com';
let app;

function adminApp() {
  if (app) return app;
  const encoded = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_B64;
  if (!encoded) throw new Error('Firebase Admin is not configured.');
  const serviceAccount = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  if (serviceAccount.project_id !== PROJECT_ID) throw new Error('Firebase Admin project mismatch.');
  app = getApps().find((item) => item.name === 'money-email-alerts') || initializeApp({
    credential: cert(serviceAccount), databaseURL: DB_URL
  }, 'money-email-alerts');
  return app;
}

const clean = (value, max = 100) => String(value || '').replace(/[<>\r\n]/g, ' ').trim().slice(0, max);

async function findZezoEmail() {
  const result = await getAuth(adminApp()).listUsers(1000);
  const zezo = result.users.find((user) => user.customClaims?.username === 'Zezo');
  return zezo?.email || null;
}

async function reserveEvent(uid, key) {
  const ref = getDatabase(adminApp()).ref(`emailAlertDedup/${uid}/${key}`);
  const now = Date.now();
  const result = await ref.transaction((value) => {
    if (value?.sentAt && now - value.sentAt < 24 * 60 * 60 * 1000) return;
    if (value?.pendingAt && now - value.pendingAt < 5 * 60 * 1000) return;
    return { pendingAt: now };
  });
  return result.committed ? ref : null;
}

async function sendAlert(subject, lines) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_EMAIL_FROM;
  if (!apiKey || !from) throw new Error('Email sender is not configured.');
  const to = await findZezoEmail();
  if (!to) throw new Error('Zezo email is not configured.');
  const text = lines.join('\n');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) {
    console.error('Admin email alert was rejected by the email provider:', response.status);
    throw new Error('Email provider could not deliver the alert.');
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const authorization = req.headers?.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in first.' });

  let user;
  try { user = await getAuth(adminApp()).verifyIdToken(token, true); }
  catch { return res.status(401).json({ error: 'Your sign-in expired. Sign in again.' }); }
  if (!['Zezo', 'Lilly', 'Asser'].includes(user.username)) return res.status(403).json({ error: 'Account is not enabled.' });

  const body = req.body || {};
  const username = user.username;
  let key;
  let subject;
  let lines;
  if (body.type === 'deviceLogin') {
    const deviceId = clean(body.deviceId, 80);
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(deviceId)) return res.status(400).json({ error: 'Invalid device.' });
    const deviceRef = getDatabase(adminApp()).ref(`users/${username}/devices/${deviceId}`);
    if ((await deviceRef.get()).exists()) return res.status(200).json({ ok: true, duplicate: true });
    key = `device_${deviceId}`;
    subject = `Money: ${username} signed in on a new device`;
    lines = [`${username} signed in on a new device.`, `Device: ${clean(body.deviceName, 60) || 'Unknown device'}`, `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'login') {
    const authTime = Number(user.auth_time);
    if (!Number.isFinite(authTime) || authTime <= 0) return res.status(400).json({ error: 'Invalid sign-in event.' });
    key = `login_${authTime}`;
    const location = [
      clean(req.headers?.['x-vercel-ip-city'], 60),
      clean(req.headers?.['x-vercel-ip-country-region'], 60),
      clean(req.headers?.['x-vercel-ip-country'], 20)
    ].filter(Boolean).join(', ') || 'Unavailable';
    subject = `Money: ${username} signed in`;
    lines = [`${username} signed in to Money.`, `Device: ${clean(body.deviceName, 60) || 'Unknown device'}`, `Approximate location: ${location}`, `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'largeTransaction') {
    const amount = Number(body.amount);
    const eventId = clean(body.eventId, 100);
    if (!(amount >= 100 && amount <= 1_000_000) || !/^[a-zA-Z0-9_-]{8,100}$/.test(eventId)) return res.status(400).json({ error: 'Invalid transaction alert.' });
    key = `purchase_${eventId}`;
    subject = `Money: ${username} logged a large purchase`;
    lines = [`${username} logged a purchase of ${amount} SAR.`, `Details: ${clean(body.notes, 120) || 'Purchase'}`, `Category: ${clean(body.category, 40) || 'Unknown'}`, `Time: ${new Date().toISOString()}`];
  } else if (body.type === 'accountCreated') {
    if (username !== 'Zezo') return res.status(403).json({ error: 'Only Zezo can report account provisioning.' });
    const newUsername = clean(body.username, 40);
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(newUsername)) return res.status(400).json({ error: 'Invalid account name.' });
    key = `account_${newUsername}_${Math.floor(Date.now() / 60000)}`;
    subject = `Money: new account ${newUsername} was created`;
    lines = [`A new Money account was created for ${newUsername}.`, `Created by: Zezo`, `Time: ${new Date().toISOString()}`];
  } else {
    return res.status(400).json({ error: 'Unsupported alert type.' });
  }

  let reservation;
  try {
    reservation = await reserveEvent(user.uid, key);
    if (!reservation) return res.status(200).json({ ok: true, duplicate: true });
    await sendAlert(subject, lines);
    await reservation.set({ sentAt: Date.now() });
    return res.status(200).json({ ok: true });
  } catch (error) {
    if (reservation) await reservation.remove().catch(() => {});
    console.error('Email alert delivery failed:', error?.name || 'unknown');
    return res.status(503).json({ error: 'Email alerts are not configured for delivery yet.' });
  }
}

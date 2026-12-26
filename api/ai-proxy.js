import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const FAST_MODEL = 'llama-3.1-8b-instant';
const VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
const commonReplyCache = new Map();
let disabledCache = { value: false, expiresAt: 0 };
const firebaseJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

async function verifyFirebaseToken(token) {
  const { payload } = await jwtVerify(token, firebaseJwks, {
    issuer: 'https://securetoken.google.com/money-e560a',
    audience: 'money-e560a'
  });
  return payload;
}

function isImageRequest(messages) {
  return messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part?.type === 'image_url'));
}

function getCommonGreeting(messages) {
  const userMessages = messages.filter((message) => message.role === 'user');
  if (userMessages.length !== 1 || typeof userMessages[0].content !== 'string') return null;
  const normalized = userMessages[0].content.trim().toLowerCase().replace(/[!.\s]+$/g, '');
  const replies = {
    hi: 'Hi! What can I help you with?',
    hello: 'Hello! What can I help you with?',
    hey: 'Hey! What can I help you with?',
    thanks: 'You’re welcome!',
    'thank you': 'You’re welcome!',
    ok: 'Okay!',
    'good morning': 'Good morning! What can I help you with?',
    'good evening': 'Good evening! What can I help you with?',
    'how are you': 'I’m doing well, thanks! How can I help?'
  };
  return replies[normalized] || null;
}

function cleanCache(now) {
  for (const [key, item] of commonReplyCache) if (item.expiresAt <= now) commonReplyCache.delete(key);
  while (commonReplyCache.size > 100) commonReplyCache.delete(commonReplyCache.keys().next().value);
}

function geminiContents(messages) {
  const system = messages.filter((message) => message.role === 'system').map((message) => String(message.content || '')).join('\n');
  const contents = messages.filter((message) => message.role !== 'system').map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: typeof message.content === 'string' ? [{ text: message.content }] : (message.content || []).map((part) => {
      if (part.type === 'image_url') {
        const dataUrl = part.image_url?.url || '';
        const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
        return match ? { inlineData: { mimeType: match[1], data: match[2] } } : { text: '[image unavailable]' };
      }
      return { text: String(part.text || '') };
    })
  }));
  return { contents, system };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authorization = req.headers?.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in to use the shared AI.' });

  let user;
  try {
    user = await verifyFirebaseToken(token);
  } catch {
    return res.status(401).json({ error: 'Your sign-in expired. Sign in again to use AI.' });
  }
  if (!['Zezo', 'Lilly', 'Asser'].includes(user.username)) {
    return res.status(403).json({ error: 'This account is not enabled for shared AI.' });
  }
  if (!['custom', 'password'].includes(user.firebase?.sign_in_provider)) {
    return res.status(401).json({ error: 'Sign in with your Money account before using shared AI.' });
  }

  const now = Date.now();
  if (disabledCache.expiresAt < now) {
    try {
      const databaseUrl = process.env.FIREBASE_DATABASE_URL || 'https://money-e560a-default-rtdb.firebaseio.com';
      const settingResponse = await fetch(`${databaseUrl}/appSettings/aiDisabled.json?auth=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(1500) });
      const settingValue = settingResponse.ok ? await settingResponse.json() : false;
      disabledCache = { value: settingValue === true, expiresAt: now + 5000 };
    } catch {
      disabledCache = { value: false, expiresAt: now + 1000 };
    }
  }
  if (disabledCache.value) return res.status(503).json({ error: 'Shared AI is temporarily turned off by Zezo.' });

  const { messages, provider = 'groq' } = req.body || {};
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
    return res.status(400).json({ error: 'Invalid AI message history.' });
  }
  if (Buffer.byteLength(JSON.stringify(messages), 'utf8') > 3_000_000) {
    return res.status(413).json({ error: 'That request is too large. Try a smaller image or shorter message.' });
  }
  if (!['groq', 'gemini'].includes(provider)) return res.status(400).json({ error: 'Unsupported AI provider.' });

  const hasImage = isImageRequest(messages);
  const commonGreeting = provider === 'groq' && !hasImage ? getCommonGreeting(messages) : null;
  const cacheKey = commonGreeting ? createHash('sha256').update(commonGreeting).digest('hex') : null;
  if (cacheKey) {
    cleanCache(now);
    const cached = commonReplyCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return res.status(200).json({ text: cached.text, cached: true });
    commonReplyCache.set(cacheKey, { text: commonGreeting, expiresAt: now + 60_000 });
    return res.status(200).json({ text: commonGreeting, cached: true });
  }

  try {
    let response;
    if (provider === 'gemini') {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) return res.status(503).json({ error: 'Shared AI is temporarily unavailable. Try again shortly.' });
      const { contents, system } = geminiContents(messages);
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}), generationConfig: { maxOutputTokens: 700, temperature: 0.4 } }),
        signal: AbortSignal.timeout(hasImage ? 12000 : 5000)
      });
    } else {
      const apiKey = process.env.GROQ_API_KEY;
      if (!apiKey) return res.status(503).json({ error: 'Shared AI is temporarily unavailable. Try again shortly.' });
      response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: hasImage ? VISION_MODEL : FAST_MODEL,
          messages,
          temperature: hasImage ? 0.2 : 0.35,
          max_tokens: hasImage ? 900 : 700
        }),
        signal: AbortSignal.timeout(hasImage ? 12000 : 2500)
      });
    }

    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after') || '5';
      res.setHeader('Retry-After', retryAfter);
      return res.status(429).json({ error: 'The shared AI is busy right now. Wait a few seconds and try again.' });
    }
    if (!response.ok) {
      console.warn('AI provider returned HTTP', response.status);
      return res.status(502).json({ error: 'The shared AI could not answer just now. Please try again.' });
    }

    const data = await response.json();
    const text = provider === 'gemini'
      ? (data?.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('')
      : (data?.choices?.[0]?.message?.content || '');
    if (!text) return res.status(502).json({ error: 'The shared AI returned an empty response. Try again.' });
    if (cacheKey) commonReplyCache.set(cacheKey, { text, expiresAt: now + 60_000 });
    return res.status(200).json({ text });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return res.status(504).json({ error: 'The shared AI took too long. Try a shorter question in a moment.' });
    }
    console.error('AI proxy request failed:', error?.name || 'unknown error');
    return res.status(502).json({ error: 'The shared AI is temporarily unavailable. Please try again.' });
  }
}

function cleanHeader(value, max = 80) {
  if (typeof value !== 'string') return '';
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { }
  return decoded.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  return res.status(200).json({
    city: cleanHeader(req.headers?.['x-vercel-ip-city']),
    region: cleanHeader(req.headers?.['x-vercel-ip-country-region']),
    country: cleanHeader(req.headers?.['x-vercel-ip-country'])
  });
}

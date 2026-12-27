// Keep UptimeRobot's unauthenticated health probe green, while scheduled
// Vercel Cron requests with CRON_SECRET run the protected reminder worker.
export default async function handler(req, res) {
  const hasAuthorization = !!(req.headers?.authorization || req.headers?.Authorization);
  if ((req.method === 'GET' || req.method === 'HEAD') && !hasAuthorization && req.query?.force !== '1') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, service: 'reminders' });
  }
  // Load the heavier Admin SDK worker only for authenticated scheduled runs.
  const { default: runReminderWorker } = await import('../reminders.js');
  return runReminderWorker(req, res);
}

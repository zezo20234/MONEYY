# Security

This project handles financial records. Keep all real account data private.

## Sensitive data

- Usernames, passwords, balances, transactions, goals, exports, backups, and database snapshots.
- Discord webhook URLs and AI provider keys (Groq, Gemini, or other providers).
- Firebase Admin service account JSON files, access tokens, and deployment credentials.
- Firebase Realtime Database URLs identify the project and are not secrets by themselves. Firebase web API keys are also client identifiers; they do not protect database contents.

Never commit `.env`, user exports, backups, webhook URLs, provider keys, service account files, or credentials. Use a password manager or the hosting provider's environment variable settings for private credentials.

## Firebase

The browser needs Firebase web configuration at runtime. Supply it through the server endpoint `/api/firebase-config` using `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`, and optionally `FIREBASE_MEASUREMENT_ID`. These values are delivered to browsers and must not be treated as secrets.

Protect data with Realtime Database Security Rules that deny access by default and grant only authenticated, per-user access. Do not store plaintext passwords in Realtime Database. Use Firebase Authentication and validate authorization in rules or trusted server code. Enable App Check, monitor audit logs, and keep least-privilege Admin SDK credentials only in server-side environment settings.

`database.rules.json` is the deployed Realtime Database rules source. Each account receives its `username` custom claim from the local migration script; users can access only their matching `users/<username>` record, and Zezo has the admin access used by the app. Other database paths remain denied unless they have an explicit authenticated rule. Deploy rule changes with `firebase deploy --only database --project money-e560a`.

Passwordless sign-in uses Firebase Authentication's built-in email-link flow. Enable the Email provider and Email link sign-in method in Firebase Authentication, and allow the deployed app domain in Authorized domains. The app sends a one-time link to a standalone white approval page that shows the requesting device and approximate location. Accepting consumes the Firebase link server-side and displays a short-lived six-digit code; the PWA exchanges that code for a Firebase custom token. The code is stored only as an HMAC, expires after five minutes, and permits up to five attempts. No Resend API key or sender domain is needed for this flow.

The Vercel reminder worker uses the server-only `FIREBASE_ADMIN_SERVICE_ACCOUNT_B64` environment variable and requires `Authorization: Bearer <CRON_SECRET>`. Never add that credential to browser code or repository files. `/api/reminders` and `/api/remiders` are health checks for UptimeRobot; they do not run the worker. Vercel Cron runs the protected worker at the schedule in `vercel.json`.

Email notification recipients use the email on each Firebase Auth account; users no longer configure a separate address in Settings. New-device, sign-in, and purchase alerts (15 SAR or more) are addressed to the assigned user's registered account email and Zezo's registered email. Password-reset and sign-in-link emails themselves go only to the account holder; the notification alert omits the reset/sign-in link. Discord alerts use the individual webhook stored for each account and also Zezo's webhook, with the shared `UPDATE_DISCORD_WEBHOOK` as a fallback; keep these channels private. `/api/email-alert` verifies signed-in Firebase tokens through the Firebase Auth REST API and uses the server-only Admin service account to look up account emails and Discord webhooks. Configure `RESEND_API_KEY` and, for delivery to multiple Outlook recipients, `AUTH_EMAIL_FROM` as Vercel production secrets. Resend's test sender only delivers to the Resend account owner's email, so a verified sending domain is required to deliver notification copies to the other account emails. New-account provisioning is currently admin-managed, so call the account-created alert after provisioning.

## If a secret was exposed

Assume it is compromised. Revoke or rotate the credential with its provider, review access logs, and remove it from the current source. Deleting a file from the latest commit does not remove earlier copies from Git history, forks, or caches. Coordinate a history rewrite for all collaborators, then force-push and ask collaborators to re-clone. Review GitHub secret scanning alerts.

## Project practices

- Keep `.env` and credential directories ignored; commit only placeholder examples.
- Do not commit real user records or exports.
- Review diffs and run secret scanning before publishing.
- Keep dependencies updated and review Firebase rules whenever data paths change.

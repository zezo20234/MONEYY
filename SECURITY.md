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

Sign-in uses the account password and requires approval from the matching account holder's Discord identity. The server verifies the password with Firebase Authentication but does not store or return its ID/refresh token. It sends a short-lived request with Accept and Decline buttons to that user's configured private channel. The Discord interaction endpoint verifies Discord's Ed25519 signature, then checks both the configured Discord user ID and channel ID before recording a decision. Only an approved request can mint a Firebase custom token. Zezo receives read-only sign-in notices in Zezo's private channel; those messages have no approval controls. The browser requests precise location only during a sign-in attempt; if location permission is denied, the alert labels the network-derived location as approximate. Request location/device details are scrubbed after the successful sign-in notice is sent. Password reset links use Firebase Authentication's normal email flow and are not copied to Discord.

The Vercel reminder worker uses the server-only `FIREBASE_ADMIN_SERVICE_ACCOUNT_B64` environment variable and requires `Authorization: Bearer <CRON_SECRET>`. Never add that credential to browser code or repository files. `/api/reminders` and `/api/remiders` are health checks for UptimeRobot; they do not run the worker. Vercel Cron runs the protected worker at the schedule in `vercel.json`.

Biometric unlock uses WebAuthn platform credentials. The browser sends Firebase ID tokens to `/api/biometric`; the server verifies registration and unlock signatures, requires user verification, and stores credential public keys and short-lived challenges under `authBiometric/<uid>`. That path has no client-side Realtime Database grant. The feature is a device app-lock convenience after Firebase sign-in; keep the PIN fallback available and never treat the biometric prompt alone as account authentication.

`DISCORD_BOT_TOKEN`, `DISCORD_APPLICATION_ID`, `DISCORD_APPLICATION_PUBLIC_KEY`, and `DISCORD_AUTH_USERS_JSON` must be configured as Vercel environment variables. The JSON maps each approved username to that person's Discord user ID and private channel ID. The bot needs only View Channels and Send Messages in those private channels; do not grant Administrator, Manage Server, or Manage Channels. Set each user's private webhook in the server-only `DISCORD_WEBHOOK_ZEZO`, `DISCORD_WEBHOOK_LILLY`, and `DISCORD_WEBHOOK_ASSER` variables. `/api/email-alert` sends purchase notices of 15 SAR or more to the assigned user's webhook and Zezo's webhook. Sign-in approval buttons continue to use the bot because Discord webhooks cannot handle interactive approval. Sign-in completion notices go to Zezo without controls. The Firebase password reset email goes only to the account holder.

## If a secret was exposed

Assume it is compromised. Revoke or rotate the credential with its provider, review access logs, and remove it from the current source. Deleting a file from the latest commit does not remove earlier copies from Git history, forks, or caches. Coordinate a history rewrite for all collaborators, then force-push and ask collaborators to re-clone. Review GitHub secret scanning alerts.

## Project practices

- Keep `.env` and credential directories ignored; commit only placeholder examples.
- Do not commit real user records or exports.
- Review diffs and run secret scanning before publishing.
- Keep dependencies updated and review Firebase rules whenever data paths change.

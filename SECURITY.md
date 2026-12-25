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

## If a secret was exposed

Assume it is compromised. Revoke or rotate the credential with its provider, review access logs, and remove it from the current source. Deleting a file from the latest commit does not remove earlier copies from Git history, forks, or caches. Coordinate a history rewrite for all collaborators, then force-push and ask collaborators to re-clone. Review GitHub secret scanning alerts.

## Project practices

- Keep `.env` and credential directories ignored; commit only placeholder examples.
- Do not commit real user records or exports.
- Review diffs and run secret scanning before publishing.
- Keep dependencies updated and review Firebase rules whenever data paths change.

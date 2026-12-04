# Developer Console Setup

## What This Is:
A separate API endpoint that allows AI/Developers to execute admin commands programmatically without using the UI.

## Why Two Systems:
1. **In-App Command Center** - For you (Zezo) to use through the UI
2. **Developer Console API** - For AI/Developers to call programmatically

## Setup Steps:

### 1. Add Environment Variable to Vercel
Go to Vercel → Settings → Environment Variables and add:
- **Name:** `DEV_CONSOLE_KEY`
- **Value:** Choose a secure password (e.g., `zezo-dev-secret-2024`)
- **Environments:** Production, Preview, Development
- Click Save

### 2. Add Firebase Service Account (if not already there)
The Dev Console needs Firebase Admin SDK access. If you don't have it:

1. Go to Firebase Console → Project Settings → Service Accounts
2. Click "Generate New Private Key"
3. Download the JSON file
4. Open it and copy the content
5. Add to Vercel as `FIREBASE_SERVICE_ACCOUNT` (paste the entire JSON)
6. Add `FIREBASE_DATABASE_URL` (your Firebase database URL, e.g., `https://your-project.firebaseio.com`)

### 3. Redeploy
In Vercel → Deployments → Redeploy

## How I Can Use It:

I can now call the API directly:

```javascript
POST /api/dev-console
{
  "command": "add 50 points to zezo",
  "apiKey": "your-dev-secret-key"
}
```

Response:
```json
{
  "success": true,
  "result": "✅ Added 50 points to zezo. New total: 50"
}
```

## Available Commands:

- `add [X] points to [username]` - Add reward points
- `set [hangout|savings|playstation] for [username] to [amount]` - Set balance
- `give [username] [amount] allowance` - Give allowance
- `transfer [amount] from [hangout|savings] to [hangout|savings] for [username]` - Transfer
- `reset week to [1-4]` - Reset week
- `set hangout limit to [amount]` - Set monthly limit
- `add goal [name] with target [amount]` - Add savings goal
- `delete last transaction for [username]` - Delete transaction

## Debugging the In-App Command Center:

If the in-app Command Center didn't work, check these:

1. **Open Browser Console** (F12)
2. **Try the command again**
3. **Look for errors** in the console - it will show detailed Firebase errors
4. **Common issues:**
   - Firebase permission denied
   - User doesn't exist
   - Network connection issue

The in-app Command Center uses the same Firebase functions as the rest of the app, so if regular purchases work, this should too.

## Security Notes:

- The API key protects against unauthorized access
- Only commands in the allowlist can be executed
- All actions are logged
- The Dev Console is separate from the main app Firebase client

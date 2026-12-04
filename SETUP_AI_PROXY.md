# AI Proxy Setup Instructions

## What you've done:
✅ Created `api/ai-proxy.js` - Serverless function that holds the API key
✅ Updated `vercel.json` - Added the new function to Vercel config
✅ Updated `index.html` - Frontend now tries proxy first, falls back to user key

## What you need to do now:

### 1. Get API Keys

**For Groq (FREE, faster):**
- Go to: https://console.groq.com/keys
- Create an account (free)
- Click "Create Key"
- Copy the key

**For Gemini (also has free tier):**
- Go to: https://aistudio.google.com/apikey
- Create an account
- Click "Create API Key"
- Copy the key

### 2. Add Keys to Vercel

1. Go to your Vercel dashboard: https://vercel.com/dashboard
2. Click on your project
3. Go to **Settings** → **Environment Variables**
4. Add these variables:

**Variable 1:**
- Name: `GROQ_API_KEY`
- Value: [paste your Groq key here]
- Environments: Production, Preview, Development (select all)
- Click "Save"

**Variable 2:**
- Name: `GEMINI_API_KEY`
- Value: [paste your Gemini key here]
- Environments: Production, Preview, Development (select all)
- Click "Save"

### 3. Redeploy

1. In Vercel, go to **Deployments**
2. Click the three dots (...) next to the latest deployment
3. Click **Redeploy**
4. Wait for it to finish

### 4. Test

1. Open your app
2. Go to Settings → AI Settings
3. You don't need to add your own key anymore!
4. The app will automatically use the shared key from the proxy
5. If the proxy fails (e.g., rate limit), it will fall back to user's own key

## How it works:

- **Normal flow:** App → Vercel Proxy → AI API (key hidden)
- **Fallback flow:** If proxy fails → App → User's own key → AI API
- **Security:** API key never exposed to users, only stored on Vercel server
- **Speed:** Vercel is fast, minimal latency added

## Monitoring:

You can check Vercel logs to see if the proxy is being used:
1. Go to your project in Vercel
2. Click **Functions** → **ai-proxy**
3. View logs to see requests and any errors

## Rate Limits:

Since all users share one key, you might hit rate limits. Solutions:
1. Upgrade to paid tier (Groq is very cheap)
2. Let users add their own keys as backup (already implemented)
3. Monitor usage in Vercel dashboard

## Troubleshooting:

**If AI doesn't work:**
1. Check Vercel logs for proxy errors
2. Make sure environment variables are set in ALL environments
3. Redeploy after adding variables
4. Users can still add their own keys as backup

**If you want to disable proxy:**
Just remove the environment variables from Vercel, and the app will automatically fall back to user keys.

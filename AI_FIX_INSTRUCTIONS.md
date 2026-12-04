# AI Fix Instructions

## Problem:
AI is returning 405 (Method Not Allowed) from the proxy and 401 (Invalid API Key) from direct calls.

## Solution (Choose One):

### Option 1: Use Your Own API Key (Quickest)

1. Get a free API key from Groq: https://console.groq.com/keys
2. Open the app
3. Go to Settings → AI Settings
4. Enter your API key
5. AI will work immediately

### Option 2: Deploy the Proxy to Vercel (For Shared Key)

1. Go to Vercel Dashboard → Your Project → Settings → Environment Variables
2. Add these variables:
   - **GROQ_API_KEY** = [your Groq key from https://console.groq.com/keys]
   - **GEMINI_API_KEY** = [your Gemini key from https://aistudio.google.com/apikey]
   - Select all environments (Production, Preview, Development)
3. Click Save
4. Go to Deployments → Redeploy
5. Wait for deployment to finish
6. AI will work with the shared key

## Rewards Changes Made:

✅ Crimson Night now costs 25 points (no longer free)
✅ Added 6 new titles (VIP Saver, Spending Legend, Budget Champion, Money Pro, Rising Star, Finance Expert)
✅ Added 9 new sounds (Pop, Slide, Tada, Boing, Blip, Zap, Click, Magic Sparkle, Arcade Coin, Ding Dong)
✅ Added 8 new effects (Starburst, Heart Rain, Fireworks, Sparkles, Bubbles, Lightning, Snowfall, Rainbow)
✅ Added 6 new themes (Sunset Blaze, Ocean Deep, Forest Mist, Midnight Purple, Neon City, Royal Gold)
✅ Added sound preview button - click "▶ Preview" to test sounds before buying

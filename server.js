import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fetch from 'node-fetch';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8080;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// AI Proxy endpoint
app.get('/api/firebase-config', (req, res) => {
    const config = {
        apiKey: process.env.FIREBASE_API_KEY,
        authDomain: process.env.FIREBASE_AUTH_DOMAIN,
        databaseURL: process.env.FIREBASE_DATABASE_URL,
        projectId: process.env.FIREBASE_PROJECT_ID,
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
        messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
        appId: process.env.FIREBASE_APP_ID,
        measurementId: process.env.FIREBASE_MEASUREMENT_ID
    };
    if (Object.entries(config).some(([key, value]) => key !== 'measurementId' && !value)) {
        return res.status(503).json({ error: 'Firebase web configuration is not set on the server.' });
    }
    res.set('Cache-Control', 'no-store').json(config);
});

app.post('/api/ai-proxy', async (req, res) => {
    try {
        const { provider, messages, model } = req.body;

        console.log('AI Proxy request:', { provider, model, messagesCount: messages?.length });

        if (!provider || !messages) {
            return res.status(400).json({ error: 'Provider and messages required' });
        }

        // Get API key from environment or config
        let apiKey;
        if (provider === 'groq') {
            apiKey = process.env.GROQ_API_KEY;
            if (!apiKey || apiKey === 'your_groq_api_key_here') {
                return res.status(400).json({ error: 'GROQ_API_KEY not configured on server. Please add your API key to .env file.' });
            }
        } else if (provider === 'gemini') {
            apiKey = process.env.GEMINI_API_KEY;
            if (!apiKey || apiKey === 'your_gemini_api_key_here') {
                return res.status(400).json({ error: 'GEMINI_API_KEY not configured on server. Please add your API key to .env file.' });
            }
        } else {
            return res.status(400).json({ error: 'Invalid provider' });
        }

        let response;
        let result;

        if (provider === 'groq') {
            response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: model || 'llama-3.1-70b-versatile',
                    messages: messages,
                    temperature: 0.7,
                    max_tokens: 500
                })
            });
            result = await response.json();
        } else if (provider === 'gemini') {
            // Convert messages to Gemini format
            const contents = messages.map(m => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }]
            }));

            response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model || 'gemini-pro'}:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    contents: contents
                })
            });
            result = await response.json();
        }

        if (!response.ok) {
            console.error('AI API error:', result);
            return res.status(response.status).json({ error: result.error?.message || 'API error' });
        }

        let aiResponse;
        if (provider === 'groq') {
            aiResponse = result.choices?.[0]?.message?.content || '';
        } else if (provider === 'gemini') {
            aiResponse = result.candidates?.[0]?.content?.parts?.[0]?.text || '';
        }

        console.log('AI Proxy success, response length:', aiResponse.length);
        res.json({ text: aiResponse });
    } catch (error) {
        console.error('AI proxy error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Serve static files (after API endpoints)
app.use(express.static(__dirname));

// Catch-all POST handler for Firebase and other APIs
app.use((req, res, next) => {
    if (req.method === 'POST') {
        console.log('POST request to:', req.path);
        console.log('Body:', req.body);

        // For Firebase requests, proxy to Firebase
        if (req.path.includes('.firebaseio.com') || req.path.includes('.googleapis.com')) {
            fetch(`https://${req.path.replace(/^\//, '')}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...req.headers
                },
                body: JSON.stringify(req.body)
            })
            .then(async response => {
                const data = await response.json();
                res.status(response.status).json(data);
            })
            .catch(error => {
                console.error('Proxy error:', error);
                res.status(500).json({ error: error.message });
            });
        } else {
            // Return mock success for other POST requests
            res.json({ success: true });
        }
    } else {
        next();
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`AI Proxy available at http://localhost:${PORT}/api/ai-proxy`);
});

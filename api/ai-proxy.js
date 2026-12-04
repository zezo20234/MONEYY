// Vercel serverless function to proxy AI requests
// This hides the API key from the client

export default async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { messages, model, provider } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Invalid messages format' });
    }

    // Get API key from environment variable
    const GROQ_API_KEY = process.env.GROQ_API_KEY;
    const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

    let response;

    if (provider === 'gemini') {
      if (!GEMINI_API_KEY) {
        return res.status(500).json({ error: 'Gemini API key not configured' });
      }

      // Gemini API call
      const geminiResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            contents: messages.map(msg => ({
              role: msg.role === 'user' ? 'user' : 'model',
              parts: [{ text: msg.content }]
            })),
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 2048,
            }
          })
        }
      );

      const geminiData = await geminiResponse.json();

      if (!geminiResponse.ok) {
        throw new Error(geminiData.error?.message || 'Gemini API error');
      }

      response = {
        text: geminiData.candidates?.[0]?.content?.parts?.[0]?.text || ''
      };

    } else {
      // Groq API call (default)
      if (!GROQ_API_KEY) {
        return res.status(500).json({ error: 'Groq API key not configured' });
      }

      const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model || 'llama-3.3-70b-versatile',
          messages: messages,
          temperature: 0.7,
          max_tokens: 2048,
        })
      });

      const groqData = await groqResponse.json();

      if (!groqResponse.ok) {
        throw new Error(groqData.error?.message || 'Groq API error');
      }

      response = {
        text: groqData.choices?.[0]?.message?.content || ''
      };
    }

    return res.status(200).json(response);

  } catch (error) {
    console.error('AI Proxy Error:', error);
    return res.status(500).json({
      error: error.message || 'Failed to generate AI response'
    });
  }
}

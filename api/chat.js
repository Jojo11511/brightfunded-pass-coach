const { handleCors } = require('./_utils');

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.status(400).json({ error: 'OPENAI_API_KEY missing' });
    return;
  }
  try {
    const payload = await parseBody(req);
    if (!payload || !Array.isArray(payload.messages)) {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }
    const body = JSON.stringify({
      model: payload.model || 'gpt-5.0-mini',
      ...payload,
      stream: true,
    });
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body,
    });
    if (!response.ok || !response.body) {
      const text = await response.text();
      throw new Error(`OpenAI error ${response.status}: ${text}`);
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const reader = response.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      res.write(value);
    }
    res.end();
  } catch (err) {
    console.error('[chat] error', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Chat request failed' });
    } else {
      res.end();
    }
  }
};

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(data || '{}');
        resolve(parsed);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

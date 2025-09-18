const { handleCors } = require('./_utils');

const ALLOWED = new Set(['/simple/price', '/coins/markets']);

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const endpoint = url.searchParams.get('path') || '/simple/price';
    if (!ALLOWED.has(endpoint)) {
      res.status(400).json({ error: 'Endpoint not allowed' });
      return;
    }
    const forward = new URL(`https://api.coingecko.com/api/v3${endpoint}`);
    url.searchParams.forEach((value, key) => {
      if (key !== 'path') forward.searchParams.append(key, value);
    });
    const headers = {};
    if (process.env.COINGECKO_API_KEY) {
      headers['x-cg-pro-api-key'] = process.env.COINGECKO_API_KEY;
    }
    const response = await fetch(forward, { headers });
    const text = await response.text();
    res.status(response.status).send(text);
  } catch (err) {
    console.error('[gecko] error', err);
    res.status(500).json({ error: 'Proxy failed' });
  }
};

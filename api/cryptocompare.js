const { handleCors } = require('./_utils');

const ALLOWED = new Set(['/data/pricemultifull', '/data/v2/news/']);

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const endpoint = url.searchParams.get('path') || '/data/pricemultifull';
    if (!ALLOWED.has(endpoint)) {
      res.status(400).json({ error: 'Endpoint not allowed' });
      return;
    }
    const forward = new URL(`https://min-api.cryptocompare.com${endpoint}`);
    url.searchParams.forEach((value, key) => {
      if (key !== 'path') forward.searchParams.append(key, value);
    });
    const headers = {};
    if (process.env.CRYPTOCOMPARE_KEY) {
      headers.Authorization = `Apikey ${process.env.CRYPTOCOMPARE_KEY}`;
    }
    const response = await fetch(forward, { headers });
    const text = await response.text();
    res.status(response.status).send(text);
  } catch (err) {
    console.error('[cryptocompare] error', err);
    res.status(500).json({ error: 'Proxy failed' });
  }
};

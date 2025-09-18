const { handleCors, safeNumber } = require('./_utils');

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const symbol = (url.searchParams.get('symbol') || 'BTCUSDT').toUpperCase();
    const response = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`);
    if (!response.ok) throw new Error(`Binance ${response.status}`);
    const data = await response.json();
    res.status(200).json({ symbol, price: safeNumber(data.price) });
  } catch (err) {
    console.error('[price-binance] error', err);
    res.status(500).json({ error: 'Unable to fetch price' });
  }
};

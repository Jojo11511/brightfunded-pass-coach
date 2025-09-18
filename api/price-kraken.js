const { handleCors, safeNumber } = require('./_utils');

function mapSymbol(symbol) {
  if (symbol.toUpperCase() === 'BTCUSDT') return 'XBTUSDT';
  return symbol.toUpperCase();
}

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const symbol = (url.searchParams.get('symbol') || 'BTCUSDT').toUpperCase();
    const krakenSymbol = mapSymbol(symbol);
    const response = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${krakenSymbol}`);
    if (!response.ok) throw new Error(`Kraken ${response.status}`);
    const json = await response.json();
    const result = json.result || {};
    const key = Object.keys(result)[0];
    if (!key) throw new Error('Symbol not found');
    const price = safeNumber(result[key].c?.[0]);
    res.status(200).json({ symbol, price });
  } catch (err) {
    console.error('[price-kraken] error', err);
    res.status(500).json({ error: 'Unable to fetch price' });
  }
};

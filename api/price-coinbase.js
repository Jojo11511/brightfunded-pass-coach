const { handleCors, safeNumber } = require('./_utils');

function normalizeProduct(symbol) {
  if (symbol.includes('-')) return symbol.toUpperCase();
  const base = symbol.slice(0, -3);
  const quote = symbol.slice(-3);
  return `${base}-${quote}`.toUpperCase();
}

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const symbol = normalizeProduct(url.searchParams.get('symbol') || 'BTC-USD');
    const response = await fetch(`https://api.exchange.coinbase.com/products/${symbol}/ticker`);
    if (!response.ok) throw new Error(`Coinbase ${response.status}`);
    const data = await response.json();
    res.status(200).json({ symbol, price: safeNumber(data.price) });
  } catch (err) {
    console.error('[price-coinbase] error', err);
    res.status(500).json({ error: 'Unable to fetch price' });
  }
};

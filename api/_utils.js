const caches = new Map();

function handleCors(req, res) {
  const allowed = process.env.CORS_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return true;
  }
  return false;
}

async function withCache(key, ttl, fn) {
  const now = Date.now();
  const cached = caches.get(key);
  if (cached && cached.expiry > now) {
    return cached.data;
  }
  const data = await fn();
  caches.set(key, { data, expiry: now + ttl });
  return data;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function safeNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

module.exports = {
  handleCors,
  withCache,
  clamp,
  safeNumber,
};

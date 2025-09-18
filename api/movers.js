const { handleCors, withCache, clamp, safeNumber } = require('./_utils');

const DEFAULT_WINDOWS = [60, 300, 900];
const DEFAULT_THRESHOLDS = { 60: 0.6, 300: 1.2, 900: 2.5 };
const priceHistory = new Map();
const volumeHistory = new Map();

const SOURCE_FETCHERS = {
  binance: fetchBinance,
  coincap: fetchCoincap,
  kraken: fetchKraken,
  coinbase: fetchCoinbase,
};

module.exports = async (req, res) => {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const url = new URL(req.url, 'http://localhost');
  const sourcesParam = url.searchParams.get('sources') || 'binance,coincap';
  const baseParam = url.searchParams.get('base') || 'USD,USDT';
  const limit = clamp(Number(url.searchParams.get('limit')) || 5, 2, 10);
  const windowsParam = url.searchParams.get('windows');
  const windows = windowsParam
    ? windowsParam
        .split(',')
        .map((value) => Number(value.trim()))
        .filter(Boolean)
    : DEFAULT_WINDOWS;
  const thresholdsParam = url.searchParams.get('thresholds');
  const thresholds = parseThresholds(thresholdsParam);
  const minVolume = safeNumber(url.searchParams.get('minVolume'), 0);
  const showParam = url.searchParams.get('show');
  const showSet = new Set(
    showParam
      ? showParam
          .split(',')
          .map((value) => value.trim().toLowerCase())
          .filter(Boolean)
      : ['bullish', 'bearish'],
  );
  const baseSet = new Set(
    baseParam
      .split(',')
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean),
  );

  const aggregated = new Map();
  const sources = sourcesParam
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter((value) => SOURCE_FETCHERS[value]);

  await Promise.all(
    sources.map(async (source) => {
      try {
        const entries = await SOURCE_FETCHERS[source]();
        entries.forEach((entry) => {
          if (!entry || !entry.base || !entry.quote) return;
          if (baseSet.size && !baseSet.has(entry.quote.toUpperCase())) return;
          if (minVolume && safeNumber(entry.volume24h) < minVolume) return;
          const key = `${entry.base.toUpperCase()}/${entry.quote.toUpperCase()}`;
          const wsKey = `${entry.base}${entry.quote}`.replace(/[^A-Z0-9]/gi, '').toUpperCase();
          const existing = aggregated.get(key) || {
            symbol: key,
            base: entry.base.toUpperCase(),
            quote: entry.quote.toUpperCase(),
            price: 0,
            vol_24h: 0,
            source_hits: new Set(),
            change_24h: entry.change24h ?? null,
            last_ts: entry.ts || Date.now(),
            ws_symbol: wsKey,
          };
          existing.price = safeNumber(entry.price) || existing.price;
          existing.vol_24h = Math.max(existing.vol_24h, safeNumber(entry.volume24h));
          if (entry.change24h !== undefined) existing.change_24h = entry.change24h;
          existing.source_hits.add(source);
          existing.last_ts = entry.ts || Date.now();
          aggregated.set(key, existing);
          appendHistory(wsKey, safeNumber(entry.price), entry.ts || Date.now());
          appendVolume(wsKey, safeNumber(entry.volume24h));
        });
      } catch (err) {
        console.error(`[movers] ${source} failed`, err);
      }
    }),
  );

  const results = Array.from(aggregated.values())
    .map((entry) => {
      const history = priceHistory.get(entry.ws_symbol) || [];
      const volumeSamples = volumeHistory.get(entry.ws_symbol) || [];
      const changeMap = {};
      windows.forEach((window) => {
        changeMap[window] = computeChange(history, window);
      });
      const volumeZ = computeVolumeZ(volumeSamples, entry.vol_24h);
      const momentum = computeMomentumScore(Object.values(changeMap), volumeZ);
      const direction = determineDirection(changeMap, thresholds);
      return {
        symbol: entry.symbol,
        ws_symbol: entry.ws_symbol,
        price: entry.price,
        vol_24h: entry.vol_24h,
        volume_z: Number(volumeZ.toFixed(2)),
        momentum_score: Number(momentum.toFixed(2)),
        change_1m: changeMap[60] ?? null,
        change_5m: changeMap[300] ?? null,
        change_15m: changeMap[900] ?? null,
        change_map: changeMap,
        change_24h: entry.change_24h,
        direction,
        source_hits: Array.from(entry.source_hits),
        last_ts: entry.last_ts,
      };
    })
    .filter((entry) => {
      if (!showSet.size) return true;
      if (showSet.has('bullish') && entry.direction === 'bullish') return true;
      if (showSet.has('bearish') && entry.direction === 'bearish') return true;
      return false;
    })
    .sort((a, b) => b.momentum_score - a.momentum_score)
    .slice(0, limit);

  res.status(200).json(results);
};

function appendHistory(symbol, price, ts) {
  if (!Number.isFinite(price)) return;
  const list = priceHistory.get(symbol) || [];
  list.push({ ts, price });
  while (list.length > 720) list.shift();
  const horizon = Date.now() - 30 * 60 * 1000;
  while (list.length && list[0].ts < horizon) list.shift();
  priceHistory.set(symbol, list);
}

function appendVolume(symbol, volume) {
  if (!Number.isFinite(volume)) return;
  const list = volumeHistory.get(symbol) || [];
  list.push(volume);
  while (list.length > 60) list.shift();
  volumeHistory.set(symbol, list);
}

function computeChange(history, windowSeconds) {
  if (!history || history.length < 2) return null;
  const latest = history[history.length - 1];
  const targetTs = latest.ts - windowSeconds * 1000;
  let base = history[0];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const sample = history[i];
    base = sample;
    if (sample.ts <= targetTs) break;
  }
  if (!base || !base.price) return null;
  return ((latest.price - base.price) / base.price) * 100;
}

function computeVolumeZ(history, currentVolume) {
  if (!history || history.length < 5) return 0;
  const values = history.slice(-30);
  values.push(currentVolume);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(values.length - 1, 1);
  const std = Math.sqrt(variance) || 1;
  return (currentVolume - mean) / std;
}

function computeMomentumScore(changes, volumeZ) {
  const maxChange = changes.reduce((max, value) => {
    if (value === null || value === undefined) return max;
    return Math.max(max, Math.abs(value));
  }, 0);
  const factor = 1 + Math.max(0, Math.min(2, volumeZ));
  return maxChange * factor;
}

function determineDirection(changeMap, thresholds) {
  let bullish = false;
  let bearish = false;
  Object.entries(thresholds).forEach(([window, threshold]) => {
    const thresholdValue = safeNumber(threshold, NaN);
    if (!Number.isFinite(thresholdValue) || thresholdValue < 0) return;
    const change = changeMap[window];
    if (!Number.isFinite(change)) return;
    if (change >= thresholdValue) bullish = true;
    if (change <= -thresholdValue) bearish = true;
  });
  if (bullish) return 'bullish';
  if (bearish) return 'bearish';
  return 'neutral';
}

function parseThresholds(param) {
  const thresholds = { ...DEFAULT_THRESHOLDS };
  if (!param) return thresholds;
  param
    .split(',')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .forEach((chunk) => {
      const [windowPart, valuePart] = chunk.split(':');
      if (!windowPart || !valuePart) return;
      const windowSeconds = Number(windowPart.trim());
      if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) return;
      const thresholdValue = safeNumber(valuePart, NaN);
      if (!Number.isFinite(thresholdValue) || thresholdValue < 0) return;
      thresholds[windowSeconds] = thresholdValue;
    });
  return thresholds;
}

async function fetchCoincap() {
  return withCache('coincap', 30_000, async () => {
    const response = await fetch('https://api.coincap.io/v2/assets?limit=200');
    if (!response.ok) throw new Error(`CoinCap ${response.status}`);
    const json = await response.json();
    return (json.data || []).map((asset) => ({
      base: asset.symbol,
      quote: 'USD',
      price: safeNumber(asset.priceUsd),
      volume24h: safeNumber(asset.volumeUsd24Hr),
      change24h: safeNumber(asset.changePercent24Hr),
      ts: Date.now(),
    }));
  }).catch((err) => {
    console.error('[movers] coincap error', err);
    return [];
  });
}

async function fetchBinance() {
  return withCache('binance', 25_000, async () => {
    const response = await fetch('https://api.binance.com/api/v3/ticker/24hr');
    if (!response.ok) throw new Error(`Binance ${response.status}`);
    const data = await response.json();
    return data
      .filter((ticker) => typeof ticker.symbol === 'string' && ticker.symbol.endsWith('USDT'))
      .map((ticker) => ({
        base: ticker.symbol.replace('USDT', ''),
        quote: 'USDT',
        price: safeNumber(ticker.lastPrice),
        volume24h: safeNumber(ticker.quoteVolume),
        change24h: safeNumber(ticker.priceChangePercent),
        ts: Date.now(),
      }));
  }).catch((err) => {
    console.error('[movers] binance error', err);
    return [];
  });
}

async function fetchCoinbase() {
  return withCache('coinbase', 45_000, async () => {
    const response = await fetch('https://api.exchange.coinbase.com/products');
    if (!response.ok) throw new Error(`Coinbase ${response.status}`);
    const products = await response.json();
    const filtered = products
      .filter((product) => ['USD', 'USDT'].includes(product.quote_currency))
      .slice(0, 25);
    const ticks = await Promise.all(
      filtered.map(async (product) => {
        try {
          const tickerRes = await fetch(`https://api.exchange.coinbase.com/products/${product.id}/ticker`);
          if (!tickerRes.ok) return null;
          const ticker = await tickerRes.json();
          return {
            base: product.base_currency,
            quote: product.quote_currency,
            price: safeNumber(ticker.price),
            volume24h: safeNumber(ticker.volume) * safeNumber(ticker.price),
            ts: Date.now(),
          };
        } catch (err) {
          return null;
        }
      }),
    );
    return ticks.filter(Boolean);
  }).catch((err) => {
    console.error('[movers] coinbase error', err);
    return [];
  });
}

async function fetchKraken() {
  return withCache('kraken', 45_000, async () => {
    const pairs = ['XBTUSDT', 'ETHUSDT', 'SOLUSDT', 'ADAUSDT', 'XRPUSDT'];
    const response = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${pairs.join(',')}`);
    if (!response.ok) throw new Error(`Kraken ${response.status}`);
    const json = await response.json();
    const result = json.result || {};
    return Object.entries(result).map(([pair, data]) => {
      const base = pair.replace('USDT', '').replace('XBT', 'BTC');
      return {
        base,
        quote: 'USDT',
        price: safeNumber(data.c?.[0]),
        volume24h: safeNumber(data.v?.[1]) * safeNumber(data.c?.[0]),
        ts: Date.now(),
      };
    });
  }).catch((err) => {
    console.error('[movers] kraken error', err);
    return [];
  });
}

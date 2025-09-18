export function percentChange(latest, previous) {
  if (!previous || previous === 0) return 0;
  return ((latest - previous) / previous) * 100;
}

export function zScore(values) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(values.length - 1, 1);
  const std = Math.sqrt(variance) || 1;
  return (values[values.length - 1] - mean) / std;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function updateHistory(store, symbol, price, maxSamples = 180) {
  if (!store[symbol]) {
    store[symbol] = [];
  }
  const now = Date.now();
  store[symbol].push({ ts: now, price: Number(price) });
  while (store[symbol].length > maxSamples) {
    store[symbol].shift();
  }
  const horizon = now - 20 * 60 * 1000;
  while (store[symbol].length && store[symbol][0].ts < horizon) {
    store[symbol].shift();
  }
  return store[symbol];
}

export function getWindowChange(history, windowSeconds) {
  if (!history || history.length < 2) return null;
  const now = history[history.length - 1];
  const target = now.ts - windowSeconds * 1000;
  let candidate = history[0];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const sample = history[i];
    candidate = sample;
    if (sample.ts <= target) break;
  }
  if (!candidate || !candidate.price) return null;
  return percentChange(now.price, candidate.price);
}

export function computeMomentumScore(changes, volumeZ) {
  const windowMax = Math.max(...changes.map((value) => Math.abs(value || 0)));
  return windowMax * (1 + clamp(volumeZ, 0, 2));
}

export function summarizeMomentum(history, windows, volumeSamples = [], currentVolume = 0) {
  const changeMap = {};
  const changes = [];
  windows.forEach((windowSeconds) => {
    const change = getWindowChange(history, windowSeconds);
    changeMap[windowSeconds] = change;
    if (typeof change === 'number') {
      changes.push(change);
    }
  });
  const volumeZ = volumeSamples.length > 1 ? zScore([...volumeSamples, currentVolume]) : 0;
  const score = computeMomentumScore(changes, volumeZ);
  return { changeMap, volumeZ, score };
}

export function deriveDirection(changeMap, thresholds) {
  const { 60: one, 300: five, 900: fifteen } = thresholds;
  const c1 = changeMap[60] ?? 0;
  const c5 = changeMap[300] ?? 0;
  const c15 = changeMap[900] ?? 0;
  if (c1 >= one || c5 >= five || c15 >= fifteen) {
    return 'bullish';
  }
  if (c1 <= -one || c5 <= -five || c15 <= -fifteen) {
    return 'bearish';
  }
  return 'neutral';
}

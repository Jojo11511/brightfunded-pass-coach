const STORAGE_KEY = 'cmcc.state.v1';

const DEFAULT_STATE = {
  results: 5,
  show: {
    bullish: true,
    bearish: true,
  },
  windows: {
    60: true,
    300: true,
    900: true,
  },
  thresholds: {
    60: 0.6,
    300: 1.2,
    900: 2.5,
  },
  minVolume: 5000000,
  bases: {
    USD: true,
    USDT: true,
  },
  sources: {
    binance: true,
    coincap: true,
    kraken: false,
    coinbase: false,
    gecko: false,
  },
  watchlist: [],
  screeners: [],
  autosubscribe: true,
  theme: 'dark',
  timezone: 'local',
  resetHour: '18:00',
  apiFlags: {
    hasOpenAI: false,
    hasCoinGecko: false,
    hasCryptoCompare: false,
  },
  brightfunded: {
    preset: '25k',
    presets: {
      '25k': { accountSize: 25000, phase1Target: 0.08, phase2Target: 0.05 },
      '50k': { accountSize: 50000, phase1Target: 0.08, phase2Target: 0.05 },
    },
    firm: {
      dailyMax: 0.05,
      totalMax: 0.1,
    },
    personalDailyCapPct: 0.6,
    risk: {
      base: 0.5,
      min: 0.25,
      max: 0.75,
    },
    trades: [],
  },
};

let state = loadState();
const listeners = new Set();

function deepMerge(target, patch) {
  const output = Array.isArray(target) ? [...target] : { ...target };
  if (!patch || typeof patch !== 'object') {
    return output;
  }
  Object.keys(patch).forEach((key) => {
    const value = patch[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      output[key] = deepMerge(target[key] ?? {}, value);
    } else {
      output[key] = Array.isArray(value) ? value.slice() : value;
    }
  });
  return output;
}

function loadState() {
  if (typeof localStorage === 'undefined') {
    return structuredClone(DEFAULT_STATE);
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    if (parsed.base && !parsed.bases) {
      parsed.bases = {
        USD: parsed.base.includes('USD'),
        USDT: parsed.base.includes('USDT'),
      };
      delete parsed.base;
    }
    return deepMerge(DEFAULT_STATE, parsed);
  } catch (err) {
    console.warn('[state] failed to load state', err);
    return structuredClone(DEFAULT_STATE);
  }
}

function persist() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('[state] failed to persist', err);
  }
}

function notify() {
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch (err) {
      console.error('[state] listener error', err);
    }
  });
}

export function getState() {
  return state;
}

export function setState(updater) {
  const next = typeof updater === 'function' ? updater(state) : updater;
  state = deepMerge(state, next);
  persist();
  notify();
}

export function subscribe(listener) {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
}

export function resetState() {
  state = structuredClone(DEFAULT_STATE);
  persist();
  notify();
}

export function addToWatchlist(symbol) {
  setState((current) => {
    if (current.watchlist.includes(symbol)) return {};
    return { watchlist: [...current.watchlist, symbol] };
  });
}

export function removeFromWatchlist(symbol) {
  setState((current) => ({
    watchlist: current.watchlist.filter((item) => item !== symbol),
  }));
}

export function toggleSource(source) {
  setState((current) => ({
    sources: {
      ...current.sources,
      [source]: !current.sources[source],
    },
  }));
}

export function saveScreener(preset) {
  setState((current) => ({
    screeners: [...current.screeners.filter((item) => item.name !== preset.name), preset],
  }));
}

export function deleteScreener(name) {
  setState((current) => ({
    screeners: current.screeners.filter((item) => item.name !== name),
  }));
}

export function saveBrightFunded(config) {
  setState({ brightfunded: config });
}

export function importState(serialized) {
  try {
    const data = JSON.parse(serialized);
    state = deepMerge(DEFAULT_STATE, data);
    persist();
    notify();
    return true;
  } catch (err) {
    console.error('[state] import failed', err);
    return false;
  }
}

export function exportState() {
  return JSON.stringify(state, null, 2);
}

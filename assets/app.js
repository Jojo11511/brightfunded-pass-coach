import { getState, setState, subscribe, addToWatchlist, removeFromWatchlist, toggleSource, saveScreener, deleteScreener, resetState } from './state.js';
import { renderSparkline, fmtCurrency, createChip, buildSection, spinner, el, emptyState } from './ui.js';
import { updateHistory, summarizeMomentum, deriveDirection } from './momentum.js';
import { renderCoach } from './brightfunded.js';
import { initAI } from './ai.js';

const priceHistory = {};
const volumeSamples = {};
let currentMovers = [];
let moverElements = new Map();
let ws;
let wsActive = false;
let reloadTimer;

const MOVERS_ROOT = document.getElementById('movers-list');
const MOVERS_EMPTY = document.getElementById('movers-empty');
const FILTERS_ROOT = document.getElementById('filters-panel');
const WATCHLIST_ROOT = document.getElementById('watchlist-panel');
const SCREENER_ROOT = document.getElementById('screener-root');
const SETTINGS_ROOT = document.getElementById('settings-root');
const COACH_ROOT = document.getElementById('coach-root');
const CHAT_FORM = document.getElementById('chat-form');

init();

function init() {
  setupTabs();
  setupGlobalControls();
  initAI({
    form: CHAT_FORM,
    input: document.getElementById('chat-input'),
    upload: document.getElementById('chat-upload'),
    messages: document.getElementById('chat-messages'),
    clearButton: document.getElementById('clear-chat'),
    contextRoot: document.getElementById('chat-context'),
  });
  subscribe((state) => {
    document.getElementById('results-count').value = String(state.results);
    renderFilters(state);
    renderWatchlist(state);
    renderScreener(state);
    renderSettings(state);
    renderCoach(COACH_ROOT);
    scheduleMoversReload();
    if (state.autosubscribe && !wsActive) {
      connectStreams();
    }
    if (!state.autosubscribe && wsActive && ws) {
      wsActive = false;
      ws.close();
      document.getElementById('toggle-ws').textContent = 'Start Streams';
    }
  });
  scheduleMoversReload();
}

function setupTabs() {
  const buttons = document.querySelectorAll('.tab-button');
  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      const target = button.dataset.tab;
      document.querySelectorAll('.tab-panel').forEach((panel) => panel.classList.remove('active'));
      document.querySelectorAll('.tab-button').forEach((btn) => btn.classList.remove('active'));
      document.getElementById(target).classList.add('active');
      button.classList.add('active');
      if (target === 'tab-coach') {
        renderCoach(COACH_ROOT);
      }
    });
  });
}

function setupGlobalControls() {
  document.getElementById('results-count').addEventListener('change', (event) => {
    setState({ results: Number(event.target.value) });
  });
  document.getElementById('refresh-movers').addEventListener('click', () => loadMovers());
  document.getElementById('toggle-ws').addEventListener('click', toggleStreams);
}

function toggleStreams() {
  if (wsActive) {
    wsActive = false;
    if (ws) ws.close();
    document.getElementById('toggle-ws').textContent = 'Start Streams';
    return;
  }
  connectStreams();
}

function connectStreams() {
  if (wsActive) return;
  wsActive = true;
  document.getElementById('toggle-ws').textContent = 'Stop Streams';
  try {
    ws = new WebSocket('wss://stream.binance.com:9443/ws/!miniTicker@arr');
    ws.addEventListener('message', (event) => {
      const payload = JSON.parse(event.data);
      if (!Array.isArray(payload)) return;
      payload.forEach((ticker) => {
        const symbol = `${ticker.s}`;
        const price = Number(ticker.c);
        const volume = Number(ticker.q);
        const history = updateHistory(priceHistory, symbol, price, 200);
        if (!volumeSamples[symbol]) volumeSamples[symbol] = [];
        volumeSamples[symbol].push(volume);
        if (volumeSamples[symbol].length > 30) volumeSamples[symbol].shift();
        updateCard(symbol, history);
      });
    });
    ws.addEventListener('close', () => {
      wsActive = false;
      document.getElementById('toggle-ws').textContent = 'Start Streams';
      if (getState().autosubscribe) {
        setTimeout(connectStreams, 3000);
      }
    });
  } catch (err) {
    console.error('Failed to connect WS', err);
  }
}

function scheduleMoversReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => loadMovers(), 200);
}

async function loadMovers() {
  const state = getState();
  const sources = Object.entries(state.sources)
    .filter(([, enabled]) => enabled)
    .map(([name]) => name)
    .join(',');
  if (!sources) {
    MOVERS_ROOT.innerHTML = '';
    MOVERS_EMPTY.classList.remove('hidden');
    MOVERS_EMPTY.textContent = 'Enable at least one data source to view movers.';
    return;
  }
  MOVERS_EMPTY.classList.add('hidden');
  MOVERS_ROOT.innerHTML = '';
  MOVERS_ROOT.appendChild(spinner('Fetching movers...'));
  try {
    const params = new URLSearchParams();
    params.set('sources', sources);
    const baseList = Object.entries(state.bases || { USD: true, USDT: true })
      .filter(([, enabled]) => enabled)
      .map(([name]) => name);
    if (baseList.length) {
      params.set('base', baseList.join(','));
    }
    params.set('limit', state.results);
    const windows = Object.entries(state.windows)
      .filter(([, enabled]) => enabled)
      .map(([value]) => value)
      .join(',');
    if (windows) params.set('windows', windows);
    const thresholds = Object.entries(state.thresholds)
      .map(([window, value]) => `${window}:${Number(value)}`)
      .join(',');
    if (thresholds) {
      params.set('thresholds', thresholds);
    }
    params.set('minVolume', state.minVolume);
    params.set('show', [state.show.bullish ? 'bullish' : null, state.show.bearish ? 'bearish' : null].filter(Boolean).join(','));
    const response = await fetch(`/api/movers?${params.toString()}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    currentMovers = Array.isArray(data) ? data : [];
    renderMovers(currentMovers, state);
  } catch (err) {
    MOVERS_ROOT.innerHTML = '';
    MOVERS_ROOT.appendChild(emptyState('Unable to load movers right now. Try again shortly.'));
    console.error(err);
  }
}

function renderMovers(movers, state) {
  MOVERS_ROOT.innerHTML = '';
  moverElements = new Map();
  if (!movers.length) {
    MOVERS_EMPTY.classList.remove('hidden');
    MOVERS_EMPTY.textContent = 'No movers hit your thresholds. Adjust filters to widen the scan.';
    return;
  }
  MOVERS_EMPTY.classList.add('hidden');
  movers.forEach((mover) => {
    const key = getSymbolKey(mover);
    const history = updateHistory(priceHistory, key, mover.price, 200);
    const localMomentum = summarizeMomentum(
      history,
      Object.keys(state.windows)
        .filter((w) => state.windows[w])
        .map(Number),
      volumeSamples[key] || [],
      mover.vol_24h || mover.volumeUsd24Hr || 0,
    );
    const changeMap = { ...(mover.change_map || {}), ...localMomentum.changeMap };
    const volumeZ = Number.isFinite(mover.volume_z)
      ? mover.volume_z
      : Number.isFinite(localMomentum.volumeZ)
      ? localMomentum.volumeZ
      : 0;
    const score = Number.isFinite(mover.momentum_score)
      ? mover.momentum_score
      : Number.isFinite(localMomentum.score)
      ? localMomentum.score
      : 0;
    const direction = mover.direction || deriveDirection(changeMap, state.thresholds);
    if (!state.show.bullish && direction === 'bullish') {
      return;
    }
    if (!state.show.bearish && direction === 'bearish') {
      return;
    }
    const node = buildMoverCard({ mover, changeMap, direction, volumeZ, score, state, history, key });
    MOVERS_ROOT.appendChild(node);
    moverElements.set(key, node);
  });
  if (!MOVERS_ROOT.children.length) {
    MOVERS_EMPTY.classList.remove('hidden');
    MOVERS_EMPTY.textContent = 'No movers hit your thresholds. Adjust filters to widen the scan.';
  }
}

function buildMoverCard({ mover, changeMap, direction, volumeZ, score, state, history, key }) {
  const symbol = mover.symbol || mover.code || mover.id || mover.ticker || key;
  const card = el('article', { className: 'card space-y-4 transition hover:border-sky-500/60' });
  const header = el('div', {
    className: 'flex items-start justify-between gap-3',
    children: [
      el('div', {
        children: [
          el('h3', { className: 'text-xl font-semibold', text: symbol }),
          el('div', {
            className: 'flex gap-2 mt-2 flex-wrap',
            children: (mover.source_hits || []).map((src) => createChip(src.toUpperCase(), 'default')),
          }),
        ],
      }),
      el('div', {
        className: `text-sm font-medium ${direction === 'bullish' ? 'text-emerald-400' : direction === 'bearish' ? 'text-rose-400' : 'text-slate-400'}`,
        text: direction.toUpperCase(),
      }),
    ],
  });

  const changeRows = Object.entries(changeMap)
    .map(([windowSeconds, value]) =>
      el('div', {
        className: 'flex items-center justify-between text-sm text-slate-300',
        children: [
          el('span', { text: `${windowSeconds / 60}m` }),
          el('span', { className: value >= 0 ? 'text-emerald-400' : 'text-rose-400', text: `${value?.toFixed(2) ?? '—'}%` }),
        ],
      }),
    );

  const spark = el('div', { className: 'sparkline' });
  renderSparkline(spark, history.map((point) => point.price));

  const actions = el('div', {
    className: 'flex flex-wrap gap-2 text-xs text-slate-400',
    children: [
      el('a', {
        className: 'hover:text-sky-300',
        attrs: { href: `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(mapTradingViewSymbol(symbol))}`, target: '_blank', rel: 'noopener' },
        text: 'TradingView',
      }),
      el('a', {
        className: 'hover:text-sky-300',
        attrs: { href: mover.exchange_url || '#', target: '_blank', rel: 'noopener' },
        text: 'Exchange',
      }),
      el('button', {
        className: 'hover:text-sky-300',
        text: state.watchlist.includes(symbol) ? 'Unwatch' : 'Watch',
        attrs: { 'data-watch': symbol },
      }),
    ],
  });

  card.append(
    header,
    el('p', { className: 'text-3xl font-semibold text-slate-100', text: fmtCurrency(mover.price, mover.price > 100 ? 2 : 4) }),
    el('div', { className: 'grid gap-2 text-sm', children: changeRows }),
    el('div', { className: 'text-sm text-slate-400', text: `Momentum score ${score.toFixed(2)} · Volume z ${volumeZ.toFixed(2)}` }),
    spark,
    actions,
  );

  card.querySelectorAll('[data-watch]').forEach((button) => {
    button.addEventListener('click', () => {
      if (state.watchlist.includes(symbol)) {
        removeFromWatchlist(symbol);
      } else {
        addToWatchlist(symbol);
      }
    });
  });

  return card;
}

function updateCard(symbol, history) {
  const node = moverElements.get(symbol);
  if (!node) return;
  const spark = node.querySelector('.sparkline');
  renderSparkline(spark, history.map((point) => point.price));
}

function getSymbolKey(mover) {
  const raw = mover.ws_symbol || mover.symbol || mover.code || mover.id || mover.ticker || '';
  return raw.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

function renderFilters(state) {
  FILTERS_ROOT.innerHTML = '';
  const form = el('form', { className: 'space-y-6 text-sm', attrs: { id: 'filters-form' } });
  form.append(
    buildSection({
      title: 'Quick Filters',
      description: 'Tune momentum detection without leaving the feed.',
      body: el('div', {
        className: 'space-y-3',
        children: [
          buildToggleControl('Show Bullish', 'bullish', state.show.bullish),
          buildToggleControl('Show Bearish', 'bearish', state.show.bearish),
        ],
      }),
    }),
    buildSection({
      title: 'Windows',
      description: 'Choose which momentum windows influence the score.',
      body: el('div', {
        className: 'space-y-2',
        children: Object.entries(state.windows).map(([window, enabled]) =>
          el('label', {
            className: 'flex items-center gap-2',
            children: [
              el('input', {
                attrs: { type: 'checkbox', name: `window-${window}`, checked: enabled ? 'checked' : undefined },
              }),
              el('span', { text: `${window / 60} minute window` }),
            ],
          }),
        ),
      }),
    }),
    buildSection({
      title: 'Thresholds',
      description: 'Raise or lower the minimum percentage moves.',
      body: el('div', {
        className: 'space-y-4',
        children: Object.entries(state.thresholds).map(([window, value]) =>
          el('label', {
            className: 'block',
            children: [
              el('span', { className: 'block text-xs uppercase tracking-wide text-slate-400 mb-1', text: `${window / 60} minute change` }),
      el('input', {
        attrs: { type: 'range', min: '0.1', max: '5', step: '0.1', value },
        className: 'w-full',
        dataset: { window },
      }),
              el('span', { className: 'text-xs text-slate-400', text: `${value.toFixed(2)}%` }),
            ],
          }),
        ),
      }),
    }),
    buildSection({
      title: 'Volume, Bases & Sources',
      body: el('div', {
        className: 'space-y-3',
        children: [
          el('label', {
            className: 'flex items-center justify-between gap-3',
            children: [
              el('span', { className: 'text-sm', text: 'Min 24h volume (USD)' }),
              el('input', { attrs: { type: 'number', name: 'minVolume', value: state.minVolume, step: '100000' }, className: 'w-32 bg-slate-950 border border-slate-800 rounded-md text-right' }),
            ],
          }),
          el('div', {
            className: 'flex gap-3 text-xs uppercase tracking-wide',
            children: Object.entries(state.bases || { USD: true, USDT: true }).map(([base, enabled]) =>
              el('label', {
                className: 'flex items-center gap-2 border border-slate-800 rounded-md px-3 py-2',
                children: [
                  el('input', { attrs: { type: 'checkbox', name: `base-${base}`, checked: enabled ? 'checked' : undefined } }),
                  el('span', { text: base }),
                ],
              }),
            ),
          }),
          el('div', {
            className: 'grid grid-cols-2 gap-2',
            children: Object.entries(state.sources).map(([source, enabled]) =>
              el('label', {
                className: 'flex items-center gap-2 text-xs uppercase tracking-wide border border-slate-800 rounded-md px-3 py-2',
                children: [
                  el('input', { attrs: { type: 'checkbox', name: `source-${source}`, checked: enabled ? 'checked' : undefined } }),
                  el('span', { text: source }),
                ],
              }),
            ),
          }),
        ],
      }),
    }),
  );
  FILTERS_ROOT.appendChild(form);

  form.addEventListener('change', (event) => {
    const target = event.target;
    if (target.name === 'minVolume') {
      setState({ minVolume: Number(target.value) });
    }
    if (target.name?.startsWith('source-')) {
      toggleSource(target.name.replace('source-', ''));
    }
    if (target.name?.startsWith('window-')) {
      const windowKey = target.name.replace('window-', '');
      setState((state) => ({
        windows: { ...state.windows, [windowKey]: target.checked },
      }));
    }
    if (target.name === 'show-bullish' || target.name === 'show-bearish') {
      const key = target.name === 'show-bullish' ? 'bullish' : 'bearish';
      setState((state) => ({ show: { ...state.show, [key]: target.checked } }));
    }
    if (target.name?.startsWith('base-')) {
      const base = target.name.replace('base-', '');
      setState((state) => ({
        bases: { ...state.bases, [base]: target.checked },
      }));
    }
  });

  form.querySelectorAll('input[type="range"]').forEach((range) => {
    range.addEventListener('input', () => {
      if (range.nextElementSibling) {
        range.nextElementSibling.textContent = `${Number(range.value).toFixed(2)}%`;
      }
    });
    range.addEventListener('change', () => {
      const key = range.dataset.window;
      if (!key) return;
      setState((current) => ({
        thresholds: { ...current.thresholds, [key]: Number(range.value) },
      }));
    });
  });
}

function buildToggleControl(label, key, value) {
  return el('label', {
    className: 'flex items-center justify-between',
    children: [
      el('span', { text: label }),
      el('input', { attrs: { type: 'checkbox', name: `show-${key}`, checked: value ? 'checked' : undefined } }),
    ],
  });
}

function renderWatchlist(state) {
  if (!state.watchlist.length) {
    WATCHLIST_ROOT.classList.add('hidden');
    WATCHLIST_ROOT.innerHTML = '';
    return;
  }
  WATCHLIST_ROOT.classList.remove('hidden');
  WATCHLIST_ROOT.innerHTML = '';
  const list = el('div', { className: 'card space-y-2' });
  list.append(el('h3', { className: 'text-sm uppercase tracking-wide text-slate-400', text: 'Watchlist' }));
  state.watchlist.forEach((symbol) => {
    list.append(
      el('div', {
        className: 'flex items-center justify-between text-sm',
        children: [
          el('span', { text: symbol }),
          el('button', {
            className: 'text-xs text-slate-400 hover:text-rose-400',
            text: 'Remove',
            attrs: { 'data-remove': symbol },
          }),
        ],
      }),
    );
  });
  WATCHLIST_ROOT.appendChild(list);
  WATCHLIST_ROOT.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', () => removeFromWatchlist(button.dataset.remove));
  });
}

function renderScreener(state) {
  if (!SCREENER_ROOT) return;
  SCREENER_ROOT.innerHTML = '';
  const form = el('form', { className: 'card space-y-4', attrs: { id: 'screener-form' } });
  form.innerHTML = `
    <div>
      <h2 class="text-lg font-semibold">Build a custom screener</h2>
      <p class="text-xs text-slate-400">Define minimum window changes and momentum scores, then save for quick access.</p>
    </div>
    <div class="grid md:grid-cols-3 gap-4 text-sm">
      <label class="space-y-1">
        <span>Windows (comma separated minutes)</span>
        <input type="text" name="windows" value="60,300,900" class="bg-slate-950 border border-slate-800 rounded-md p-2">
      </label>
      <label class="space-y-1">
        <span>Min change % (abs)</span>
        <input type="number" step="0.1" name="minChange" value="0.6" class="bg-slate-950 border border-slate-800 rounded-md p-2">
      </label>
      <label class="space-y-1">
        <span>Min momentum score</span>
        <input type="number" step="0.1" name="minMomentum" value="1.2" class="bg-slate-950 border border-slate-800 rounded-md p-2">
      </label>
      <label class="space-y-1">
        <span>Min volume (USD)</span>
        <input type="number" name="minVolume" value="${state.minVolume}" class="bg-slate-950 border border-slate-800 rounded-md p-2">
      </label>
      <label class="space-y-1">
        <span>Exclude stablecoins</span>
        <select name="excludeStable" class="bg-slate-950 border border-slate-800 rounded-md p-2">
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
      <label class="space-y-1">
        <span>Name</span>
        <input type="text" name="name" placeholder="London Sweep" class="bg-slate-950 border border-slate-800 rounded-md p-2" required>
      </label>
    </div>
    <div class="flex justify-end gap-3">
      <button type="submit" class="btn-primary">Save Screener</button>
    </div>
  `;
  SCREENER_ROOT.appendChild(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const preset = Object.fromEntries(formData.entries());
    saveScreener(preset);
  });

  if (state.screeners?.length) {
    const saved = el('div', { className: 'space-y-3' });
    saved.append(el('h3', { className: 'text-sm uppercase tracking-wide text-slate-400', text: 'Saved screeners' }));
    state.screeners.forEach((preset) => {
      const card = el('div', {
        className: 'card space-y-2 text-sm',
        children: [
          el('div', { className: 'font-semibold', text: preset.name }),
          el('p', { className: 'text-xs text-slate-400', text: `Windows: ${preset.windows} · Min change: ${preset.minChange}% · Momentum: ${preset.minMomentum}` }),
          el('div', {
            className: 'flex gap-2',
            children: [
              el('button', { className: 'btn-secondary text-xs', text: 'Apply', attrs: { 'data-apply': preset.name } }),
              el('button', { className: 'text-xs text-rose-400 hover:text-rose-300', text: 'Delete', attrs: { 'data-delete': preset.name } }),
            ],
          }),
        ],
      });
      saved.append(card);
    });
    SCREENER_ROOT.appendChild(saved);

    saved.querySelectorAll('[data-apply]').forEach((button) => {
      button.addEventListener('click', () => applyScreener(state.screeners.find((item) => item.name === button.dataset.apply)));
    });
    saved.querySelectorAll('[data-delete]').forEach((button) => {
      button.addEventListener('click', () => deleteScreener(button.dataset.delete));
    });
  }
}

function applyScreener(preset) {
  if (!preset) return;
  const windowList = preset.windows
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  setState((state) => {
    const windows = { ...state.windows };
    Object.keys(windows).forEach((key) => {
      windows[key] = windowList.includes(key);
    });
    return {
      windows,
      minVolume: Number(preset.minVolume) || state.minVolume,
      thresholds: Object.keys(state.thresholds).reduce((acc, key) => {
        acc[key] = Number(preset.minChange) || state.thresholds[key];
        return acc;
      }, {}),
    };
  });
}

function renderSettings(state) {
  SETTINGS_ROOT.innerHTML = '';
  const keysCard = buildSection({
    title: 'API Keys',
    description: 'These flags only toggle UI hints. Real keys live in your Vercel project environment.',
    body: el('div', {
      className: 'grid md:grid-cols-3 gap-4 text-sm',
      children: [
        buildApiFlag('OpenAI key present', 'hasOpenAI', state.apiFlags.hasOpenAI),
        buildApiFlag('CoinGecko key present', 'hasCoinGecko', state.apiFlags.hasCoinGecko),
        buildApiFlag('CryptoCompare key present', 'hasCryptoCompare', state.apiFlags.hasCryptoCompare),
      ],
    }),
  });

  const preferencesCard = buildSection({
    title: 'Preferences',
    body: el('div', {
      className: 'space-y-3 text-sm',
      children: [
        el('label', {
          className: 'flex items-center gap-3',
          children: [
            el('input', { attrs: { type: 'checkbox', id: 'settings-autosub', checked: state.autosubscribe ? 'checked' : undefined } }),
            el('span', { text: 'Auto-start Binance WebSocket stream on load' }),
          ],
        }),
      ],
    }),
  });

  const exportCard = buildSection({
    title: 'Data Management',
    description: 'Backup or restore your control center configuration.',
    actions: [
      el('button', { className: 'btn-secondary text-xs', text: 'Export Settings', attrs: { id: 'settings-export' } }),
      el('label', {
        className: 'btn-secondary text-xs cursor-pointer',
        text: 'Import Settings',
        children: [el('input', { attrs: { type: 'file', accept: 'application/json', id: 'settings-import', class: 'hidden' } })],
      }),
      el('button', { className: 'text-xs text-rose-400 hover:text-rose-300', text: 'Reset App', attrs: { id: 'settings-reset' } }),
    ],
    body: el('p', { className: 'text-sm text-slate-400', text: 'Export creates a JSON snapshot of your thresholds, screeners, and BrightFunded journal.' }),
  });

  SETTINGS_ROOT.append(keysCard, preferencesCard, exportCard);

  SETTINGS_ROOT.querySelectorAll('[data-flag]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      setState((state) => ({ apiFlags: { ...state.apiFlags, [checkbox.dataset.flag]: checkbox.checked } }));
    });
  });

  const autosub = document.getElementById('settings-autosub');
  if (autosub) {
    autosub.addEventListener('change', () => {
      setState({ autosubscribe: autosub.checked });
    });
  }

  const exportButton = document.getElementById('settings-export');
  const importInput = document.getElementById('settings-import');
  if (exportButton) {
    exportButton.addEventListener('click', () => {
      const data = JSON.stringify(getState(), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cmcc-settings.json';
      a.click();
      URL.revokeObjectURL(url);
    });
  }
  if (importInput) {
    importInput.addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          setState(data);
        } catch (err) {
          alert('Failed to import settings');
        }
      };
      reader.readAsText(file);
    });
  }
  const resetButton = document.getElementById('settings-reset');
  if (resetButton) {
    resetButton.addEventListener('click', () => {
      if (confirm('Reset all settings and journal?')) {
        resetState();
      }
    });
  }
}

function buildApiFlag(label, key, value) {
  return el('label', {
    className: 'flex items-center gap-3 bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-2',
    children: [
      el('input', { attrs: { type: 'checkbox', checked: value ? 'checked' : undefined, 'data-flag': key } }),
      el('span', { text: label }),
    ],
  });
}

function mapTradingViewSymbol(symbol = '') {
  if (!symbol) return 'BINANCE:BTCUSDT';
  if (symbol.includes('/')) return symbol.replace('/', '');
  return `BINANCE:${symbol}`;
}

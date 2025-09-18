import { el, buildStatCard, buildSection, fmtCurrency, fmtNumber } from './ui.js';
import { getState, saveBrightFunded } from './state.js';

const PRESETS = {
  '25k': {
    label: '$25k Challenge',
    accountSize: 25000,
    phaseTargets: [0.08, 0.05],
  },
  '50k': {
    label: '$50k Challenge',
    accountSize: 50000,
    phaseTargets: [0.08, 0.05],
  },
};

function parseResetHour(resetHour) {
  if (!resetHour || !resetHour.includes(':')) return 18 * 60;
  const [hh, mm] = resetHour.split(':').map(Number);
  return hh * 60 + (mm || 0);
}

function normalizeTrades(trades) {
  return trades
    .map((trade) => ({
      ...trade,
      datetime: trade.datetime ? new Date(trade.datetime).toISOString() : new Date().toISOString(),
      riskPct: Number(trade.riskPct) || 0,
      resultR: Number(trade.resultR) || 0,
    }))
    .sort((a, b) => new Date(a.datetime) - new Date(b.datetime));
}

function computeEquityPath(trades, accountSize) {
  let equity = accountSize;
  let low = accountSize;
  const points = [
    {
      ts: new Date().toISOString(),
      equity,
    },
  ];
  const history = [];
  trades.forEach((trade) => {
    const riskAmount = (trade.riskPct / 100) * accountSize;
    const pnl = riskAmount * trade.resultR;
    equity += pnl;
    low = Math.min(low, equity);
    history.push({ ...trade, pnl, equity });
    points.push({ ts: trade.datetime, equity });
  });
  return { equity, low, points, history };
}

function groupBySession(trades, resetHourMinutes) {
  const groups = new Map();
  trades.forEach((trade) => {
    const date = new Date(trade.datetime);
    const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
    const offset = minutes >= resetHourMinutes ? 0 : -1;
    const anchor = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset));
    const key = anchor.toISOString().slice(0, 10);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(trade);
  });
  return groups;
}

function summarizeDay(trades) {
  return trades.reduce(
    (acc, trade) => {
      acc.pnl += trade.pnl;
      if (trade.resultR < 0) acc.losses += 1;
      if (trade.resultR > 0) acc.wins += 1;
      acc.total += 1;
      return acc;
    },
    { pnl: 0, wins: 0, losses: 0, total: 0 },
  );
}

function evaluateRiskRecommendation({ trades, config, accountSize, history, dailySummary, phaseProgress }) {
  const { risk, personalDailyCapPct, firm, resetHour } = config;
  const base = risk.base;
  let recommended = base;
  let note = 'Base risk applied.';

  const lastTrades = history.slice(-3);
  const wins = lastTrades.filter((trade) => trade.resultR > 0).length;
  const avgR = lastTrades.length ? lastTrades.reduce((sum, trade) => sum + trade.resultR, 0) / lastTrades.length : 0;
  if (wins >= 2 && avgR >= 1.8) {
    recommended = Math.min(risk.max, recommended + 0.25);
    note = 'Momentum positive — nudging risk higher.';
  }
  if (wins <= 1 && avgR <= 0) {
    recommended = Math.max(risk.min, recommended - 0.25);
    note = 'Recent trades struggling — pulling risk down.';
  }

  const firmDailyCap = accountSize * firm.dailyMax;
  const personalCap = firmDailyCap * personalDailyCapPct;
  const dailyUsage = personalCap > 0 ? Math.abs(dailySummary.pnl) / personalCap : 0;
  const maxDrawdown = accountSize * firm.totalMax;
  const ddUsage = maxDrawdown > 0 ? (accountSize - Math.min(...history.map((t) => t.equity))) / maxDrawdown : 0;
  const nearTarget = phaseProgress.targetRemainingPct !== null && phaseProgress.targetRemainingPct <= 0.2;

  if (dailySummary.losses >= 2 || dailyUsage >= 1) {
    return {
      value: 0,
      note: 'Two full losses or daily personal cap hit — stop for the day.',
      stop: true,
    };
  }
  if (dailyUsage >= 0.8 || ddUsage >= 0.5 || nearTarget) {
    recommended = risk.min;
    note = 'Capital preservation mode — enforcing minimum risk.';
  }

  recommended = Math.min(risk.max, Math.max(0, recommended));
  return {
    value: Number(recommended.toFixed(2)),
    note,
    stop: false,
  };
}

function computePhaseProgress({ equity, accountSize, presets, preset }) {
  const targetPercents = presets[preset]?.phaseTargets ?? [0.08, 0.05];
  const start = accountSize;
  const profit = equity - start;
  const phase1Target = targetPercents[0] * start;
  const phase2Target = targetPercents[1] * start;
  if (profit < phase1Target) {
    return {
      phase: 1,
      target: phase1Target,
      progressPct: profit / phase1Target,
      targetRemainingPct: Math.max(0, (phase1Target - profit) / phase1Target),
    };
  }
  return {
    phase: 2,
    target: phase1Target + phase2Target,
    progressPct: profit / (phase1Target + phase2Target),
    targetRemainingPct: Math.max(0, (phase1Target + phase2Target - profit) / (phase1Target + phase2Target)),
  };
}

export function renderCoach(root) {
  const state = getState();
  const config = state.brightfunded;
  const presetKey = config.preset in PRESETS ? config.preset : '25k';
  const preset = PRESETS[presetKey];
  const accountSize = preset.accountSize;
  const trades = normalizeTrades(config.trades || []);
  const { equity, low, history } = computeEquityPath(trades, accountSize);
  const resetMinutes = parseResetHour(state.resetHour || '18:00');
  const grouped = groupBySession(history, resetMinutes);
  const todayKey = Array.from(grouped.keys()).sort().pop();
  const todaySummary = todayKey ? summarizeDay(grouped.get(todayKey)) : { pnl: 0, wins: 0, losses: 0, total: 0 };
  const firmDailyCap = accountSize * config.firm.dailyMax;
  const personalCap = firmDailyCap * config.personalDailyCapPct;
  const ddUsed = accountSize - low;
  const ddLimit = accountSize * config.firm.totalMax;
  const phaseProgress = computePhaseProgress({
    equity,
    accountSize,
    presets: config.presets,
    preset: presetKey,
  });
  const recommendation = evaluateRiskRecommendation({
    trades,
    config,
    accountSize,
    history,
    dailySummary: todaySummary,
    phaseProgress,
  });

  const overviewCards = el('div', {
    className: 'grid gap-4 md:grid-cols-2 xl:grid-cols-4',
    children: [
      buildStatCard({
        title: 'Equity',
        value: fmtCurrency(equity, 0),
        subtitle: `Progress phase ${phaseProgress.phase} — ${(phaseProgress.progressPct * 100).toFixed(1)}%`,
      }),
      buildStatCard({
        title: "Today's P/L",
        value: fmtCurrency(todaySummary.pnl, 2),
        subtitle: `${todaySummary.wins}W / ${todaySummary.losses}L`,
      }),
      buildStatCard({
        title: 'Daily Cap Used',
        value: `${Math.min(100, ((Math.abs(todaySummary.pnl) / personalCap) * 100 || 0).toFixed(1))}%`,
        subtitle: `Personal cap ${fmtCurrency(personalCap, 0)}`,
      }),
      buildStatCard({
        title: 'Max Drawdown',
        value: `${Math.min(100, ((ddUsed / ddLimit) * 100 || 0).toFixed(1))}%`,
        subtitle: `Limit ${fmtCurrency(ddLimit, 0)}`,
      }),
    ],
  });

  const recommendationCard = buildSection({
    title: 'Recommended Next Risk',
    description: 'Dynamic rules adjust risk between 0.25% and 0.75% based on performance and guardrails.',
    body: el('div', {
      className: 'flex flex-col gap-3',
      children: [
        el('p', { className: 'text-3xl font-semibold text-sky-300', text: recommendation.value === 0 ? '0%' : `${recommendation.value.toFixed(2)}%` }),
        el('p', { className: 'text-sm text-slate-300', text: recommendation.note }),
        recommendation.stop
          ? el('span', { className: 'text-xs uppercase tracking-wide text-rose-400 font-semibold', text: 'STOP FOR THE DAY' })
          : null,
      ],
    }),
  });

  const tradesTable = buildTradesTable(trades, accountSize, presetKey);
  const logForm = buildLogForm();
  const positionHelper = buildPositionHelper(accountSize);

  root.innerHTML = '';
  root.append(
    overviewCards,
    recommendationCard,
    buildSection({ title: 'Log Trade', description: 'Track trades to feed the coach with accurate context.', body: logForm }),
    buildSection({ title: 'Position Size Helper', description: 'Translate account risk into position units.', body: positionHelper }),
    buildSection({
      title: 'Journal',
      description: 'Review, edit, or export your BrightFunded journal.',
      actions: [
        el('button', { className: 'btn-secondary text-xs', text: 'Export JSON', attrs: { id: 'journal-export' } }),
        el('label', {
          className: 'btn-secondary text-xs cursor-pointer',
          text: 'Import JSON',
          children: [el('input', { attrs: { type: 'file', accept: 'application/json', id: 'journal-import', class: 'hidden' } })],
        }),
      ],
      body: tradesTable,
    }),
  );

  setupCoachInteractions(root, config, accountSize);
}

function buildLogForm() {
  const state = getState();
  const form = el('form', {
    className: 'grid gap-4 md:grid-cols-2',
    attrs: { id: 'coach-log-form' },
  });
  form.innerHTML = `
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Datetime</span>
      <input type="datetime-local" name="datetime" class="w-full bg-slate-950 border border-slate-800 rounded-md" required>
    </label>
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Symbol</span>
      <input type="text" name="symbol" class="w-full bg-slate-950 border border-slate-800 rounded-md" placeholder="BTCUSD" required>
    </label>
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Setup</span>
      <select name="setup" class="w-full bg-slate-950 border border-slate-800 rounded-md">
        <option value="BR-RT">Breakout - Retest</option>
        <option value="Sweep-Rev">Sweep Reversal</option>
        <option value="Session-Rebreak">Session Re-break</option>
        <option value="Range-Edge">Range Edge</option>
        <option value="Other">Other</option>
      </select>
    </label>
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Risk %</span>
      <input type="number" step="0.01" name="riskPct" class="w-full bg-slate-950 border border-slate-800 rounded-md" placeholder="0.50" required>
    </label>
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Result (R)</span>
      <input type="number" step="0.1" name="resultR" class="w-full bg-slate-950 border border-slate-800 rounded-md" placeholder="1.5" required>
    </label>
    <label class="space-y-1 text-sm md:col-span-2">
      <span class="text-slate-300">Note</span>
      <textarea name="note" rows="3" class="w-full bg-slate-950 border border-slate-800 rounded-md"></textarea>
    </label>
    <div class="md:col-span-2 flex justify-end">
      <button type="submit" class="btn-primary">Add Trade</button>
    </div>
  `;
  const now = new Date();
  const isoLocal = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  form.querySelector('input[name="datetime"]').value = isoLocal;
  return form;
}

function buildPositionHelper(accountSize) {
  const container = el('form', {
    className: 'grid gap-4 md:grid-cols-4',
    attrs: { id: 'position-helper' },
  });
  container.innerHTML = `
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Risk %</span>
      <input name="riskPct" type="number" step="0.01" value="0.5" class="w-full bg-slate-950 border border-slate-800 rounded-md">
    </label>
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">Stop Distance</span>
      <input name="stop" type="number" step="0.01" placeholder="50" class="w-full bg-slate-950 border border-slate-800 rounded-md">
    </label>
    <label class="space-y-1 text-sm">
      <span class="text-slate-300">$ / Point</span>
      <input name="value" type="number" step="0.01" placeholder="10" class="w-full bg-slate-950 border border-slate-800 rounded-md">
    </label>
    <div class="space-y-1 text-sm">
      <span class="text-slate-300">Position Size</span>
      <div class="bg-slate-950 border border-slate-800 rounded-md h-full flex items-center px-3" id="position-size-output">—</div>
    </div>
  `;
  container.dataset.accountSize = accountSize;
  return container;
}

function buildTradesTable(trades, accountSize, presetKey) {
  if (!trades.length) {
    return el('div', { className: 'text-sm text-slate-400', text: 'Log trades to build your BrightFunded journal.' });
  }
  const table = el('div', { className: 'overflow-x-auto' });
  const rows = trades
    .map((trade, index) => {
      return `
        <tr class="border-b border-slate-800 text-sm">
          <td class="px-3 py-2 text-slate-400">${new Date(trade.datetime).toLocaleString()}</td>
          <td class="px-3 py-2 font-medium">${trade.symbol}</td>
          <td class="px-3 py-2">${trade.setup}</td>
          <td class="px-3 py-2">${Number(trade.riskPct).toFixed(2)}%</td>
          <td class="px-3 py-2 ${trade.resultR >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${trade.resultR.toFixed(2)}R</td>
          <td class="px-3 py-2">${fmtCurrency(trade.pnl, 2)}</td>
          <td class="px-3 py-2 text-slate-400">${trade.note || ''}</td>
          <td class="px-3 py-2 text-right">
            <button data-index="${index}" class="text-xs text-slate-400 hover:text-rose-400 journal-delete">Delete</button>
          </td>
        </tr>`;
    })
    .join('');
  table.innerHTML = `
    <table class="min-w-full">
      <thead class="text-xs uppercase tracking-wide text-slate-500">
        <tr class="text-left">
          <th class="px-3 py-2">Datetime</th>
          <th class="px-3 py-2">Symbol</th>
          <th class="px-3 py-2">Setup</th>
          <th class="px-3 py-2">Risk%</th>
          <th class="px-3 py-2">Result</th>
          <th class="px-3 py-2">P/L</th>
          <th class="px-3 py-2">Note</th>
          <th class="px-3 py-2 text-right">Actions</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
  return table;
}

function setupCoachInteractions(root, config, accountSize) {
  const form = root.querySelector('#coach-log-form');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(form);
      const trade = Object.fromEntries(formData.entries());
      const trades = [...(config.trades || [])];
      trades.push({
        ...trade,
        id: crypto.randomUUID?.() ?? `t-${Date.now()}`,
      });
      saveBrightFunded({ ...config, trades });
      renderCoach(root);
    });
  }

  root.querySelectorAll('.journal-delete').forEach((button) => {
    button.addEventListener('click', () => {
      const index = Number(button.dataset.index);
      const trades = [...(config.trades || [])];
      trades.splice(index, 1);
      saveBrightFunded({ ...config, trades });
      renderCoach(root);
    });
  });

  const positionHelper = root.querySelector('#position-helper');
  if (positionHelper) {
    const output = positionHelper.querySelector('#position-size-output');
    const recalc = () => {
      const riskPct = Number(positionHelper.riskPct.value) || 0;
      const stop = Number(positionHelper.stop.value) || 0;
      const value = Number(positionHelper.value.value) || 0;
      if (!riskPct || !stop || !value) {
        output.textContent = '—';
        return;
      }
      const riskAmount = (riskPct / 100) * accountSize;
      const units = riskAmount / (stop * value);
      output.textContent = `${fmtNumber(units)} units (${fmtCurrency(riskAmount, 0)} risked)`;
    };
    positionHelper.addEventListener('input', recalc);
  }

  const exportButton = root.querySelector('#journal-export');
  const importInput = root.querySelector('#journal-import');
  if (exportButton) {
    exportButton.addEventListener('click', () => {
      const data = JSON.stringify(config.trades || [], null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'brightfunded-journal.json';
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
          const trades = JSON.parse(reader.result);
          saveBrightFunded({ ...config, trades });
          renderCoach(root);
        } catch (err) {
          alert('Failed to import journal');
        }
      };
      reader.readAsText(file);
    });
  }
}

export function getPresetOptions() {
  return PRESETS;
}

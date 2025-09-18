const currency = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const percentFmt = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

export function el(tag, { className = '', text = '', html = '', attrs = {}, children = [], dataset = {} } = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  if (html) node.innerHTML = html;
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    node.setAttribute(key, value);
  });
  Object.entries(dataset).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    node.dataset[key] = value;
  });
  children.forEach((child) => {
    if (child) node.appendChild(child);
  });
  return node;
}

export function fmtCurrency(value, fractionDigits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

export function fmtPercent(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return percentFmt.format(value / 100);
}

export function fmtNumber(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return compact.format(value);
}

export function renderSparkline(container, points) {
  container.innerHTML = '';
  if (!points || points.length < 2) {
    container.textContent = '—';
    container.classList.add('text-slate-600', 'text-xs', 'flex', 'items-center', 'justify-center');
    return;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const viewHeight = max - min || 1;
  const width = points.length - 1;
  const path = points
    .map((value, index) => {
      const x = (index / width) * 100;
      const y = ((max - value) / viewHeight) * 100;
      return `${index === 0 ? 'M' : 'L'}${x},${y}`;
    })
    .join(' ');
  container.innerHTML = `
    <svg viewBox="0 0 100 100" class="w-full h-12">
      <path d="${path}" fill="none" stroke="url(#sparkGradient)" stroke-width="2" vector-effect="non-scaling-stroke" />
      <defs>
        <linearGradient id="sparkGradient" x1="0%" x2="100%" y1="0%" y2="0%">
          <stop offset="0%" stop-color="#38bdf8" />
          <stop offset="100%" stop-color="#22d3ee" />
        </linearGradient>
      </defs>
    </svg>`;
}

export function createChip(label, tone = 'default') {
  const tones = {
    default: 'bg-slate-800/80 text-slate-300 border border-slate-700',
    positive: 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
    negative: 'bg-rose-500/20 text-rose-300 border border-rose-400/40',
  };
  return el('span', { className: `px-2 py-1 rounded-full text-xs uppercase tracking-wide ${tones[tone]}`, text: label });
}

export function buildStatCard({ title, value, subtitle, icon }) {
  const iconNode = icon ? el('div', { className: 'text-sky-400 text-xl', html: icon }) : null;
  return el('div', {
    className: 'card space-y-2',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-3',
        children: [
          el('p', { className: 'text-xs uppercase tracking-wide text-slate-400', text: title }),
          iconNode,
        ],
      }),
      el('p', { className: 'text-2xl font-semibold', text: value }),
      subtitle ? el('p', { className: 'text-xs text-slate-500', text: subtitle }) : null,
    ],
  });
}

export function emptyState(message) {
  return el('div', {
    className: 'p-6 border border-dashed border-slate-800 rounded-lg text-center text-sm text-slate-400',
    text: message,
  });
}

export function spinner(message = 'Loading...') {
  return el('div', {
    className: 'flex items-center gap-3 text-slate-400 text-sm',
    children: [
      el('div', {
        className: 'h-4 w-4 border-2 border-slate-700 border-t-sky-400 rounded-full animate-spin',
      }),
      el('span', { text: message }),
    ],
  });
}

export function buildToggle({ id, label, checked, description }) {
  return el('label', {
    className: 'flex items-start gap-3 text-sm cursor-pointer',
    children: [
      el('input', {
        attrs: { type: 'checkbox', id, checked: checked ? 'checked' : undefined },
        className: 'mt-1',
      }),
      el('div', {
        children: [
          el('span', { className: 'font-medium text-slate-200', text: label }),
          description ? el('p', { className: 'text-xs text-slate-400', text: description }) : null,
        ],
      }),
    ],
  });
}

export function buildSection({ title, description, actions = [], body }) {
  return el('section', {
    className: 'card space-y-4',
    children: [
      el('header', {
        className: 'flex flex-wrap gap-3 items-center justify-between',
        children: [
          el('div', {
            children: [
              el('h2', { className: 'text-lg font-semibold', text: title }),
              description ? el('p', { className: 'text-xs text-slate-400', text: description }) : null,
            ],
          }),
          actions.length
            ? el('div', {
                className: 'flex gap-2 flex-wrap',
                children: actions,
              })
            : null,
        ],
      }),
      body,
    ],
  });
}

import { el, spinner } from './ui.js';

const CONTEXT_OPTIONS = [
  { value: 'scan', label: 'Market scan summary', hint: 'Summarize current movers and drivers.' },
  { value: 'explain', label: 'Explain mover', hint: 'Explain the move behind a selected ticker.' },
  { value: 'ideas', label: 'Entry / exit ideas', hint: 'Get trade planning ideas with stops and targets.' },
  { value: 'risk', label: 'Risk check', hint: 'Stress-test exposure against BrightFunded rules.' },
];

export function initAI({ form, input, upload, messages, clearButton, contextRoot }) {
  if (!form || !input || !messages) return;
  const state = {
    history: [],
    attachment: null,
    context: {
      desire: CONTEXT_OPTIONS[0].value,
      note: '',
    },
  };

  renderContext(contextRoot, state);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const payload = buildPayload(state, text);
    const userContent = [{ type: 'text', text }];
    if (state.attachment) {
      userContent.push({ type: 'input_image', image_url: { url: state.attachment.data } });
    }
    appendMessage(messages, { role: 'user', text, attachment: state.attachment });
    state.history.push({ role: 'user', content: userContent });
    if (state.history.length > 20) {
      state.history.splice(0, state.history.length - 20);
    }
    input.value = '';
    setUploadName(upload, '');
    state.attachment = null;
    await sendChat(payload, messages, state.history);
  });

  if (upload) {
    upload.addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const base64 = await toBase64(file);
      state.attachment = { name: file.name, data: base64 };
      setUploadName(upload, file.name);
    });
  }

  if (clearButton) {
    clearButton.addEventListener('click', () => {
      state.history = [];
      messages.innerHTML = '';
      state.attachment = null;
      setUploadName(upload, '');
    });
  }
}

function renderContext(root, state) {
  if (!root) return;
  root.innerHTML = '';
  const select = el('select', {
    className: 'w-full bg-slate-950 border border-slate-800 rounded-md p-2 text-sm',
    attrs: { id: 'context-desire' },
    children: CONTEXT_OPTIONS.map(({ value, label }) =>
      el('option', { attrs: { value }, text: label }),
    ),
  });
  select.value = state.context.desire;
  select.addEventListener('change', () => {
    state.context.desire = select.value;
  });
  const note = el('textarea', {
    className: 'w-full bg-slate-950 border border-slate-800 rounded-md p-2 text-sm',
    attrs: { id: 'context-note', rows: 4, placeholder: 'Optional notes, positions, or risk context.' },
  });
  note.addEventListener('input', () => {
    state.context.note = note.value;
  });
  root.append(
    el('div', {
      className: 'card space-y-3',
      children: [
        el('div', { className: 'text-sm text-slate-300 font-semibold', text: 'Context for the assistant' }),
        el('p', { className: 'text-xs text-slate-400', text: 'Pick the intent that best matches your request and add context to ground the model.' }),
        select,
        note,
      ],
    }),
  );
}

function buildPayload(state, text) {
  const messages = state.history.slice(-12);
  const content = [{ type: 'text', text }];
  if (state.attachment) {
    content.push({
      type: 'input_image',
      image_url: { url: state.attachment.data },
    });
  }
  const payload = {
    system:
      'You are a calm, concise market copilot. When asked about movers, explain the likely driver and suggest risk-aware tactics. For charts, analyze structure, trend, and liquidity. Never promise future returns; focus on probabilities and risk management.',
    messages: [
      ...messages,
      {
        role: 'user',
        content: [
          { type: 'text', text: `Intent: ${state.context.desire}\nNotes: ${state.context.note || 'None'}` },
        ],
      },
      { role: 'user', content },
    ],
  };
  if (state.tools) payload.tools = state.tools;
  return payload;
}

async function sendChat(payload, container, history) {
  const placeholder = el('div', { className: 'text-sm text-slate-400' });
  placeholder.appendChild(spinner('Assistant is thinking...'));
  container.appendChild(placeholder);
  container.scrollTop = container.scrollHeight;
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Missing stream reader');
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop();
      for (const part of parts) {
        if (!part.trim()) continue;
        try {
          const json = JSON.parse(part);
          if (json.event === 'text.delta') {
            text += json.text;
            placeholder.textContent = text;
            container.scrollTop = container.scrollHeight;
          }
          if (json.event === 'text.completed') {
            history.push({ role: 'assistant', content: [{ type: 'text', text }] });
            if (history.length > 20) {
              history.splice(0, history.length - 20);
            }
          }
        } catch (err) {
          console.warn('Failed to parse chunk', err, part);
        }
      }
    }
    placeholder.textContent = text || 'No response received.';
  } catch (err) {
    placeholder.textContent = 'Chat failed. Check your API key configuration.';
    console.error(err);
  }
}

function appendMessage(container, { role, text, attachment }) {
  const bubble = el('div', {
    className: `rounded-lg border border-slate-800 px-4 py-3 text-sm space-y-2 ${
      role === 'user' ? 'bg-slate-900/70' : 'bg-sky-500/10'
    }`,
  });
  bubble.append(
    el('div', {
      className: 'text-xs uppercase tracking-wide text-slate-400',
      text: role === 'user' ? 'You' : 'Assistant',
    }),
    el('p', { className: 'whitespace-pre-wrap text-slate-200', text }),
  );
  if (attachment) {
    bubble.append(
      el('p', { className: 'text-xs text-slate-500', text: `Attached: ${attachment.name}` }),
    );
  }
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
}

function setUploadName(input, name) {
  const label = document.querySelector('#chat-upload-name');
  if (label) label.textContent = name;
  if (input) input.value = '';
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

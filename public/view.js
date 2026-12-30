export function escapeHtml(value = '') {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

const calendar = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

export function dateLabel(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T12:00:00Z');
  if (Number.isNaN(date.getTime())) return '';
  return calendar.format(date);
}

export function currency(value) {
  return Number.isFinite(value) && value > 0
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
        value,
      )
    : '';
}

export function link(url, label) {
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) return '';
    return `<a href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
  } catch {
    return '';
  }
}

export function badge(status, label) {
  return label ? `<span class="badge ${escapeHtml(status)}">${escapeHtml(label)}</span>` : '';
}

export function button(action, label, attrs = '') {
  return `<button type="button" data-action="${action}" ${attrs}>${label}</button>`;
}

export function option(value, label, selected) {
  return `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
}

export function meta(items) {
  return items.filter(Boolean).map(escapeHtml).join(' · ');
}

export async function request(path, body, raw = false) {
  const options =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'X-Local': '1',
            'Content-Type': raw ? 'application/pdf' : 'application/json',
          },
          body: raw ? body : JSON.stringify(body),
        };
  const response = await fetch('/api/' + path, options).catch(() => {
    throw new Error('Cannot reach Gov Discovery. Start the local app and try again.');
  });
  const data = await response.json().catch(() => {
    throw new Error('The local app returned an unexpected response. Restart it and retry.');
  });
  if (!response.ok) throw new Error(data.error || 'The local server could not complete this request.');
  return data;
}

export function formatNumbers(container) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (
      /\d/.test(node.data) &&
      !node.parentElement.closest('select,textarea,.meta,.badge,.number,.count,.eyebrow')
    )
      nodes.push(node);
  }
  for (const node of nodes) {
    const fragments = node.data.split(/(\$?\d+(?:[,.]\d+)*(?:%|[–-]\d+)?)/g).map((part, i) => {
      if (i % 2 === 0) return part;
      const span = document.createElement('span');
      span.className = 'number';
      span.textContent = part;
      return span;
    });
    node.replaceWith(...fragments);
  }
}

export function displayTime(at) {
  return new Date(at).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

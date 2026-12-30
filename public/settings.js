import { badge, button, displayTime, escapeHtml, formatNumbers, link, option, request } from './view.js';
import { companyForm } from './profile.js';

const descriptions = {
  sbir: 'Research topics for small businesses and past award recipients.',
  grants: 'Recent grants tagged for small businesses or unrestricted applicants.',
  sam: 'Federal contract notices. Requires a separate API key.',
  nasa: 'Upcoming purchases NASA is planning.',
  doe: 'Current Energy Department contracts that may be renewed.',
};
const healthLabels = {
  running: 'Checking…',
  ok: 'Checked',
  partial: 'Partial',
  error: 'Failed',
  key: 'Key required',
  idle: 'Not checked',
};
const statusTone = { ok: 'review', partial: 'clarify', key: 'clarify', error: 'blocked' };

function statusText(row) {
  const { status, at, topics, companies, notices } = row;
  const statusChip = badge(statusTone[status] || 'idle', healthLabels[status]);
  const counts = [
    topics + (topics === 1 ? ' listing' : ' listings'),
    companies && companies + (companies === 1 ? ' company' : ' companies'),
  ]
    .filter(Boolean)
    .join(' · ');
  const time = at ? displayTime(at) : '';
  const label = time ? (status === 'error' ? 'Attempted ' : 'Last check · ') + time : '';
  const line = [label, at && status !== 'error' && status !== 'key' && counts].filter(Boolean).join(' · ');
  return `<div class="health-status">${statusChip}</div>
    ${line ? `<p class="meta">${escapeHtml(line)}</p>` : ''}
    ${notices.length ? `<p class="source-note">${escapeHtml(notices.join(' '))}</p>` : ''}`;
}

function sourceControls(state) {
  const enabled = state.settings.sources;
  const group = (ids) =>
    ids
      .map((id) => {
        const active = enabled.includes(id);
        const name = state.availableSources.find((source) => source.id === id).label;
        return `<div class="source-row">
      <label><input type="checkbox" data-source="${id}" ${active ? 'checked' : ''}><strong>${escapeHtml(name)}</strong></label>
      <p>${descriptions[id]}</p>
      ${active ? `<div class="health" data-health="${id}"></div>` : ''}
      ${
        id === 'sam' && active
          ? `<form id="key-form">
          <label class="field">SAM.gov API key
            <input type="password" name="apiKey" required maxlength="512" autocomplete="off" spellcheck="false" placeholder="${state.samConnected ? 'Replace session key' : 'Paste key'}">
          </label>
          <button type="submit">Connect</button>
          <small>Kept in memory until you stop the app or disable SAM.gov. ${link('https://open.gsa.gov/api/get-opportunities-public-api/#authentication-and-api-keys', 'Get a key')}</small>
      </form>`
          : ''
      }
    </div>`;
      })
      .join('');
  return `<div class="row split">
      <h3>Opportunities</h3>
      ${button('refresh', 'Refresh all')}
    </div>
    <p class="helper">Enabling a source starts a check. Turning it off hides its records without deleting them.</p>
    <div id="source-health">${group(['sbir', 'grants', 'sam'])}
      <h3>Forecasts</h3>
      <p class="helper">Planning information only. These appear separately from opportunities.</p>
      ${group(['nasa', 'doe'])}
    </div>
    <div class="group">
      <label class="source-check"><input type="checkbox" id="automatic" ${state.settings.automatic ? 'checked' : ''}><span>Check every 6 hours while the app runs</span></label>
      <details><summary>Search a public source</summary>
      ${
        enabled.length
          ? `<form id="sync-form" class="stack">
          <div class="form-grid">
            <label class="field">Source<select name="source">${state.availableSources
              .filter((s) => enabled.includes(s.id))
              .map((s) => option(s.id, s.label, enabled[0]))
              .join('')}</select></label>
            <label class="field">Search terms<input type="search" name="query" maxlength="150" placeholder="Optional keyword"></label>
          </div>
          <small>The selected source receives your keywords. SBIR also searches awards. Grants.gov keyword searches include all applicant types.</small>
          <div><button type="submit">Search and add results</button></div>
        </form>`
          : '<p>Enable a source above to search it.</p>'
      }
      </details>
      <details><summary>Manual forecast directories</summary>
        <p>Open these sites separately. Gov Discovery does not check them.</p>
        <div class="row">${link('https://business.defense.gov/Archived-Pages/Acquisition-Forecasts/', 'Defense archive')} ${link('https://www.commerce.gov/oam/industry/procurement-forecasts', 'Commerce')}</div>
      </details>
      <details><summary>Import local records</summary><form id="import-form" class="stack">
        <label class="field">Opportunity or company data (JSON)
          <input name="data" type="file" accept=".json,application/json" required>
          <small>Use a JSON object containing topics or companies. Imported data stays on this device.</small>
        </label>
        <div><button type="submit">Import records</button></div>
      </form></details>
    </div>`;
}

function codexControls({ codex, settings }, installing) {
  const selected = settings.model;
  const models = [...new Set([...codex.models, selected].filter(Boolean))];
  let connection;
  if (codex.signedIn)
    connection = `<div class="row split">
    ${badge('review', 'Signed in with ChatGPT')}${button('auth', 'Check connection')}</div>
    <details ${selected ? 'open' : ''}><summary>Model preference</summary>
      <form id="model-form" class="stack">
        <label class="field">Model for analysis and drafting<select name="model">
        ${option('', 'Account default', selected)}${models.map((m) => option(m, m, selected)).join('')}</select></label>
        <p>This setting applies to the whole workspace. Automatic matching runs locally.</p>
        <div><button>Save model</button></div>
      </form>
    </details>`;
  else if (codex.available)
    connection = `<div class="row">${button('login', 'Sign in with ChatGPT', 'class="primary"')}${button('auth', 'Check connection')}</div>
      <div id="login-link"></div>`;
  else
    connection = `<div class="callout">
    <h4>Set up Codex</h4>
    <p>Install the official Codex client in this app folder, then sign in with ChatGPT. Allow about 500 MB on Windows.</p>
    <div class="row">${button('install-codex', installing ? 'Installing…' : 'Install Codex locally', installing ? 'class="primary" disabled' : 'class="primary"')}
    ${button('auth', 'Check again', installing ? 'disabled' : '')}</div>
    <div>${link('https://developers.openai.com/codex/cli/', 'Manual installation guide')}</div>
  </div>`;
  return `<div class="stack"><h3>Optional AI assistance</h3>
    <p>Use Codex for a second opinion on an opportunity or to edit an introduction.</p>
    ${connection}
    <p class="helper">You choose when to share your company profile and selected records. Each request can use your account allowance.</p></div>`;
}

export function createSettings({ state, update, saved }) {
  const dialog = document.getElementById('settings');
  const content = document.getElementById('settings-content');
  const tabs = document.getElementById('settings-tabs');
  let section,
    checking = false,
    installing = false,
    loginTimer;
  const status = dialog.querySelector('#settings-notice');
  function notify(text = '', error = false) {
    status.hidden = !text;
    status.className = error ? 'field-error' : 'settings-message';
    status.textContent = text;
    if (text) status.scrollIntoView({ block: 'nearest' });
  }
  function updateHealth() {
    if (!dialog.open || section !== 'sources') return;
    const current = state();
    for (const row of current.health) {
      const item = content.querySelector('[data-health="' + row.source + '"]');
      if (item) item.innerHTML = statusText(row);
    }
    const refresh = content.querySelector('[data-action=refresh]');
    refresh.textContent = current.refreshing ? 'Checking…' : 'Refresh all';
    refresh.disabled = current.refreshing || !current.settings.sources.length;
    const submit = content.querySelector('#key-form button');
    if (submit)
      submit.disabled = current.health.some((row) => row.source === 'sam' && row.status === 'running');
  }
  function leave() {
    const profile = content.querySelector('#profile-form');
    if (profile?.getAttribute('aria-busy') === 'true') return false;
    return !profile?.dataset.dirty || confirm('Discard your unsaved profile changes?');
  }
  function render() {
    const current = state();
    for (const tab of tabs.querySelectorAll('button'))
      tab.setAttribute('aria-pressed', String(tab.dataset.panel === section));
    if (section === 'company') {
      companyForm(content, current.profile, (next) => {
        dialog.close();
        saved(next);
      });
    } else {
      content.innerHTML =
        section === 'sources' ? sourceControls(current) : codexControls(current, installing);
      formatNumbers(content);
      updateHealth();
    }
  }

  function open(name = 'company') {
    if (dialog.getAttribute('aria-busy') === 'true' || (dialog.open && (section === name || !leave())))
      return;
    section = name;
    clearTimeout(loginTimer);
    notify();
    if (!dialog.open) dialog.showModal();
    render();
    dialog.scrollTop = 0;
    tabs.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
    if (section === 'codex' && !state().codex.signedIn) checkLogin(false);
  }

  async function checkLogin(explicit, remaining = 0) {
    if (checking || installing) return;
    checking = true;
    try {
      const codex = await request('auth');
      const previous = state().codex;
      update({ ...state(), codex });
      if (!dialog.open || section !== 'codex') return;
      if (previous.signedIn !== codex.signedIn || previous.available !== codex.available || codex.signedIn) {
        render();
        notify(codex.signedIn ? 'Codex is connected.' : '');
      } else if (explicit)
        notify(
          codex.available
            ? 'Waiting for sign-in.'
            : 'Codex CLI is unavailable. Check the installation guide.',
        );
      if (remaining && !codex.signedIn) loginTimer = setTimeout(() => checkLogin(false, remaining - 1), 3000);
    } catch (e) {
      if (dialog.open && section === 'codex') notify(e.message, true);
    } finally {
      checking = false;
    }
  }

  async function install() {
    if (installing || state().codex.available) return;
    installing = true;
    notify();
    render();
    let error;
    try {
      const codex = await request('install-codex', { confirm: true });
      update({ ...state(), codex });
    } catch (e) {
      error = e.message;
    } finally {
      installing = false;
      if (dialog.open && section === 'codex') {
        render();
        notify(
          error ||
            (state().codex.signedIn ? 'Codex is connected.' : 'Codex is installed. Sign in to continue.'),
          Boolean(error),
        );
      }
    }
  }

  async function login() {
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const { url } = await request('login', {});
      if (!dialog.open || section !== 'codex') {
        tab?.close();
        return;
      }
      const target = content.querySelector('#login-link');
      target.innerHTML = link(url, 'Open sign-in page');
      if (tab) tab.location.replace(url);
      notify('Finish signing in with ChatGPT in the browser. This window will update automatically.');
      clearTimeout(loginTimer);
      loginTimer = setTimeout(() => checkLogin(false, 60), 2000);
    } catch (e) {
      tab?.close();
      throw e;
    }
  }

  async function perform(task) {
    if (dialog.getAttribute('aria-busy') === 'true') return;
    const panel = section;
    notify();
    dialog.setAttribute('aria-busy', 'true');
    content.inert = true;
    try {
      await task();
    } catch (e) {
      if (dialog.open && section === panel) {
        for (const control of content.querySelectorAll('[data-source]'))
          control.checked = state().settings.sources.includes(control.dataset.source);
        const auto = content.querySelector('#automatic');
        if (auto) auto.checked = state().settings.automatic;
        notify(e.message, true);
      }
    } finally {
      content.inert = false;
      dialog.setAttribute('aria-busy', 'false');
    }
  }

  async function configure(changes, focus) {
    const next = await request('settings', { ...state().settings, ...changes });
    update(next);
    if (!dialog.open) return;
    if (section === 'sources') {
      const scroll = dialog.scrollTop;
      render();
      dialog.scrollTop = scroll;
      content.querySelector(focus)?.focus({ preventScroll: true });
    } else if (section === 'codex') notify('Model saved for analysis and drafting.');
  }

  tabs.onclick = (e) => {
    const panel = e.target.closest('[data-panel]');
    if (panel) open(panel.dataset.panel);
  };
  dialog.querySelector('[data-action=close-settings]').onclick = () => {
    if (leave()) dialog.close();
  };
  dialog.oncancel = (e) => {
    if (!leave()) e.preventDefault();
  };
  dialog.onclose = () => {
    clearTimeout(loginTimer);
    content.replaceChildren();
    section = null;
  };
  content.onclick = (e) => {
    const action = e.target.closest('button')?.dataset.action;
    if (action === 'install-codex') install();
    if (action === 'auth') perform(() => checkLogin(true));
    if (action === 'login') perform(login);
    if (action === 'refresh')
      perform(async () => {
        update(await request('refresh', {}));
        updateHealth();
      });
  };
  content.onchange = (e) => {
    const input = e.target;
    if (input.dataset.source) {
      const sources = [...content.querySelectorAll('[data-source]:checked')].map((c) => c.dataset.source);
      const focus =
        input.dataset.source === 'sam' && input.checked
          ? '#key-form input'
          : '[data-source="' + input.dataset.source + '"]';
      perform(() => configure({ sources }, focus));
    }
    if (input.id === 'automatic') perform(() => configure({ automatic: input.checked }, '#automatic'));
  };
  content.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'profile-form') return;
    perform(async () => {
      const values = new FormData(form);
      if (form.id === 'model-form') return configure({ model: values.get('model') });
      if (form.id === 'import-form') {
        const file = values.get('data');
        if (file.size > 10 * 1024 * 1024) throw Error('Select a JSON file up to 10 MB.');
        let data;
        try {
          data = JSON.parse(await file.text());
        } catch {
          throw Error('Select a valid JSON file.');
        }
        update(await request('import', data));
        form.reset();
        notify('Local records imported.');
        return;
      }
      const key = form.id === 'key-form';
      const source = key ? 'sam' : values.get('source');
      const apiKey = key ? values.get('apiKey').trim() : undefined;
      if (key) {
        form.reset();
        if (!apiKey) throw Error('Enter your SAM.gov API key.');
      } else if (source === 'sam' && !state().samConnected)
        throw Error('Enter your SAM.gov key above before searching.');
      const result = await request('sync', { source, query: key ? '' : values.get('query').trim(), apiKey });
      update(result);
      updateHealth();
      if (key) form.elements.apiKey.placeholder = 'Replace session key';
      notify('Check started. Results will appear in your workspace.');
    });
  };
  return { open, updateHealth };
}

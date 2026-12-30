import {
  views,
  rating,
  collections,
  collection,
  matches,
  fitFilters,
  resultList,
  relation,
  topicDetail,
} from './review.js';
import { openEditor, emailAddress } from './editor.js';
import {
  escapeHtml,
  currency,
  link,
  badge,
  button,
  option,
  meta,
  request,
  formatNumbers,
  displayTime,
} from './view.js';
import { companyForm } from './profile.js';
import { createSettings } from './settings.js';
const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const sourceLabels = { import: 'Local import' };
const defaultFilters = () => ({ query: '', status: 'all', source: 'all' });
const model = {
  state: null,
  view: 'discover',
  filters: defaultFilters(),
  detail: false,
  limit: 60,
  listScroll: 0,
  topicId: null,
  companyId: null,
  returnTopic: null,
  relatedTopic: null,
  drafts: new Map(),
  busy: false,
  followFirst: true,
};

function draftKey(companyId, topicId) {
  return JSON.stringify([model.state.profile.name, companyId, topicId ?? null]);
}
function profileSaved(state) {
  if (model.state?.profile?.name === state.profile.name) {
    applyState(state);
    setNotice('Company profile saved.');
    return;
  }
  model.followFirst = true;
  model.filters = defaultFilters();
  model.detail = false;
  model.limit = 60;
  model.topicId = model.companyId = model.returnTopic = model.relatedTopic = null;
  model.view = 'discover';
  applyState(state);
  window.scrollTo(0, 0);
  document.getElementById('view-title').focus({ preventScroll: true });
  setNotice('Company profile saved.');
}
const preferences = createSettings({ state: () => model.state, update: applyState, saved: profileSaved });
function setNotice(message, error = false, undo) {
  clearTimeout(setNotice.timer);
  if (message && !error)
    setNotice.timer = setTimeout(
      () => {
        notice.hidden = true;
      },
      undo ? 8000 : 4000,
    );
  notice.hidden = !message;
  notice.className = error ? 'banner notice-error' : 'banner';
  notice.textContent = message;
  if (undo || error) {
    const action = document.createElement('button');
    action.className = 'quiet';
    action.textContent = undo ? 'Undo' : 'Dismiss';
    action.onclick = undo || (() => setNotice(''));
    notice.append(action);
  }
}

function applyState(state) {
  if (state.refreshing && !model.state?.refreshing) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, 1200);
  }
  model.state = {
    ...state,
    topics: state.topics.filter((t) => !t.heading && t.qualification.status !== 'heading'),
  };
  for (const source of state.availableSources) sourceLabels[source.id] = source.label;
  render();
}

async function run(task, control) {
  if (model.busy) {
    setNotice('A request is already running.');
    return;
  }
  model.busy = true;
  const label = control?.textContent;
  if (control) {
    control.disabled = true;
    control.textContent = 'Working…';
  }
  setNotice('');

  try {
    await task();
  } catch (error) {
    setNotice(error.message, true);
  } finally {
    model.busy = false;
    if (control) {
      control.disabled = false;
      if (control.textContent === 'Working…') control.textContent = label;
    }
  }
}

function outreach(company, draft) {
  const person = company.contact || {};
  const email = emailAddress(company);
  const search =
    'https://www.linkedin.com/search/results/companies/?keywords=' + encodeURIComponent(company.name);
  const topic = model.state.topics.find(
    (t) => t.id === model.relatedTopic && t.companyIds.includes(company.id),
  );
  return `<section class="group">
    <div class="row split"><h3>Contact</h3>${button('draft', draft ? 'Resume draft' : 'Draft introduction', 'class="primary"')}</div>
    ${topic ? `<p class="text-xs">About · ${escapeHtml(topic.title)}</p>` : ''}
    ${person.name || person.role ? `<p>${meta([person.name, person.role])}</p>` : ''}
    ${email ? `<div class="row"><span class="meta">${escapeHtml(email)}</span>${link(person.evidence, 'Contact source')}</div>` : `<p class="text-xs">${company.contactChecked ? 'No public email found. Verify the recipient on the company site.' : 'Check the award record or company profile for a business contact.'}</p>`}
    <div class="row">
      ${company.source === 'sbir' ? button('contact', company.contactChecked ? 'Check again' : 'Find public contact') : ''}
      ${link(person.url || company.contactUrl, 'Contact page')}
      ${link(person.linkedin || search, person.linkedin ? 'LinkedIn profile' : 'Search LinkedIn')}
    </div>
  </section>`;
}

function companyDetail(company) {
  if (!company) return '<p class="muted">Select a company to see its award history.</p>';
  const topics = model.state.topics.filter((topic) => topic.companyIds.includes(company.id));
  const draft = model.drafts.get(draftKey(company.id, model.relatedTopic));
  return `<header class="detail-head">
    ${model.returnTopic ? `<div>${button('return', '← Back to opportunity', 'class="quiet"')}</div>` : ''}
    <div class="row split"><span class="eyebrow">Award recipient</span>
      ${Number.isFinite(company.employees) ? badge('headcount', company.employees + ' reported employees') : ''}
    </div>
    <h2 id="detail-title" tabindex="-1">${escapeHtml(company.name)}</h2>
    <div class="callout"><h3>Why this company</h3><p>${escapeHtml(company.reason)}</p></div>
    ${company.capabilities.length ? `<p class="text-xs"><strong>Skills mentioned</strong> · ${meta(company.capabilities)}</p>` : ''}
    <div class="row">${link(company.url, 'Company website or profile')}</div>
  </header>
  ${outreach(company, draft)}
  <section class="group"><h3>Past awards</h3>
    ${
      company.awards
        .map(
          (award) => `<article class="award"><h4>${escapeHtml(award.title)}</h4>
      <p class="meta">${meta([award.agency, award.year, currency(award.amount)])}</p>
      ${award.summary ? `<details><summary>Read award description</summary><p>${escapeHtml(award.summary)}</p></details>` : ''}
      <div>${link(award.url, 'Official award record')}</div>
    </article>`,
        )
        .join('') || '<p class="muted">No award records loaded.</p>'
    }
    ${Number.isFinite(company.employees) ? '<p class="meta">Reported headcount describes the company. Award staffing is unverified.</p>' : ''}
  </section>
  ${
    topics.length
      ? `<section class="group"><h3>Related opportunities</h3><p class="text-xs">Past awards mention skills relevant to these listings. Interest in teaming is unknown.</p>
    ${topics.map((topic) => relation('related-topic', topic, [topic.agency, topic.awardLinks?.find((a) => a.id === company.id)?.overlap.join(', '), rating(topic).label].filter(Boolean).join(' · '))).join('')}
  </section>`
      : ''
  }
  `;
}

const phone = window.matchMedia('(max-width:755px)');
const mobileNav = document.getElementById('mobile-view');
const title = document.getElementById('view-title');
const navButtons = [...document.querySelectorAll('nav [data-view]')];

function updateShell(state, groups) {
  const { name, core, max } = state.profile;
  document.getElementById('organization').textContent = name;
  document.getElementById('initials').textContent = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
  document.getElementById('team').textContent = `${core} core · ${max} max`;
  title.textContent = views[model.view];
  document.title = views[model.view] + ' · Gov Discovery';
  const visible = [];
  for (const button of navButtons) {
    const view = button.dataset.view;
    const total = groups[view].length;
    button.hidden = (view === 'forecasts' || view === 'closed') && !total && model.view !== view;
    if (!button.hidden) visible.push(view);
    if (view === model.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    button.querySelector('.counter').textContent = total;
  }
  mobileNav.innerHTML = visible.map((view) => option(view, views[view], model.view)).join('');
  const health = state.health.filter((h) => state.settings.sources.includes(h.source));
  const failed = health.some((h) => ['error', 'key'].includes(h.status));
  const limited = health.some((h) => h.status === 'partial');
  const last = health
    .filter((h) => h.at && ['partial', 'ok'].includes(h.status))
    .map((h) => h.at)
    .sort()
    .at(-1);
  const label = state.refreshing
    ? 'Checking…'
    : failed
      ? 'Needs attention'
      : limited
        ? 'Partial'
        : !health.length
          ? 'Off'
          : last
            ? ''
            : 'Unchecked';
  const control = document.getElementById('mode-action');
  const description = label ? 'Sources · ' + label : 'Sources';
  const extra = control.querySelector('.source-label');
  extra.textContent = '· ' + label;
  extra.hidden = !label;
  control.setAttribute('aria-label', description);
  control.dataset.health = state.refreshing
    ? 'checking'
    : failed
      ? 'error'
      : limited
        ? 'partial'
        : last
          ? 'ok'
          : '';
  control.title = description + (last ? ' · Last checked ' + displayTime(last) : '');
  document.getElementById('mode').textContent = last ? 'Checked ' + displayTime(last) : 'Local workspace';
}

function emptyMessage(state) {
  const message = {
    saved: 'Save opportunities to review them here.',
    passed: 'Listings you pass on will appear here.',
  }[model.view];
  if (message)
    return `<div class="welcome"><p>${message}</p>${button('discover', 'Browse opportunities')}</div>`;
  const pending = state.health
    .filter((row) => row.status === 'running' && state.settings.sources.includes(row.source))
    .map((row) => sourceLabels[row.source]);
  const checking = state.refreshing
    ? `Checking ${pending.join(' and ') || 'your sources'}… Results will appear automatically.`
    : '';
  const text =
    checking ||
    (!state.settings.sources.length
      ? 'Enable a source to start discovery.'
      : {
          companies: 'No award recipients loaded. Check SBIR or search its award records.',
          discover: 'No current opportunities here. Check your sources or review passed listings.',
          forecasts: 'No forecasts here. Enable NASA or DOE in Sources.',
          closed: 'No closed listings.',
        }[model.view]);
  return `<div class="welcome"><p role="status">${text}</p>${button('sync-open', 'Manage sources')}</div>`;
}

function detailFor(record) {
  return model.view === 'companies' ? companyDetail(record) : topicDetail(record, model.state);
}

function render({ filtering = false } = {}) {
  const { state, view, filters } = model;
  if (!state) return;
  document.body.classList.remove('initializing');
  app.setAttribute('aria-busy', 'false');
  if (!state.profile) {
    if (!app.querySelector('#profile-form')) {
      app.innerHTML = '<section class="panel setup"></section>';
      companyForm(app.firstElementChild, null, profileSaved);
    }
    return;
  }
  const groups = collections(state);
  if (!filtering) updateShell(state, groups);
  const records = groups[view];
  const companies = view === 'companies';
  const selectedKey = companies ? 'companyId' : 'topicId';
  if (!records.length) {
    model.detail = false;
    model[selectedKey] = null;
    app.innerHTML = emptyMessage(state);
    return;
  }
  const sources = companies ? [] : [...new Set(records.map((item) => item.source))].sort();
  if (!sources.includes(filters.source)) filters.source = 'all';
  const needle = filters.query.trim().toLowerCase();
  const relevant = records.filter(
    (r) => (filters.source === 'all' || r.source === filters.source) && matches(r, needle),
  );
  const items =
    view === 'discover' && filters.status !== 'all'
      ? relevant.filter((r) => rating(r).group === filters.status)
      : relevant;
  const index = items.findIndex((item) => item.id === model[selectedKey]);
  const selected = items[Math.max(0, index)];
  model[selectedKey] = selected?.id || null;
  if (!selected) model.detail = false;
  if (
    companies &&
    model.relatedTopic &&
    !state.topics.find((t) => t.id === model.relatedTopic)?.companyIds.includes(model.companyId)
  )
    model.relatedTopic = null;
  const lastList = app.querySelector('.results');
  if (filtering || lastList?.dataset.listView !== view) model.listScroll = 0;
  else if (lastList.clientHeight) model.listScroll = lastList.scrollTop;
  const previousPanel = app.querySelector('#detail');
  const same =
    selected && previousPanel?.dataset.record === selected.id && previousPanel.dataset.view === view;
  const panelScroll = same ? previousPanel.scrollTop : 0;
  const limit = Math.max(model.limit, index + 1);
  const label = companies ? 'companies' : view === 'forecasts' ? 'forecasts' : 'opportunities';
  const description = {
    forecasts: 'Early plans only. Check for a published solicitation before you bid.',
    closed: 'The listed deadline has passed. Check the official notice for updates.',
    companies: 'Award recipients ranked by capability overlap and reported team size.',
    saved: 'Your shortlist. A revised notice may need a new decision.',
    passed: 'Restore a listing to bring it back to its original view.',
  }[view];
  const kind = companies ? 'company' : 'topic';
  const mobileDetail = phone.matches && model.detail;
  if (!filtering) {
    app.innerHTML = `<div class="review-layout" data-detail="${mobileDetail}">
      <div class="list-header"></div>
      <div class="review-grid">
        <section class="panel list" aria-label="${companies ? 'Company' : 'Opportunity'} results">
          <div class="filters">
            <label class="search" for="query">Search ${label}
              <input id="query" type="search" value="${escapeHtml(filters.query)}" autocomplete="off">
            </label>
            ${
              sources.length > 1
                ? `<label class="field source-select">Source
              <select id="source-filter" data-filter="source">${option('all', 'All sources', filters.source)}
               ${sources.map((code) => option(code, sourceLabels[code] || code, filters.source)).join('')}</select></label>`
                : ''
            }
          </div>
          <div class="count" aria-live="polite"></div>
          <div class="list-content"></div>
        </section>
        <section class="panel detail" id="detail" data-view="${view}" aria-label="${companies ? 'Company' : 'Opportunity'} detail"></section>
      </div>
    </div>`;
  }
  app.querySelector('.list-header').innerHTML =
    view === 'discover'
      ? fitFilters(relevant, filters.status, records)
      : `<p class="view-help">${description}</p>`;
  const filtered = needle || filters.source !== 'all' || filters.status !== 'all';
  const singular = companies ? 'company' : view === 'forecasts' ? 'forecast' : 'listing';
  const quantity = items.length === records.length ? items.length : items.length + ' of ' + records.length;
  app.querySelector('.count').innerHTML =
    `${quantity} ${records.length === 1 ? singular : label === 'opportunities' ? 'listings' : label}
    ${filtered ? button('reset', 'Clear filters', 'class="quiet"') : ''}`;
  const content = app.querySelector('.list-content');
  content.innerHTML =
    resultList(items.slice(0, limit), selected?.id, kind, state.today) +
    (items.length > limit
      ? button('more', `<span>Show ${Math.min(60, items.length - limit)} more</span>`, 'class="more"')
      : '');
  formatNumbers(content);
  const panel = document.getElementById('detail');
  panel.hidden = !selected;
  panel.dataset.record = selected?.id || '';
  if (!filtering || !same) {
    panel.innerHTML =
      (mobileDetail ? button('back', '← Results', 'class="quiet back"') : '') +
      (selected ? detailFor(selected) : '');
    formatNumbers(panel);
    panel.scrollTop = panelScroll;
  }
  const list = app.querySelector('.results');
  if (!list) return;
  list.scrollTop = model.listScroll;
  list.dataset.listView = view;
  const row = list.querySelector('[aria-pressed=true]');
  if (row && !mobileDetail) {
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (top < 0) list.scrollTop += top;
    else if (top + row.offsetHeight > list.clientHeight)
      list.scrollTop += top + row.offsetHeight - list.clientHeight;
  }
}

function refreshResults() {
  model[model.view === 'companies' ? 'companyId' : 'topicId'] = null;
  if (!notice.classList.contains('notice-error')) setNotice('');
  model.limit = 60;
  model.detail = false;
  render({ filtering: true });
}

function showView(view, detail = false) {
  model.view = view;
  model.detail = detail;
  model.limit = 60;
  render();
  window.scrollTo(0, 0);
  (detail ? document.getElementById('detail-title') : phone.matches ? mobileNav : title)?.focus({
    preventScroll: true,
  });
}

function navigate(view, record) {
  model.followFirst = false;
  if (!notice.classList.contains('notice-error')) setNotice('');
  model.filters = defaultFilters();
  model.relatedTopic = model.returnTopic = null;
  if (record) model[view === 'companies' ? 'companyId' : 'topicId'] = record.id;
  showView(view, Boolean(record));
}
function refreshDetail(control) {
  const isCompany = model.view === 'companies';
  const selected = (isCompany ? model.state.companies : model.state.topics).find(
    (t) => t.id === control.dataset.id,
  );
  if (isCompany && model.companyId !== selected.id) model.relatedTopic = null;
  model[isCompany ? 'companyId' : 'topicId'] = selected.id;
  model.detail = true;
  if (phone.matches) {
    render();
    document.getElementById('detail-title')?.focus({ preventScroll: true });
    return;
  }
  const panel = document.getElementById('detail');
  app.querySelector('.result[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
  control.setAttribute('aria-pressed', 'true');
  panel.dataset.record = selected.id;
  panel.innerHTML = detailFor(selected);
  panel.scrollTop = 0;
  formatNumbers(panel);
}

const actions = {
  guide() {
    document.getElementById('fit-help').showModal();
  },
  'sync-open'() {
    preferences.open('sources');
  },
  settings() {
    if (model.state?.profile) preferences.open();
  },

  topic: refreshDetail,
  company: refreshDetail,
  codex() {
    preferences.open('codex');
  },
  discover() {
    navigate('discover');
  },
  reset() {
    model[model.view === 'companies' ? 'companyId' : 'topicId'] = null;
    model.filters = defaultFilters();
    showView(model.view);
    document.getElementById('query')?.focus();
  },
  more() {
    const list = app.querySelector('.results');
    const offset = list.scrollTop;
    const next = list.children.length;
    model.limit = next + 60;
    render();
    const expanded = app.querySelector('.results');
    expanded.scrollTop = offset;
    expanded.children[next]?.querySelector('button')?.focus();
  },
  back() {
    model.detail = false;
    render();
    app.querySelector('.result[aria-pressed=true]')?.focus({ preventScroll: true });
  },
  'related-company'(control) {
    model.returnTopic = { id: model.topicId, filters: model.filters, view: model.view };
    model.relatedTopic = model.topicId;
    model.companyId = control.dataset.id;
    model.filters = defaultFilters();
    showView('companies', true);
  },
  return() {
    const previous = model.returnTopic;
    model.topicId = previous.id;
    model.filters = previous.filters;
    model.relatedTopic = model.returnTopic = null;
    showView(previous.view, true);
  },
  'related-topic'(control) {
    const topic = model.state.topics.find((t) => t.id === control.dataset.id);
    navigate(collection(topic), topic);
  },
  saved: changeDecision,
  passed: changeDecision,
  async analyze(control) {
    if (
      !confirm(
        'Send your confirmed profile and this opportunity to Codex for analysis? Account usage may apply.',
      )
    )
      return;
    const id = model.topicId;
    await run(async () => {
      const state = await request('analyze', { id });
      if (model.topicId === id) model.filters.status = 'all';
      applyState(state);
      document.querySelector('#detail-title')?.focus({ preventScroll: true });
      setNotice('Codex analysis is ready.');
    }, control);
  },
  draft: createDraft,
  async answer(control) {
    const topic = model.state.topics.find((t) => t.id === model.topicId);
    const answer = control.dataset.answer || null;
    await run(async () => {
      const state = await request('answer', {
        id: topic.id,
        revision: topic.assessmentKey.revision,
        question: topic.qualification.question,
        answer,
      });
      const updated = state.topics.find((t) => t.id === topic.id);
      if (model.filters.status !== 'all' && rating(updated).group !== model.filters.status)
        model.filters.status = 'all';
      applyState(state);
      document.querySelector('[data-answer][aria-pressed=true]')?.focus({ preventScroll: true });
      setNotice((answer ? 'Answer saved' : 'Answer cleared') + ' · ' + rating(updated).label);
    }, control);
  },
  async contact(control) {
    const companyId = model.companyId;
    await run(async () => {
      const state = await request('contact', { companyId });
      applyState(state);
      const contact = state.companies.find((c) => c.id === companyId)?.contact;
      setNotice(
        contact?.email || contact?.url || contact?.linkedin
          ? 'Contact information updated.'
          : 'No public contact found. Try the company profile.',
      );
    }, control);
  },
};

async function changeDecision(control) {
  const topic = model.state.topics.find((item) => item.id === model.topicId);
  if (!topic) return;
  const decision = topic.decision === control.dataset.action ? null : control.dataset.action;
  await recordDecision(topic, decision, control);
}

async function recordDecision(topic, decision, control) {
  const originalView = model.view;
  const row = app.querySelector('.result[aria-pressed=true]')?.parentElement;
  const neighbor = (row?.nextElementSibling || row?.previousElementSibling)?.querySelector('.result')?.dataset
    .id;
  await run(async () => {
    const state = await request('decision', {
      id: topic.id,
      decision,
      revision: topic.assessmentKey.revision,
    });
    const sameView = originalView === model.view && originalView !== 'companies';
    const remains = collections(state)[model.view].some((r) => r.id === topic.id);
    if (sameView && model.topicId === topic.id && !remains) {
      model.detail = false;
      model.topicId = neighbor || null;
    }
    if (sameView && !control && remains) model.topicId = topic.id;
    applyState(state);
    if (sameView) {
      const focusTarget =
        remains && control && model.topicId === topic.id
          ? document.querySelector('#detail button[data-action="' + control.dataset.action + '"]')
          : app.querySelector('.result[aria-pressed=true]') ||
            document.getElementById('query') ||
            app.querySelector('.welcome button');
      focusTarget?.focus({ preventScroll: true });
    }
    const message = !control
      ? 'Decision undone.'
      : decision === 'passed'
        ? 'Moved to Passed.'
        : decision === 'saved'
          ? 'Added to Saved.'
          : topic.decision === 'passed'
            ? 'Listing restored.'
            : 'Removed from Saved.';
    setNotice(message, false, control ? () => recordDecision(topic, topic.decision || null) : null);
  }, control);
}

async function createDraft(control) {
  const company = model.state.companies.find((c) => c.id === model.companyId);
  const topic = model.state.topics.find(
    (t) => t.id === model.relatedTopic && t.companyIds.includes(company.id),
  );
  const key = draftKey(company.id, topic?.id);
  await run(async () => {
    let draft = model.drafts.get(key);
    if (!draft) {
      const { text } = await request('draft', { companyId: company.id, topicId: topic?.id });
      draft = { text, pending: false };
      model.drafts.set(key, draft);
    }
    if (model.companyId !== company.id || model.view !== 'companies') return;
    openEditor({
      company,
      topic,
      profile: model.state.profile,
      codex: model.state.codex,
      draft,
      connect: () => preferences.open('codex'),
      close: () => {
        const trigger = app.querySelector('[data-action=draft]');
        if (trigger) trigger.textContent = 'Resume draft';
      },
    });
  }, control);
}

document.addEventListener('click', (event) => {
  const chip = event.target.closest('#status-filter [data-status]');
  if (chip) {
    model.filters.status = chip.dataset.status;
    refreshResults();
    app.querySelector('#status-filter [aria-pressed=true]')?.focus({ preventScroll: true });
    return;
  }
  const view = event.target.closest('a[data-view],button[data-view]');
  if (view) {
    event.preventDefault();
    navigate(view.dataset.view);
    return;
  }
  const control = event.target.closest('button[data-action]');
  if (control && actions[control.dataset.action]) actions[control.dataset.action](control);
});

document.addEventListener('change', (event) => {
  const control = event.target;
  if (control.dataset.filter) {
    model.filters[control.dataset.filter] = control.value;
    refreshResults();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'query') {
    const control = event.target;
    model.filters.query = control.value;
    refreshResults();
  }
});

mobileNav.onchange = () => navigate(mobileNav.value);
phone.addEventListener('change', () => {
  model.detail = false;
  render();
});
const finder = document.getElementById('finder');
const globalQuery = document.getElementById('global-query');
if (/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelector('#find kbd').textContent = '⌘ K';
function findRecords() {
  const needle = globalQuery.value.trim().toLowerCase();
  const results = document.getElementById('global-results');
  results.replaceChildren();
  for (const kind of ['topics', 'companies']) {
    const hits = model.state[kind].filter((r) => matches(r, needle));
    for (const row of hits.slice(0, 10)) {
      const btn = document.createElement('button');
      btn.innerHTML = `<span class="micro">${kind === 'topics' ? 'Topic' : 'Company'}</span><span class="truncate">${escapeHtml(row.name || row.title)}</span>`;
      btn.onclick = () => {
        finder.close();
        navigate(kind === 'topics' ? collection(row) : 'companies', row);
      };
      formatNumbers(btn);
      results.append(btn);
    }
  }
  if (!results.children.length) results.textContent = 'No matching records.';
}
function openFinder() {
  if (!model.state?.profile) return;
  if (document.querySelector('dialog[open]')) return;
  globalQuery.value = '';
  findRecords();
  finder.showModal();
  globalQuery.focus();
}
document.getElementById('find').onclick = openFinder;
globalQuery.oninput = findRecords;
globalQuery.onkeydown = (e) => {
  if (e.key === 'Enter') document.querySelector('#global-results button')?.click();
};
finder.onclick = (e) => {
  if (e.target === finder) finder.close();
};
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openFinder();
  }
});

for (const interaction of ['pointerdown', 'wheel', 'keydown']) {
  app.addEventListener(
    interaction,
    () => {
      if (model.state?.profile) model.followFirst = false;
    },
    { passive: true },
  );
}

let version, pollTimer;
async function poll() {
  try {
    if (!model.state?.profile || model.busy || document.hidden || document.getElementById('editor').open)
      return;
    const previous = model.state;
    const progress = await request('progress');
    if (notice.textContent.startsWith('Could not check source progress.')) setNotice('');
    if (progress.version === version && previous.refreshing === progress.refreshing) return;
    if (previous !== model.state || model.busy) return;
    const update = await request('state');
    if (previous !== model.state || model.busy) return;
    const filter = document.activeElement;
    const restoreFilter = filter.id === 'query' || filter.id === 'source-filter';
    const open = [...app.querySelectorAll('details')].map((el) => el.open);
    if (
      model.followFirst &&
      model.view === 'discover' &&
      previous.refreshing &&
      update.topics.length > previous.topics.length
    )
      model.topicId = null;
    const activeId = model.topicId;
    const activeCompany = model.companyId;
    applyState(update);
    if (restoreFilter) {
      const next = document.getElementById(filter.id);
      next?.focus({ preventScroll: true });
      if (next && filter.selectionStart != null)
        next.setSelectionRange(filter.selectionStart, filter.selectionEnd, filter.selectionDirection);
    }
    if (model.topicId === activeId && model.companyId === activeCompany) {
      app.querySelectorAll('details').forEach((el, index) => {
        if (open[index]) el.open = true;
      });
    }
    preferences.updateHealth();
    if (previous.refreshing && !update.refreshing && notice.textContent === 'Company profile saved.')
      setNotice('');
    version = progress.version;
  } catch {
    setNotice('Could not check source progress. Retrying…', true);
  } finally {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, model.state?.refreshing ? 2200 : 15000);
  }
}

request('state')
  .then((state) => {
    applyState(state);
    if (!pollTimer) pollTimer = setTimeout(poll, 1600);
  })
  .catch((error) => {
    app.setAttribute('aria-busy', 'false');
    app.innerHTML =
      '<p class="empty">The workspace could not load. Reload the page after checking the local server.</p>';
    setNotice(error.message, true);
  });

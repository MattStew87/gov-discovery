import { badge, button, dateLabel, escapeHtml, link, meta } from './view.js';

export const views = {
  discover: 'Discover',
  companies: 'Companies',
  saved: 'Saved',
  passed: 'Passed',
  forecasts: 'Forecasts',
  closed: 'Closed',
};
const ratings = {
  review: ['review', 'Strong match', 'Strong'],
  clarify: ['clarify', 'Potential match', 'Potential'],
  teaming: ['clarify', 'Partner needed', 'Partner'],
  lower: ['lower', 'Lower fit', 'Lower fit'],
  blocked: ['lower', 'Blocked', 'Blocked'],
  incomplete: ['incomplete', 'Missing details', 'Unrated'],
  watch: ['watch', 'Forecast', 'Forecast'],
  expired: ['expired', 'Closed', 'Closed'],
};
export function rating(topic) {
  const [group, label, short] = ratings[topic.qualification.status];
  return { group, label, short };
}

export function collection(topic) {
  if (topic.decision === 'passed') return 'passed';
  if (topic.qualification.status === 'watch') return 'forecasts';
  if (topic.qualification.status === 'expired') return 'closed';
  return 'discover';
}

export function collections(state) {
  const groups = {
    discover: [],
    companies: state.companies,
    saved: [],
    passed: [],
    forecasts: [],
    closed: [],
  };
  for (const topic of state.topics) {
    groups[collection(topic)].push(topic);
    if (topic.decision === 'saved') groups.saved.push(topic);
  }
  return groups;
}

const searchIndex = new WeakMap();
export function matches(record, search) {
  if (!search) return true;
  if (!searchIndex.has(record)) {
    const fields = record.awards
      ? [record.name, ...record.capabilities, ...record.awards.map((a) => a.title)]
      : [
          record.id,
          record.title,
          record.agency,
          record.program,
          record.phase,
          record.revision,
          record.solicitation?.number,
          record.solicitation?.code,
          record.summary,
        ];
    searchIndex.set(record, fields.join(' ').toLowerCase());
  }
  return searchIndex.get(record).includes(search);
}

export function fitFilters(items, selected, records = items) {
  const counts = { all: items.length, review: 0, clarify: 0, lower: 0, incomplete: 0 };
  const labels = {
    all: 'All',
    review: 'Strong',
    clarify: 'Potential',
    lower: 'Lower fit',
    incomplete: 'Unrated',
  };
  const available = new Set(records.map((item) => rating(item).group));
  for (const item of items) counts[rating(item).group]++;
  return `<div id="status-filter" role="group" aria-label="Filter by match">
    ${Object.entries(labels)
      .filter(([key]) => key === 'all' || available.has(key) || selected === key)
      .map(
        ([key, label]) =>
          `<button type="button" data-status="${key}" aria-pressed="${selected === key}">${label}<span class="number">${counts[key]}</span></button>`,
      )
      .join('')}
    <button class="quiet guide" type="button" data-action="guide" aria-label="How fit works" aria-haspopup="dialog" title="How fit works">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2l-1.5 1v1m0 3h.01"/></svg>
      <span>How fit works</span>
    </button>
    </div>`;
}

export function relation(action, record, description) {
  return button(
    action,
    `<span><strong>${escapeHtml(record.name || record.title)}</strong><small>${escapeHtml(description)}</small></span><span aria-hidden="true">›</span>`,
    `class="link-row" data-id="${escapeHtml(record.id)}"`,
  );
}

function datesFor(topic, today) {
  const { deadline, solicitation } = topic;
  if (topic.qualification.status === 'expired') return ['Closed ' + dateLabel(deadline)];
  const dates = solicitation?.dates || [];
  const next = dates.find((date) => date >= today && (!deadline || date <= deadline));
  if (next && next !== deadline)
    return ['Next due ' + dateLabel(next), deadline && 'Closes ' + dateLabel(deadline)];
  return deadline ? [(dates.length > 1 ? 'Closes ' : 'Due ') + dateLabel(deadline)] : [];
}

function topicLine(item, today) {
  return meta([
    item.decision === 'saved' && 'Saved',
    item.amended && 'Updated',
    !item.summary && item.solicitation?.number ? item.solicitation.number : item.agency,
    datesFor(item, today)[0],
  ]);
}
function companyLine(item) {
  return meta([
    item.awards.length + (item.awards.length === 1 ? ' award' : ' awards'),
    item.employees ? item.employees + ' employees' : 'Size unknown',
  ]);
}
export function resultList(items, selected, kind, today) {
  if (!items.length) return '<div class="no-results"><p>No results for these filters.</p></div>';
  const topics = kind === 'topic';
  return `<ul class="results">${items
    .map((item) => {
      const title = escapeHtml(item.title || item.name);
      const value = `<span class="min-w-0"><span class="result-title">${title}</span>
        <span class="meta">${topics ? topicLine(item, today) : companyLine(item)}</span></span>
        ${topics ? badge(item.qualification.status, rating(item).short) : ''}`;
      return `<li>${button(kind, value, `class="result" title="${title}" data-id="${escapeHtml(item.id)}" aria-pressed="${item.id === selected}" aria-controls="detail"`)}</li>`;
    })
    .join('')}</ul>`;
}

function scopeText(topic) {
  if (!topic.summary)
    return 'No description was available. Open the official notice to verify the work and submission route.';
  const sentences = topic.summary.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const listed = sentences.find((s) => s.length < 400 && /technologies of interest include/i.test(s));
  if (listed) return listed;
  const primary = sentences.find(
    (s) =>
      s.length < 400 &&
      /\b(technologies of interest include|this (?:sub)?topic seeks|the objective (?:of .{1,60} )?is|the expected end state|the (?:navy|air force|agency) seeks|the goal of this)\b/i.test(
        s,
      ),
  );
  return (
    primary ||
    (topic.summary.length > 400 ? topic.summary.slice(0, 320).replace(/\s+\S*$/, '') + '…' : topic.summary)
  );
}

function routeFacts(path, source, profile) {
  const line = (label, value) => (value ? `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>` : '');
  const blocked = path.status === 'blocked';
  const staffing = source.minStaff
    ? `Minimum ${source.minStaff} · Team limit ${profile.max}`
    : `No minimum found · Team limit ${profile.max}`;
  return `<dl class="fit-facts">
      ${blocked ? line('Restriction', source.excluded || path.reason.split(' Source evidence:')[0]) : ''}
      ${line('Matching skills', path.matched.join(', ') || (!blocked ? 'No matches found' : ''))}
      ${line('Not in profile', path.unknown.join(', '))}
      ${!blocked || source.minStaff ? line('Staffing', staffing) : ''}
    </dl>
    ${source.evidence ? `<details><summary>Source excerpt</summary><p class="quote">${escapeHtml(source.evidence)}</p></details>` : ''}`;
}

function answerPanel(topic) {
  const q = topic.qualification;
  if (!q.canAnswer) return '';
  const labels = { yes: 'Yes', no: 'No', partner: 'With a partner' };
  return `<div class="row">
    ${Object.entries(labels)
      .map(([value, label]) =>
        button(
          'answer',
          label,
          `class="decision" data-answer="${value}" aria-pressed="${q.answer === value}"`,
        ),
      )
      .join('')}
    ${q.answer ? button('answer', 'Clear answer', 'data-answer="" class="quiet"') : ''}
  </div>
  <small>This answer applies only to this listing.</small>`;
}

function assessment(topic, profile) {
  const q = topic.qualification;
  if (q.status === 'watch' || q.status === 'expired' || q.status === 'incomplete') {
    return `<div class="callout"><h3>${{ watch: 'Planning only', expired: 'Deadline passed', incomplete: 'Why this is unrated' }[q.status]}</h3>
      <p>${escapeHtml(q.reason)}</p></div>`;
  }
  const routes = q.approaches.map((path, i) => ({ path, source: topic.approaches[i] }));
  const main =
    (q.answer && routes.find((r) => r.path.status === q.status && r.path.reason === q.reason)) ||
    ['review', 'clarify', 'lower', 'blocked']
      .map((status) => routes.find((r) => r.path.status === status))
      .find(Boolean);
  const others = routes.filter((r) => r !== main);
  const explain = q.reason.split(' Source evidence:')[0];
  const plainMatch =
    main &&
    main.path.status === q.status &&
    !q.answer &&
    (q.reason.endsWith(main.path.reason) || q.reason.includes('Some capabilities match.'));
  const routeName = main?.path.name === 'Reported scope' ? 'this work' : main?.path.name;
  const requirements = main?.path.unknown.join(', ');
  const simple = `Can you confirm that your team can deliver ${routeName}${requirements ? ' including ' + requirements : ''}?`;
  const question =
    q.canAnswer && q.question === simple
      ? requirements
        ? 'Can your team cover the skills missing from your profile?'
        : 'Can your team deliver this work?'
      : q.question;
  const title = main && main.path.name !== 'Reported scope' ? main.path.name : 'Fit for your team';
  return `<div class="callout">
    <h3>${escapeHtml(title)}</h3>
    ${plainMatch && q.status !== 'review' ? '' : `<p>${escapeHtml(q.status === 'review' && plainMatch ? main.path.reason : explain)}</p>`}
    ${main ? routeFacts(main.path, main.source, profile) : ''}
    ${
      q.question
        ? `<div class="deciding stack">
      ${q.canAnswer ? `<strong>${escapeHtml(question)}</strong>` : `<strong>Check next</strong><span>${escapeHtml(question)}</span>`}
      ${answerPanel(topic)}
    </div>`
        : ''
    }
    </div>
    ${
      others.length
        ? `<details class="alternatives">
      <summary>Other approaches (${others.length})</summary>
      <p>Each approach is evaluated separately. One viable approach is enough for review.</p>
      ${others
        .map(
          ({ path, source }) => `<article class="approach">
        <div class="row split"><h4>${escapeHtml(path.name)}</h4>${badge(path.status, ratings[path.status][1])}</div>
        ${routeFacts(path, source, profile)}
      </article>`,
        )
        .join('')}
      </details>`
        : ''
    }`;
}

function analysisPanel(topic, codex) {
  const { analysis, qualification } = topic;
  if (['watch', 'expired', 'incomplete'].includes(qualification.status) && !analysis) return '';
  return `<section class="group">
    <div class="row split">
      <h3>Codex analysis</h3>
      ${codex.signedIn ? button('analyze', analysis ? 'Analyze again' : 'Analyze with Codex') : button('codex', 'Connect Codex')}
    </div>
    ${
      analysis
        ? `<p>${escapeHtml(analysis.summary)}</p>
      ${analysis.approach ? `<p><strong>Approach</strong> · ${escapeHtml(analysis.approach)}</p>` : ''}
      ${analysis.question ? `<p><strong>Question</strong> · ${escapeHtml(analysis.question)}</p>` : ''}
      ${analysis.risks?.length ? `<ul>${analysis.risks.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>` : ''}
      ${qualification.advice?.evidence ? `<p class="quote">${escapeHtml(qualification.advice.evidence)}</p>` : ''}`
        : '<p class="text-xs">Optional second opinion on risks and missing skills. Verified excerpts can change the match.</p>'
    }
    </section>`;
}

function noticeReference(topic) {
  if (topic.solicitation?.code) return 'Topic ' + topic.solicitation.code;
  if (topic.source !== 'grants') return topic.revision;
  const date = topic.revision?.match(/^([A-Za-z]{3} \d{1,2},? \d{4}|\d{4}-\d{2}-\d{2})\b/)?.[1];
  return date ? 'Updated ' + date : topic.revision && 'Revision ' + topic.revision;
}

function listingFacts(topic, today) {
  const values = [
    topic.amended && 'Updated notice',
    ...datesFor(topic, today),
    topic.funding,
    topic.solicitation?.number,
    noticeReference(topic),
  ];
  return values
    .filter(Boolean)
    .map((value) => `<span>${escapeHtml(value)}</span>`)
    .join('');
}

export function topicDetail(topic, state) {
  if (!topic) return '';
  const { status } = topic.qualification;
  const { solicitation } = topic;
  const titlesOnly = !topic.summary && solicitation?.number;
  const relatedTitles = titlesOnly
    ? state.topics.filter(
        (t) => t.agency === topic.agency && t.solicitation?.number === solicitation.number && !t.summary,
      ).length
    : 0;
  const description =
    relatedTitles > 1
      ? `This is one of ${relatedTitles} topic titles listed under ${solicitation.number} in your workspace.`
      : scopeText(topic);
  const companies = topic.awardLinks.map((match) => {
    const company = state.companies.find((c) => c.id === match.id);
    if (!company) return '';
    const work = company.awards.find((a) => a.id === match.awardId);
    return relation(
      'related-company',
      company,
      [match.overlap.join(', '), work?.title, work?.year].filter(Boolean).join(' · '),
    );
  });
  return `<header class="detail-head">
    <div class="row split"><span class="eyebrow">${meta([topic.agency, topic.program, topic.phase])}</span>${badge(status, rating(topic).label)}</div>
    <h2 id="detail-title" tabindex="-1">${escapeHtml(topic.title)}</h2>
    <p class="meta listing-facts">${listingFacts(topic, state.today)}</p>
    <div class="row split">${link(solicitation?.url || topic.url, status === 'watch' ? 'View forecast' : !solicitation?.url && topic.source === 'sbir' ? 'SBIR listing' : 'Official notice')}
      <div class="row">
        ${button('saved', topic.decision === 'saved' ? 'Saved' : 'Save', `class="decision" aria-pressed="${topic.decision === 'saved'}"`)}
        ${button('passed', topic.decision === 'passed' ? 'Restore' : 'Pass', `class="decision" aria-pressed="${topic.decision === 'passed'}"`)}
      </div>
    </div>
    </header>
    <section class="group">
      <h3>${status === 'watch' ? 'Planned work' : titlesOnly ? 'Research topic' : 'What the agency needs'}</h3>
      <p>${escapeHtml(description)}</p>
      ${topic.summary && description !== topic.summary ? `<details><summary>Full description</summary><p class="source-body">${escapeHtml(topic.summary)}</p></details>` : ''}
      ${assessment(topic, state.profile)}
      ${solicitation?.url && solicitation.url !== topic.url ? `<div>${link(topic.url, 'SBIR topic listing')}</div>` : ''}
    </section>
    ${
      companies.length
        ? `<section class="group">
      <h3>Companies with related awards</h3>
      ${companies.slice(0, 3).join('')}
      ${companies.length > 3 ? `<details><summary>Show ${companies.length - 3} more</summary>${companies.slice(3).join('')}</details>` : ''}
    </section>`
        : ''
    }
    ${analysisPanel(topic, state.codex)}
    ${['watch', 'expired', 'incomplete'].includes(status) ? '' : '<footer class="group muted">Verify eligibility, staffing and deadlines in the official notice.</footer>'}`;
}

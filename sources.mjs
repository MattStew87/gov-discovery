import { createHash } from 'node:crypto';
import { extractProfile, inferApproaches } from './domain.mjs';

const SBA = 'https://www.sbir.gov';
const SBA_API = 'https://api.www.sbir.gov/public/api';
const GRANTS = 'https://api.grants.gov/v1/api';
const SAM = 'https://api.sam.gov/opportunities/v2/search';
const REQUEST_TIMEOUT = 12000;
const SBIR_PAGES = 60;
const AWARD_PAGES = 3;
const MAX_PAGES = 4;
const detailCache = new Map();

// Only public listing details may be reused. Never cache authenticated requests.
async function publicDetail(fetch, key, load) {
  if (fetch !== globalThis.fetch) return load();
  const hit = detailCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await load();
  if (detailCache.size >= 1000) detailCache.delete(detailCache.keys().next().value);
  detailCache.set(key, { until: Date.now() + 30 * 60000, value });
  return value;
}
const PAGE_SIZE = 25;
const MONTHS = 'January February March April May June July August September October November December'.split(
  ' ',
);
const ENTITIES = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

function decode(value) {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, code) => {
    if (!code.startsWith('#')) return ENTITIES[code] ?? entity;
    const hex = code[1].toLowerCase() === 'x';
    const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}

function plain(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return decode(
    String(value)
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function stableId(prefix, ...parts) {
  return prefix + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
}

function safeUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(decode(value.trim()), base);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

function dateOnly(value) {
  const text = plain(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(text);
  const short = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?!\d)/.exec(text);
  const long = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})(?!\d)/.exec(text);
  const month =
    long &&
    MONTHS.findIndex((name) =>
      [name.toLowerCase(), name.slice(0, 3).toLowerCase()].includes(long[1].toLowerCase()),
    ) + 1;
  let parts;
  if (iso) parts = [iso[1], iso[2], iso[3]];
  else if (short) parts = [short[3], short[1], short[2]];
  else if (month) parts = [long[3], String(month), long[2]];
  else return '';
  const result = [parts[0], parts[1].padStart(2, '0'), parts[2].padStart(2, '0')].join('-');
  const test = new Date(result);
  return Number.isFinite(+test) && test.toISOString().startsWith(result) ? result : '';
}

function keywordMatch(query, ...texts) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const content = texts.map(plain).join(' ').toLowerCase();
  return words.every((word) => content.includes(word));
}

function buildTopic(source, fields) {
  const program = plain(fields.program);
  const summary = plain(fields.summary).slice(0, 12000);
  return {
    ...fields,
    agency: fields.agency || 'Agency unavailable',
    source,
    program,
    summary,
    approaches: inferApproaches(summary || fields.title),
    ...(program.toUpperCase() === 'STTR' ? { partnerRequired: true } : {}),
  };
}

async function request(fetch, url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT), ...options });
  if (!response.ok) throw new Error('Source request failed');
  return response;
}

function post(fetch, url, body) {
  return request(fetch, url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  }).then((response) => response.json());
}

function records(payload, key) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.[key])) return payload[key];
  if (Array.isArray(payload?.data)) return payload.data;
  throw new Error('Unrecognized source response');
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function unique(items) {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

function sbirId(kind, url, ...parts) {
  const match = url.match(new RegExp('^https?://(?:www\\.)?sbir\\.gov/' + kind + '/(\\d+)(?:[/?#]|$)', 'i'));
  return match ? 'sbir-' + kind + '-' + match[1] : stableId('sbir-' + kind + '-', ...parts);
}

function solicitationTopics(rows, query, today) {
  const topics = [];
  for (const solicitation of rows) {
    const upcoming = array(solicitation.application_due_date).map(dateOnly).filter(Boolean).sort();
    const deadline =
      dateOnly(solicitation.close_date) || upcoming.find((date) => date >= today) || upcoming.at(-1) || '';
    const program = plain(solicitation.program) || 'SBIR/STTR';
    const phase = plain(solicitation.phase);
    const parentLink = safeUrl(solicitation.solicitation_agency_url, SBA) || SBA + '/topics';
    const entries = array(solicitation.solicitation_topics);
    const fields =
      entries.length > 0
        ? entries
        : [
            {
              topic_title: solicitation.solicitation_title,
              topic_number: solicitation.solicitation_number,
              topic_description: solicitation.solicitation_description,
            },
          ];
    for (const entry of fields) {
      const children = array(entry.subtopics);
      const candidates = [
        { row: entry, heading: children.length > 0 },
        ...children.map((row) => ({ row, heading: false })),
      ];
      for (const { row, heading } of candidates) {
        const title = plain(row.topic_title ?? row.subtopic_title);
        const summary = plain(row.topic_description ?? row.subtopic_description);
        const code = plain(row.topic_number ?? row.subtopic_number);
        const agency = [solicitation.agency, row.branch || entry.branch || solicitation.branch]
          .map(plain)
          .filter(Boolean)
          .join(' / ');
        if (!title || !keywordMatch(query, title, summary, code, agency, program)) continue;
        const detailLink = safeUrl(row.sbir_topic_link ?? row.sbir_subtopic_link, SBA);
        const url = detailLink || safeUrl(entry.sbir_topic_link, SBA) || parentLink;
        topics.push(
          buildTopic('sbir', {
            id: sbirId(
              'topics',
              detailLink,
              agency,
              solicitation.solicitation_number,
              code,
              title,
              program,
              phase,
            ),
            title,
            agency,
            program,
            phase,
            deadline,
            url,
            summary,
            funding: '',
            solicitation: {
              number: plain(solicitation.solicitation_number),
              code,
              url: safeUrl(solicitation.solicitation_agency_url),
              dates: upcoming,
            },
            revision: plain(solicitation.occurrence_number || solicitation.release_date),
            ...(heading ? { heading } : {}),
          }),
        );
      }
    }
  }
  return unique(topics);
}

function awardCompanies(rows) {
  const companies = new Map();
  const ordered = [...rows].sort((left, right) => Number(right.award_year) - Number(left.award_year));
  for (const row of ordered) {
    const name = plain(row.firm);
    const title = plain(row.award_title);
    if (!name || !title) continue;
    const employees = Number(plain(row.number_employees).replaceAll(',', ''));
    const agency = [row.agency, row.branch].map(plain).filter(Boolean).join(' / ') || 'Agency unavailable';
    const year = Number(plain(row.award_year)) || Number(dateOnly(row.proposal_award_date).slice(0, 4));
    const amount = Number(plain(row.award_amount).replace(/[$,\s]/g, ''));
    if (!Number.isInteger(year) || year < 1900 || year > 2200) continue;
    const url = safeUrl(row.award_link, SBA);
    const summary = plain(row.abstract).slice(0, 4000);
    const capabilities = extractProfile(
      [title, summary, row.research_area_keywords].map(plain).join(' '),
    ).capabilities;
    const companyId = stableId(
      'sbir-company-',
      plain(row.uei || row.duns || row.company_id || name).toLowerCase(),
    );
    const company = companies.get(companyId) ?? {
      id: companyId,
      name,
      employees: null,
      capabilities: [],
      url: '',
      awards: [],
    };
    company.employees ??= Number.isInteger(employees) && employees > 0 ? employees : null;
    const website = plain(row.company_url);
    const websiteUrl = /^www\./i.test(website) ? 'https://' + website : website;
    company.url ||= safeUrl(websiteUrl) || url || SBA + '/awards';
    company.capabilities = [...new Set([...company.capabilities, ...capabilities])];
    company.awards.push({
      id: sbirId('awards', url, companyId, agency, row.contract, row.agency_tracking_number, title, year),
      title,
      agency,
      year,
      amount: Number.isFinite(amount) ? amount : 0,
      summary,
      url: url || SBA + '/awards',
      capabilities,
    });
    companies.set(companyId, company);
  }
  return [...companies.values()].map((company) => ({ ...company, awards: unique(company.awards) }));
}

function pageEntries(html, category) {
  const pattern = new RegExp(
    '<a\\b[^>]*\\bhref=["\'](?:https?://(?:www\\.)?sbir\\.gov)?(/' +
      category +
      '/\\d+)(?:/|[?#][^"\']*)?["\'][^>]*>([\\s\\S]*?)</a>',
    'gi',
  );
  return unique(
    [...html.matchAll(pattern)].map((match) => ({
      id: match[1],
      title: plain(match[2]),
      url: SBA + match[1],
    })),
  ).filter((entry) => entry.title);
}

function section(html, heading) {
  const pattern = new RegExp(
    '<h([2-5])\\b[^>]*>(?:<[^>]+>|\\s)*?' + heading + '(?:<[^>]+>|\\s)*?</h\\1>',
    'i',
  );
  const match = pattern.exec(html);
  if (!match) return '';
  const boundary = new RegExp('<h[1-' + match[1] + ']\\b|</section>|</main>|<footer\\b', 'i');
  return html.slice(match.index + match[0].length).split(boundary, 1)[0];
}

function sbirHtmlTopic(entry, html) {
  const text = plain(html);
  const summary = plain(section(html, 'Description'));
  const program = text.match(/Tagged as:\s*(SBIR\s*(?:\/|and)\s*STTR|SBIR|STTR)\b/i)?.[1] || 'SBIR/STTR';
  const phase = text.match(/Tagged as:[\s\S]{0,50}?\b(Phase\s+(?:II[I]?|I)\b)/i)?.[1] || '';
  const deadline = dateOnly(
    text.match(
      /Close Date:?\s+([A-Za-z]+\s+\d{1,2},\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})/i,
    )?.[1],
  );
  const agency = plain(section(html, 'Funding Agency')).split(/\bYear:\s/i)[0];
  const code = text.match(/Topic Number:\s*(.{1,100}?)\s+Solicitation Number:/i)?.[1] || '';
  const number =
    text.match(
      /Solicitation Number:\s*(.{1,150}?)\s+(?:Tagged as:|Solicitation Status:|Release Schedule)/i,
    )?.[1] || '';
  const official = html.match(
    /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>\s*View Official Solicitation\s*<\/a>/i,
  )?.[1];
  const dates = (text.match(/Due Date\(s\):?\s*(.{1,500}?)\s+Close Date\b/i)?.[1] || '')
    .split(';')
    .map(dateOnly)
    .filter(Boolean)
    .sort();
  return buildTopic('sbir', {
    id: sbirId('topics', entry.url),
    title: entry.title,
    agency,
    program,
    phase,
    deadline,
    revision: code,
    solicitation: { number, code, url: safeUrl(official), dates },
    url: entry.url,
    summary,
    funding: '',
  });
}

function sbirHtmlAward(entry, html) {
  const text = plain(html);
  const awardee = section(html, 'Awardee');
  const companyLink = awardee.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
  const agency = plain(section(html, 'Awarding Agency')).split(/\b(?:Branch|Total Award Amount):/i)[0];
  return {
    award_title: entry.title,
    award_link: entry.url,
    firm: plain(companyLink?.[2]),
    company_url: safeUrl(companyLink?.[1], SBA),
    uei: text.match(/\bUEI:\s*([A-Z0-9]{12})\b/i)?.[1],
    agency,
    branch: text.match(/\bBranch:\s*(.*?)\s*Total Award Amount:/i)?.[1],
    award_year: text.match(/\bAward Year:?\s+(\d{4})\b/i)?.[1],
    award_amount: text.match(/Total Award Amount:\s*\$?([\d,.]+)/i)?.[1],
    abstract: plain(section(html, 'Abstract')),
  };
}

async function collect(entries, read) {
  const output = [];
  for (let i = 0; i < entries.length; i += 4) {
    output.push(...(await Promise.allSettled(entries.slice(i, i + 4).map(read))));
  }
  return output;
}

async function sbirPages(fetch, category, query, parsePage) {
  const url = new URL('/' + category, SBA);
  if (query) url.searchParams.set('keywords', query);
  if (category === 'topics') url.searchParams.set('status', 'Open');
  const html = await request(fetch, url).then((response) => response.text());
  const entries = pageEntries(html, category);
  if (
    !entries.length &&
    !/\b(?:no results|0 results|no (?:matching )?(?:records|topics|awards) found)\b/i.test(plain(html))
  ) {
    throw new Error('Unrecognized SBIR.gov listing');
  }
  let limited = false;
  {
    // Rebuild each URL on the known host and stop on repeats or partial responses.
    let listing = html;
    for (let page = 1; ; page++) {
      if (!new RegExp('[?&]page=' + page + '(?![0-9])').test(decode(listing))) break;
      if (page >= (category === 'topics' ? SBIR_PAGES : AWARD_PAGES)) {
        limited = true;
        break;
      }
      url.searchParams.set('page', String(page));
      try {
        listing = await request(fetch, url).then((response) => response.text());
        const more = pageEntries(listing, category).filter(
          (item) => !entries.some((old) => old.id === item.id),
        );
        if (!more.length) {
          limited = true;
          break;
        }
        entries.push(...more);
      } catch {
        limited = true;
        break;
      }
    }
  }
  const details = await collect(entries, async (entry) => {
    const detail = await publicDetail(fetch, entry.url, async () => {
      const html = await request(fetch, entry.url).then((response) => response.text());
      const item = parsePage(entry, html);
      if (category === 'topics' && item.agency === 'Agency unavailable' && !item.deadline && !item.summary)
        throw Error('Missing detail');
      return item;
    });
    return detail;
  });
  const items = details.filter((result) => result.status === 'fulfilled').map((result) => result.value);
  if (entries.length && !items.length) throw new Error('SBIR.gov details unavailable');
  if (category === 'topics') {
    for (let i = 0; i < items.length; i++) {
      const parent = items[i];
      if (
        !parent.summary &&
        parent.revision &&
        items.some((t) => t.agency === parent.agency && t.revision.startsWith(parent.revision + '.'))
      )
        items[i] = { ...parent, heading: true };
    }
  }
  return { items, partial: limited || items.length < entries.length };
}

async function sbirTopics(fetch, query, today) {
  try {
    const response = await request(fetch, SBA_API + '/solicitations?open=1&rows=50');
    let rows = records(await response.json(), 'solicitations');
    let items = solicitationTopics(rows, query, today);
    const seen = new Set();
    let partial = false;
    for (let start = 50; rows.length >= 50; start += 50) {
      const fingerprint = stableId('page-', rows);
      if (seen.has(fingerprint) || start >= 500) {
        partial = true;
        break;
      }
      seen.add(fingerprint);
      try {
        const page = await request(fetch, SBA_API + '/solicitations?open=1&rows=50&start=' + start);
        rows = records(await page.json(), 'solicitations');
        items = unique([...items, ...solicitationTopics(rows, query, today)]);
      } catch {
        partial = true;
        break;
      }
    }
    if (items.length && !partial) return { items, warning: '' };
    if (items.length) {
      try {
        const listing = await sbirPages(fetch, 'topics', query, sbirHtmlTopic);
        if (listing.items.length > items.length)
          return { items: listing.items, warning: listing.partial ? 'Partial SBIR.gov listing.' : '' };
      } catch {
        /* Retain the successfully retrieved API pages. */
      }
      return { items, warning: 'Partial SBIR.gov API coverage. The source stopped or repeated a page.' };
    }
  } catch {
    // The official feeds are periodically unavailable. The public listings are also official sources.
  }
  const { items, partial } = await sbirPages(fetch, 'topics', query, sbirHtmlTopic);
  return {
    items,
    warning: partial
      ? 'Some SBIR.gov topic details or pages were unavailable or reached the 60-page cap.'
      : '',
  };
}

async function sbirAwards(fetch, query) {
  try {
    if (query) {
      const { items, partial } = await sbirPages(fetch, 'awards', query, sbirHtmlAward);
      const companies = awardCompanies(items);
      if (items.length && !companies.length) throw new Error('Unrecognized SBIR.gov award details');
      return {
        items: companies,
        warning: partial
          ? 'SBIR.gov award search is partial (up to three pages).'
          : 'SBIR.gov awards cover up to three pages per search.',
      };
    }
    const response = await request(fetch, SBA_API + '/awards?rows=100');
    const rows = records(await response.json(), 'awards');
    const companies = awardCompanies(rows);
    if (companies.length)
      return {
        items: companies,
        warning: 'SBIR.gov awards cover up to 100 recent records. Use keywords to find historical awards.',
      };
  } catch {
    if (query) throw new Error('SBIR.gov award search unavailable');
  }
  const { items, partial } = await sbirPages(fetch, 'awards', query, sbirHtmlAward);
  const companies = awardCompanies(items);
  if (items.length && !companies.length) throw new Error('Unrecognized SBIR.gov award details');
  return {
    items: companies,
    warning: partial
      ? 'SBIR.gov award search is partial (up to three pages).'
      : 'SBIR.gov awards cover up to three pages per search.',
  };
}

async function syncSbir(fetch, query, today, awardQuery) {
  const [topicResult, awardResult] = await Promise.allSettled([
    sbirTopics(fetch, query, today),
    sbirAwards(fetch, awardQuery || query),
  ]);
  const topics = topicResult.status === 'fulfilled' ? topicResult.value.items : [];
  const companies = awardResult.status === 'fulfilled' ? awardResult.value.items : [];
  const warnings = [
    topicResult.status === 'fulfilled'
      ? topicResult.value.warning
      : 'SBIR.gov topics could not be retrieved. Try again or check the funding opportunities page.',
    awardResult.status === 'fulfilled'
      ? awardResult.value.warning
      : 'SBIR.gov awards could not be retrieved. Try again or check the public awards page.',
  ].filter(Boolean);
  return { topics, companies, warnings };
}

async function paged(read, key) {
  const seen = new Map();
  let offset = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    try {
      const { items, total } = await read(offset);
      if (!Array.isArray(items)) throw Error('Missing page');
      const count = seen.size;
      for (const row of items) seen.set(key(row), row);
      offset += items.length;
      if ((total != null && seen.size >= Number(total)) || (total == null && items.length < PAGE_SIZE))
        return { rows: [...seen.values()], partial: false };
      if (count === seen.size) break;
    } catch (error) {
      if (!i) throw error;
      break;
    }
  }
  return { rows: [...seen.values()], partial: true };
}

async function syncGrants(fetch, query) {
  const { rows, partial } = await paged(
    async (startRecordNum) => {
      const payload = await post(fetch, GRANTS + '/search2', {
        rows: PAGE_SIZE,
        keyword: query,
        oppStatuses: 'posted',
        sortBy: 'openDate|desc',
        eligibilities: query ? '' : '23|99',
        startRecordNum,
      });
      if (payload?.errorcode !== 0) throw Error('Invalid grants response');
      return { items: payload.data?.oppHits, total: payload.data?.hitCount };
    },
    (row) => row.id,
  );
  const hits = rows.filter(
    (row) => /^\d+$/.test(String(row.id)) && plain(row.title) && row.oppStatus === 'posted',
  );
  const details = await collect(hits, (row) =>
    publicDetail(fetch, 'grant:' + row.id, () =>
      post(fetch, GRANTS + '/fetchOpportunity', {
        opportunityId: Number(row.id),
      }).then((result) => {
        if (result?.errorcode !== 0 || !result.data?.synopsis) throw new Error('Missing grant synopsis');
        return result.data;
      }),
    ),
  );
  const topics = hits.map((row, index) => {
    const detail = details[index].value;
    const synopsis = detail?.synopsis;
    const funding = Number(String(synopsis?.awardCeiling ?? '').replace(/[^\d.]/g, ''));
    return buildTopic('grants', {
      id: 'grants-' + row.id,
      title: plain(row.title),
      agency: plain(row.agencyName || row.agencyCode),
      program: plain(detail?.alns?.[0]?.programTitle) || 'Grant',
      phase: '',
      deadline: dateOnly(row.closeDate),
      url: 'https://www.grants.gov/search-results-detail/' + row.id,
      summary: synopsis?.synopsisDesc || '',
      funding:
        funding > 0
          ? 'Up to ' +
            funding.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
          : '',
      revision: plain(synopsis?.lastUpdatedDate || detail?.revision),
    });
  });
  const warnings = [];
  if (partial) warnings.push('Partial Grants.gov search. Up to 100 posted records per query.');
  if (details.some((detail) => detail.status === 'rejected'))
    warnings.push('Some Grants.gov summaries were unavailable. Check the official notices.');
  return { topics: unique(topics), companies: [], warnings };
}

function mmddyyyy(date) {
  return date.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
}

async function syncSam(fetch, query, apiKey, now) {
  if (!apiKey) return { topics: [], companies: [], warnings: ['Enter a SAM.gov API key to sync SAM.gov.'] };
  const from = new Date(now.getTime() - 90 * 86400000);
  const url = new URL(SAM);
  url.search = new URLSearchParams({
    api_key: apiKey,
    postedFrom: mmddyyyy(from),
    postedTo: mmddyyyy(now),
    limit: String(PAGE_SIZE),
  });
  if (query) url.searchParams.set('title', query);
  const { rows, partial } = await paged(
    async (offset) => {
      url.searchParams.set('offset', String(offset));
      const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT), redirect: 'error' });
      if (response.status === 404 && !offset) return { items: [], total: 0 };
      if (!response.ok) throw Error('SAM.gov request failed');
      const payload = await response.json();
      return { items: payload?.opportunitiesData, total: payload?.totalRecords };
    },
    (row) => row.noticeId,
  );
  const clean = (value) => plain(value).replaceAll(apiKey, '').replaceAll(encodeURIComponent(apiKey), '');
  const topics = rows
    .filter(
      (row) =>
        /^[a-f0-9]{32}$/i.test(row.noticeId) &&
        !row.noticeId.includes(apiKey) &&
        clean(row.title) &&
        String(row.active).toLowerCase() !== 'no' &&
        /^(?:Solicitation|Combined Synopsis\/Solicitation)$/i.test(row.type),
    )
    .map((row) =>
      buildTopic('sam', {
        id: 'sam-' + row.noticeId,
        title: clean(row.title),
        agency: clean(row.fullParentPathName || row.department),
        program: clean(row.type),
        phase: '',
        deadline: dateOnly(clean(row.responseDeadLine)),
        url: 'https://sam.gov/opp/' + row.noticeId + '/view',
        funding: '',
        summary: /^https?:\/\//i.test(plain(row.description)) ? '' : clean(row.description),
        revision: clean(row.postedDate),
      }),
    );
  const warnings = partial ? ['Partial SAM.gov search. Up to 100 records from the previous 90 days.'] : [];
  return { topics: unique(topics), companies: [], warnings };
}

const NASA = 'https://www.hq.nasa.gov/office/procurement/forecast/';
const DOE = 'https://www.energy.gov/osbp/acquisition-forecast';

async function forecast(fetch, source, query) {
  const nasa = source === 'nasa';
  const url = nasa ? NASA + 'NAF.html' : DOE;
  let rows;
  if (nasa) {
    const xlsx = await import('read-excel-file/node');
    const data = await request(fetch, NASA + 'AcqForecastNew.xlsx', { redirect: 'error' });
    const bytes = Buffer.from(await data.arrayBuffer());
    if (bytes.length > 10_000_000) throw Error('Unexpected workbook size');
    rows = xlsx.readSheet ? await xlsx.readSheet(bytes, 1) : await xlsx.default(bytes, { sheet: 1 });
  } else {
    const { parse } = await import('csv-parse/sync');
    const page = await request(fetch, DOE, { redirect: 'error' }).then((r) => r.text());
    const slug = page.match(
      /href=["'](\/documents\/osbp-acquisition-forecast-public-[a-z0-9-]+csv)["']/i,
    )?.[1];
    if (!slug) throw Error('Missing DOE CSV');
    const csv = await request(fetch, new URL(slug, DOE)).then((r) => r.arrayBuffer());
    if (csv.byteLength > 10_000_000) throw Error('Unexpected export size');
    let text;
    try {
      text = new TextDecoder('utf8', { fatal: true }).decode(csv);
    } catch {
      text = new TextDecoder('windows-1252').decode(csv);
    }
    rows = parse(text, { bom: true, skip_empty_lines: true, relax_quotes: true });
  }
  const [header, ...data] = rows;
  if (
    !header.includes(nasa ? 'SourceID' : 'Current Contract Number') ||
    !header.includes(nasa ? 'TitleOfRequirement' : 'Acquisition Description')
  )
    throw Error('Unknown forecast format');
  const topics = [];
  for (const row of data) {
    const field = (name) => plain(row[header.indexOf(name)]);
    if (
      nasa &&
      (!['New', 'Revised'].includes(field('AcquisitionStatus')) ||
        field('AcquisitionPhase') !== 'Acquisition Planning')
    )
      continue;
    const id = field(nasa ? 'SourceID' : 'Current Contract Number');
    const description = field(nasa ? 'TitleOfRequirement' : 'Acquisition Description');
    if (!id || !description) continue;
    const office = field(nasa ? 'BuyingOffice' : 'Program Office');
    const summary = nasa
      ? [field('Summary'), field('Description')].filter(Boolean).join(' ') || description
      : description;
    if (!keywordMatch(query, description, summary, office, field('NAICS Code'))) continue;
    const quarter = [field('QtrSolOrNOFORelease'), field('FYofSolOrNOFORelease')].filter(Boolean).join(' ');
    topics.push(
      buildTopic(source, {
        id: source + '-' + id,
        agency: [source.toUpperCase(), office].filter(Boolean).join(' / '),
        title: description.length > 180 ? description.slice(0, 177) + '…' : description,
        summary,
        program: 'Forecast',
        phase: nasa ? 'Acquisition planning' : 'Recompete research',
        deadline: '',
        url,
        revision: quarter ? 'Planned release ' + quarter : '',
        funding: field(nasa ? 'EstimatedContractValue' : 'Estimated Value Range'),
      }),
    );
  }
  if (!query && !topics.length) throw Error('Empty forecast');
  return {
    topics: unique(topics),
    companies: [],
    warnings: [
      nasa
        ? 'NASA planning records are forecasts. Confirm the solicitation before bidding.'
        : 'DOE records describe incumbent work. A follow-on opportunity is unconfirmed.',
    ],
  };
}

export async function sync(
  source,
  { apiKey, query, awardQuery, fetch = globalThis.fetch, now = new Date() } = {},
) {
  query = typeof query === 'string' ? query.trim().slice(0, 150) : '';
  try {
    switch (source) {
      case 'sbir':
        return await syncSbir(fetch, query, now.toISOString().slice(0, 10), plain(awardQuery).slice(0, 150));
      case 'nasa':
      case 'doe':
        return await forecast(fetch, source, query);
      case 'grants':
        return await syncGrants(fetch, query);
      case 'sam':
        return await syncSam(fetch, query, typeof apiKey === 'string' ? apiKey.trim() : '', now);
      default:
        return { topics: [], companies: [], warnings: ['Select SBIR.gov, Grants.gov, or SAM.gov to sync.'] };
    }
  } catch {
    if (source === 'nasa' || source === 'doe')
      return {
        topics: [],
        companies: [],
        warnings: [source.toUpperCase() + ' forecast sync failed. Check the agency publication.'],
      };
    const warning =
      source === 'sam'
        ? 'SAM.gov sync failed. Check your API key or try again later.'
        : 'Grants.gov sync failed. Try again later or check the official search.';
    return { topics: [], companies: [], warnings: [warning] };
  }
}

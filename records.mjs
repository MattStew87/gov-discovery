import { inferApproaches } from './domain.mjs';

export class InputError extends Error {}
export function check(condition, message) {
  if (!condition) throw new InputError(message);
}
export const sources = ['sbir', 'grants', 'nasa', 'doe', 'sam'];
export function str(value, max = 300, optional = false) {
  if (optional && value == null) return '';
  check(
    typeof value === 'string' && (optional || value.trim()) && value.length <= max,
    'Check missing or oversized text fields.',
  );
  return value.trim();
}
function labels(values = []) {
  check(Array.isArray(values) && values.length <= 150, 'Use a list of up to 150 capabilities.');
  return [...new Set(values.map((item) => str(item, 200)))];
}
function url(value) {
  const link = str(value, 2048);
  check(
    URL.canParse(link) &&
      new URL(link).protocol === 'https:' &&
      !new URL(link).username &&
      !new URL(link).password,
    'Use HTTPS evidence links without credentials.',
  );
  return link;
}
function whole(n, min = 0, max = 10000000) {
  check(
    Number.isSafeInteger(n) && n >= min && n <= max,
    `Expected a whole number between ${min} and ${max}.`,
  );
  return n;
}
export function companyProfile(p) {
  const core = whole(p.core, 2, 50);
  const capabilities = labels(p.capabilities);
  check(capabilities.length, 'Confirm at least one capability.');
  return {
    name: str(p.name),
    core,
    max: whole(p.max, core, 50),
    capabilities,
    ideas: str(p.ideas, 3000, true),
    partner: typeof p.partner === 'boolean' ? p.partner : null,
  };
}
function approach(a) {
  return {
    name: str(a.name, 500),
    needs: labels(a.needs),
    question: str(a.question, 2000, true),
    evidence: str(a.evidence, 12000, true),
    ...(a.minStaff != null && { minStaff: whole(a.minStaff, 1) }),
    ...(a.excluded && { excluded: str(a.excluded, 3000) }),
  };
}
function solicitationReference(reference) {
  const { number, code, url: address, dates } = reference;
  const target = typeof address === 'string' && URL.canParse(address) ? new URL(address) : null;
  const official =
    target?.protocol === 'https:' &&
    !target.port &&
    !target.username &&
    !target.password &&
    /\.(gov|mil)$/i.test(target.hostname);
  const validDate = (value) =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value);
  return {
    number: str(number, 300, true),
    code: str(code, 300, true),
    url: official ? target.href : '',
    dates: Array.isArray(dates) ? [...new Set(dates.filter(validDate))].sort() : [],
  };
}
function topic(t, source) {
  const deadline = str(t.deadline, 10, true);
  check(
    !deadline ||
      (/^\d{4}-\d\d-\d\d$/.test(deadline) &&
        Number.isFinite(Date.parse(deadline)) &&
        new Date(deadline).toISOString().startsWith(deadline)),
    'Invalid deadline. Use YYYY-MM-DD or leave it empty.',
  );
  const title = str(t.title, 1500),
    summary = str(t.summary, 80000, true).replaceAll('â€™', '’');
  // Recompute inferred paths when replaying a public snapshot under revised rules.
  const options =
    source === 'sbir' && t.source === 'sbir'
      ? inferApproaches(summary || title, title)
      : t.approaches?.length
        ? t.approaches
        : inferApproaches(summary || title, title);
  check(Array.isArray(options) && options.length <= 40, 'Invalid approaches.');
  return {
    id: str(t.id),
    title,
    agency: str(t.agency, 500),
    program: str(t.program, 500, true),
    phase: str(t.phase, 120, true),
    source,
    url: url(t.url),
    ...(source === 'sbir' && t.solicitation ? { solicitation: solicitationReference(t.solicitation) } : {}),
    deadline,
    summary,
    funding: str(t.funding, 500, true),
    revision: str(t.revision, 300, true),
    heading: t.heading === true,
    partnerRequired: t.partnerRequired === true,
    approaches: options.map(approach),
  };
}
function firm(c) {
  check(Array.isArray(c.awards) && c.awards.length <= 1000, 'Invalid award history.');
  return {
    id: str(c.id),
    name: str(c.name, 500),
    employees: c.employees == null ? null : whole(c.employees),
    capabilities: labels(c.capabilities),
    url: url(c.url),
    ...(c.contactUrl && { contactUrl: url(c.contactUrl) }),
    awards: c.awards.map((a) => ({
      id: str(a.id),
      title: str(a.title, 1500),
      agency: str(a.agency, 500),
      year: whole(a.year, 1900, 2200),
      amount: a.amount == null ? null : money(a.amount),
      summary: str(a.summary, 80000, true),
      url: url(a.url),
      capabilities: labels(a.capabilities),
    })),
  };
}
function money(n) {
  check(Number.isFinite(n) && n >= 0, 'Invalid award amount.');
  return n;
}
export function records({ topics = [], companies = [] }, source) {
  check(
    Array.isArray(topics) && Array.isArray(companies) && topics.length + companies.length <= 2000,
    'Import up to 2,000 records per batch.',
  );
  try {
    return { topics: topics.map((t) => topic(t, source)), companies: companies.map(firm) };
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError('Check the record format and required fields.');
  }
}

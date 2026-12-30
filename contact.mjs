import { check } from './records.mjs';

// Only read official SBA pages. External links are for the user to review.
function publicPage(url, kind) {
  return new RegExp('^https://www\\.sbir\\.gov/' + kind + '/[0-9]+/?$').test(url);
}
function clean(value = '') {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}
export function parseContact(html, evidence) {
  for (const role of ['Business Contact', 'Principal Investigator']) {
    const section = html
      .split(new RegExp('<h[2-5][^>]*>\\s*' + role + '\\s*</h[2-5]>', 'i'))[1]
      ?.split(/<\/div>|<h[1-5]|<\/section>/i)[0];
    if (!section) continue;
    const email = section.match(/href=["']mailto:\s*([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\s*["']/i)?.[1];
    if (!email || email.length > 254) continue;
    const name = clean(section.match(/Name:\s*(?:<\/strong>)?([^<]+)/i)?.[1]);
    return { role, name, email, evidence };
  }
  return null;
}
export async function discoverContact(company, fetchPage = fetch) {
  check(company.source === 'sbir', 'Contact lookup requires a public SBIR record.');
  let count = 0,
    failed = 0;
  async function read(url) {
    count++;
    try {
      const res = await fetchPage(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw Error();
      const html = await res.text();
      if (html.length > 3000000) throw Error();
      return html;
    } catch {
      failed++;
      return '';
    }
  }
  const awards = company.awards.filter((a) => publicPage(a.url, 'awards')).sort((a, b) => b.year - a.year);
  for (const award of awards.slice(0, 3)) {
    const contact = parseContact(await read(award.url), award.url);
    if (contact) return contact;
  }
  if (publicPage(company.url, 'portfolio')) {
    const html = await read(company.url);
    const link = html.match(/href=["'](https?:\/\/[^"'<> ]+)["'][^>]*>\s*View website\s*<\/a>/i)?.[1];
    if (link && URL.canParse(link)) {
      const parsed = new URL(link);
      if (!parsed.username && !parsed.password && parsed.hostname.includes('.'))
        return { url: parsed.href, evidence: company.url };
    }
  }
  check(!failed || failed < count, 'SBIR contact records are temporarily unavailable. Try again later.');
  return null;
}

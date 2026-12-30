import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, companyProfile, records } from '../records.mjs';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../store.mjs';
import { sync } from '../sources.mjs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const statuses = {
  review: 'Worth reviewing',
  clarify: 'Needs clarification',
  incomplete: 'Missing details',
  lower: 'Lower fit',
  blocked: 'Blocked',
  expired: 'Closed',
  teaming: 'Find a partner',
  watch: 'Watch',
};

async function stage(folder, work) {
  mkdirSync(folder, { recursive: true });
  const verdict = join(folder, 'check.md');
  writeFileSync(verdict, 'fail: incomplete\n');
  try {
    const { value, evidence } = await work(folder);
    writeFileSync(verdict, 'pass\n\n' + evidence + '\n');
    return value;
  } catch (error) {
    writeFileSync(verdict, 'fail: ' + error.message.split('\n')[0] + '\n');
    throw error;
  }
}

function validate(raw, profile) {
  const batch = records(raw, 'sbir');
  batch.topics = batch.topics.filter((t) => !t.heading);
  const { topics, companies } = batch;
  check(topics.length, 'No SBIR listings returned.');
  check(new Set(topics.map((t) => t.id)).size === topics.length, 'Duplicate topic IDs.');
  check(new Set(topics.map((t) => new URL(t.url).href)).size === topics.length, 'Duplicate topic URLs.');
  check(new Set(companies.map((c) => c.id)).size === companies.length, 'Duplicate company IDs.');
  const { retrieved, warnings = [] } = raw;
  check(
    typeof retrieved === 'string' && Number.isFinite(Date.parse(retrieved)),
    'Missing retrieval timestamp.',
  );
  check(Array.isArray(warnings) && warnings.every((w) => typeof w === 'string'), 'Invalid source notices.');
  const descriptionCount = topics.filter((t) => t.summary).length;
  const total = topics.length;
  const notices = [...warnings];
  if (descriptionCount < total)
    notices.push(`${total - descriptionCount} listings lack descriptions. Verify the original notices.`);
  const metadata = { name: profile.name, retrieved, total, descriptionCount, warnings: notices };
  return {
    value: { batch, metadata },
    evidence: `${total} unique listings · ${descriptionCount} descriptions · ${companies.length} companies`,
  };
}

function score(folder, batch, metadata, extra, profile) {
  const db = new Store(join(folder, 'discovery.sqlite'));
  try {
    const ids = new Set(batch.topics.map((t) => 'sbir:' + t.id));
    const existing = db.sql('SELECT id FROM opportunity').all();
    check(
      existing.every((t) => ids.has(t.id)),
      'Snapshot changed. Use a new run folder.',
    );
    db.update(companyProfile(profile));
    db.ingest(batch, 'sbir');
    if (extra) db.ingest(extra, 'sbir');
    const { topics, today, companies } = db.view();
    check(
      topics.length === metadata.total && topics.every((t) => ids.delete(t.id)),
      'Incomplete review. Check source preferences.',
    );
    const counts = Object.fromEntries(Object.keys(statuses).map((key) => [key, 0]));
    for (const { qualification: q } of topics) {
      check(Object.hasOwn(counts, q.status) && q.reason, 'Missing qualification verdict.');
      counts[q.status]++;
    }
    writeFileSync(join(folder, 'run.json'), json(metadata));
    return {
      value: { topics, today, companies, counts },
      evidence: `${topics.length} qualified on ${today} UTC · ${JSON.stringify(counts)}`,
    };
  } finally {
    db.close();
  }
}

function report(folder, metadata, { topics, today, companies, counts }, profile) {
  const results = join(folder, 'results.json');
  writeFileSync(results, json({ ...metadata, assessed: today, profile, counts, topics, companies }));
  const fields = { ...profile, ...metadata, today };
  const header = readFileSync(new URL('../_templates/summary.md', import.meta.url), 'utf8')
    .trim()
    .replace(/{{(\w+)}}/g, (_, key) => {
      check(Object.hasOwn(fields, key), 'Unknown template field.');
      return fields[key];
    });
  const lines = [
    header,
    '',
    `${metadata.total} listings · ${metadata.descriptionCount} descriptions · ${companies.length} companies`,
    '',
    ...Object.entries(counts).map(([status, n]) => `- ${statuses[status]} · ${n}`),
    '',
    ...metadata.warnings.map((w) => `> ${w}`),
    '',
    '## Worth reviewing',
    '',
    '[Full results](results.json) include each determination and its supporting evidence. Verify eligibility and timing with the source.',
    '',
  ];
  for (const topic of topics.filter((t) => t.qualification.status === 'review')) {
    const title = topic.title.replace(/\s+/g, ' ').replace(/[\\[\]<>]/g, '\\$&');
    lines.push(`- [${title}](<${new URL(topic.url).href}>) · ${topic.deadline || 'Deadline unknown'}`);
  }
  if (!counts.review) lines.push('No listings reached this category.');
  lines.push('', '## First clarification checks', '');
  for (const t of topics.filter((t) => t.qualification.status === 'clarify').slice(0, 5)) {
    lines.push(
      '- [' +
        t.title.replace(/[<>[\]]/g, '') +
        '](<' +
        new URL(t.url).href +
        '>) · ' +
        t.qualification.question,
    );
  }
  writeFileSync(join(folder, 'summary.md'), lines.join('\n') + '\n');
  check(read(results).topics.length === metadata.total, 'Incomplete review export.');
  return {
    value: counts,
    evidence: `Exported ${topics.length} listings and linked ${counts.review} priority notices.`,
  };
}

export async function review(directory, confirmedProfile) {
  const profile = companyProfile(confirmedProfile);
  const root = resolve(directory || join('data', 'runs', String(Date.now())));
  const { batch, metadata, extra } = await stage(join(root, '01_collect'), async (folder) => {
    const source = join(folder, 'source.json');
    if (!directory) {
      const result = await sync('sbir');
      writeFileSync(source, json({ ...result, retrieved: new Date().toISOString() }), { flag: 'wx' });
    }
    const raw = read(source);
    const categories = join(folder, 'categories.json');
    if (existsSync(categories)) {
      const urls = new Set(read(categories));
      for (const item of raw.topics) {
        if (!item.summary && urls.delete(item.url)) item.heading = true;
      }
      check(!urls.size, 'Check category URLs against this snapshot.');
      raw.warnings = [
        ...(raw.warnings || []),
        'Category labels use prior screening of matching source links.',
      ];
    }
    const checked = validate(raw, profile);
    const awardPath = join(folder, 'awards.json');
    if (existsSync(awardPath)) {
      const { companies, warnings = [], query, retrieved } = read(awardPath);
      check(
        Array.isArray(companies) && Array.isArray(warnings) && warnings.every((w) => typeof w === 'string'),
        'Invalid award supplement.',
      );
      checked.value.extra = records({ companies }, 'sbir');
      checked.value.metadata.awardSearch = { query, retrieved };
      checked.value.metadata.warnings = [
        ...new Set([
          ...checked.value.metadata.warnings,
          ...warnings.filter((w) => !w.includes('open topics')),
        ]),
      ];
      checked.evidence += ' + ' + companies.length + ' supplemental company records';
    }
    return checked;
  });
  const scored = await stage(join(root, '02_qualify'), (folder) =>
    score(folder, batch, metadata, extra, profile),
  );
  const counts = await stage(join(root, '03_review'), (folder) => report(folder, metadata, scored, profile));
  return { root, counts, companies: scored.companies.length };
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  check(
    !folder || dirname(resolve(folder)) === resolve('data/runs'),
    'Choose a run folder inside data/runs.',
  );
  check(existsSync('data/workspace/discovery.sqlite'), 'Set up your company in the app first.');
  const db = new DatabaseSync(resolve('data/workspace/discovery.sqlite'), { readOnly: true });
  const saved = db.prepare('SELECT body FROM profile ORDER BY version DESC LIMIT 1').get();
  db.close();
  check(saved, 'Upload and confirm your company statement in the app first.');
  const { root, counts, companies } = await review(folder, JSON.parse(saved.body));
  console.log(root, counts, companies, 'unique companies');
}

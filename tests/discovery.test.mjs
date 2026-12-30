import test from 'node:test';
import assert from 'node:assert/strict';
import { Discovery } from '../discovery.mjs';
import { Store } from '../store.mjs';
import { discoverContact } from '../contact.mjs';
import { companyProfile, records } from '../records.mjs';
import { topic } from './fixture.mjs';

const profile = companyProfile({
  name: 'Test team',
  core: 2,
  max: 7,
  capabilities: ['Telemetry processing'],
});
const lead = {
  ...topic,
  deadline: '2099-02-01',
  summary: 'Telemetry processing and sensor integration are required.',
};
test('no requests before setup, no duplicate jobs, catch up after downtime and retain records on failure', async (t) => {
  const store = new Store(':memory:');
  let time = Date.now(),
    calls = 0;
  const create = () =>
    new Discovery(
      store,
      async (source, opts) => {
        assert.equal(source, 'sbir');
        assert.equal(opts.awardQuery, '');
        if (++calls === 2) throw Error();
        return { topics: [lead], companies: [] };
      },
      { now: () => time },
    );
  let d = create();
  t.after(() => {
    d.close();
    store.close();
  });
  d.refresh(true);
  assert.equal(d.jobs.size, 0);
  store.update(profile);
  store.configure({ sources: ['sbir'] });
  d.refresh(true);
  d.refresh();
  await Promise.all(d.jobs.values());
  assert.equal(calls, 1);
  d.close();
  d = create();
  d.refresh(true);
  assert.equal(d.jobs.size, 0);
  time += 21600000;
  d.refresh(true);
  await Promise.all(d.jobs.values());
  assert.equal(d.health.get('sbir').status, 'error');
  assert.equal(store.view().topics.length, 1);
  time += 1800000;
  d.refresh(true);
  await Promise.all(d.jobs.values());
  assert.equal(calls, 3);
  assert.equal(d.health.get('sbir').added, 0);
  store.configure({ sources: ['sbir'], automatic: false });
  time += 21600000;
  d.refresh(true);
  assert.equal(d.jobs.size, 0);
});
test('legacy award search preferences never send company capabilities to a source', async (t) => {
  const db = new Store(':memory:');
  const requests = [];
  const d = new Discovery(db, async (source, options) => {
    requests.push({ source, ...options });
    return { topics: [], companies: [] };
  });
  t.after(() => {
    d.close();
    db.close();
  });
  db.update(profile);
  db.sql('INSERT INTO preference VALUES (?, ?)').run(
    'settings',
    JSON.stringify({ sources: ['sbir'], model: 'test-model', automatic: true, awardSearch: true }),
  );
  assert.deepEqual(db.settings, { sources: ['sbir'], model: 'test-model', automatic: true });
  await d.launch('sbir');
  await d.launch('sbir', 'navigation');
  assert.deepEqual(requests, [
    { source: 'sbir', query: '', apiKey: '', awardQuery: '' },
    { source: 'sbir', query: 'navigation', apiKey: '', awardQuery: '' },
  ]);
  db.configure({ ...db.settings, awardSearch: true });
  assert.equal('awardSearch' in db.settings, false);
  assert.equal('awardSearch' in JSON.parse(db.sql('SELECT value FROM preference').get().value), false);
});
test('SAM requires a key after restarting, even when a check is recent or automatic checks are off', async (t) => {
  const db = new Store(':memory:');
  const time = Date.now();
  let calls = 0;
  const create = () =>
    new Discovery(
      db,
      async (source, options) => {
        calls++;
        assert.equal(source, 'sam');
        assert.equal(options.apiKey, 'example-test-secret');
        return { topics: [lead], companies: [] };
      },
      { now: () => time },
    );
  let d = create();
  t.after(() => {
    d.close();
    db.close();
  });
  db.update(profile);
  db.configure({ sources: ['sam'], automatic: false });
  const health = () => d.progress().health.find((r) => r.source === 'sam');
  assert.equal(health().status, 'key');
  assert.equal(d.progress().samConnected, false);
  await d.launch('sam');
  assert.equal(calls, 0);
  await d.launch('sam', '', 'example-test-secret');
  assert.equal(calls, 1);
  assert.equal(d.progress().samConnected, true);
  assert.equal(health().status, 'ok');
  assert.equal(health().topics, 1);
  assert.doesNotMatch(JSON.stringify(d.progress()), /example-test-secret/);
  assert.doesNotMatch(
    db.sql('SELECT body FROM source_health WHERE source=?').get('sam').body,
    /example-test-secret/,
  );
  d.close();
  d = create();
  assert.equal(d.progress().samConnected, false);
  assert.equal(health().status, 'key');
  assert.equal(health().topics, 1);
  assert.equal(db.view().topics.length, 1);
  d.refresh();
  assert.equal(calls, 1);
  await d.launch('sam', '', 'example-test-secret');
  assert.equal(calls, 2);
  assert.equal(health().status, 'ok');
});
test('failed and partial retrievals preserve known details, while empty success is explicitly reported', async (t) => {
  const db = new Store(':memory:');
  db.update(profile);
  db.configure({ sources: ['grants'] });
  const batches = [
    { topics: [lead], warnings: [] },
    { topics: [], warnings: ['Grants.gov sync failed. Try again later.'] },
    {
      topics: [{ ...lead, summary: '' }],
      warnings: ['Some Grants.gov summaries were unavailable. Check the official notices.'],
    },
    { topics: [], warnings: ['Partial Grants.gov search. Up to 100 posted records per query.'] },
    { topics: [], warnings: [] },
  ];
  const d = new Discovery(db, async () => batches.shift());
  t.after(() => {
    d.close();
    db.close();
  });
  const health = () => d.progress().health.find((r) => r.source === 'grants');
  await d.launch('grants');
  const first = db.view().topics[0];
  assert.equal(health().status, 'ok');
  assert.equal(health().added, 1);
  await d.launch('grants');
  assert.equal(health().status, 'error');
  assert.equal(health().topics, 1);
  assert.equal(health().added, 0);
  assert.equal(db.view().topics[0].assessmentKey.revision, first.assessmentKey.revision);
  await d.launch('grants');
  assert.equal(health().status, 'partial');
  assert.match(health().notices.join(' '), /Earlier versions/);
  assert.equal(db.view().topics[0].summary, lead.summary);
  assert.equal(db.view().topics[0].assessmentKey.revision, first.assessmentKey.revision);
  await d.launch('grants', 'no matching partial search');
  assert.equal(health().status, 'partial');
  assert.equal(health().topics, 0);
  await d.launch('grants', 'no matching results');
  assert.equal(health().status, 'ok');
  assert.equal(health().topics, 0);
  assert.match(health().notices.join(' '), /No records returned/);
  assert.equal(db.view().topics.length, 1);
});
test('a SAM response echoing its key cannot reach the persisted data or health response', async (t) => {
  const db = new Store(':memory:');
  db.update(profile);
  db.configure({ sources: ['sam'] });
  const d = new Discovery(db, async () => ({
    topics: [{ ...lead, summary: 'unexpected-secret in source response' }],
    warnings: ['unexpected-secret'],
  }));
  t.after(() => {
    d.close();
    db.close();
  });
  await d.launch('sam', '', 'unexpected-secret');
  assert.equal(d.progress().health.find((r) => r.source === 'sam').status, 'error');
  assert.doesNotMatch(JSON.stringify(d.progress()), /unexpected-secret/);
  assert.equal(db.view().topics.length, 0);
  assert.doesNotMatch(
    db.sql('SELECT body FROM source_health WHERE source=?').get('sam').body,
    /unexpected-secret/,
  );
});
test('a disabled source disappears from refreshing state and its pending batch is ignored', async (t) => {
  const db = new Store(':memory:');
  db.update(profile);
  db.configure({ sources: ['sbir'] });
  let resolve;
  const pending = new Promise((finish) => {
    resolve = finish;
  });
  const d = new Discovery(db, async () => pending);
  t.after(() => {
    d.close();
    db.close();
  });
  const running = d.launch('sbir');
  assert.equal(d.progress().refreshing, true);
  db.configure({ sources: [] });
  assert.equal(d.progress().refreshing, false);
  resolve({ topics: [lead], companies: [] });
  await running;
  db.configure({ sources: ['sbir'] });
  assert.equal(db.view().topics.length, 0);
  assert.equal(d.progress().health.find((r) => r.source === 'sbir').status, 'idle');
});
test('a clarification is scoped to a question, requirement and profile', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  db.update(profile);
  const add = (row) => db.ingest(records({ topics: [row] }, 'sbir'), 'sbir');
  add(lead);
  const current = () => db.view().topics[0];
  const input = {
    id: current().id,
    revision: current().assessmentKey.revision,
    question: current().qualification.question,
    answer: 'yes',
  };
  db.answer(input);
  assert.equal(current().qualification.status, 'review');
  db.answer({ ...input, answer: null });
  assert.equal(current().qualification.status, 'clarify');
  db.answer(input);
  db.update({ ...profile, max: 8 });
  assert.equal(current().answer, null);
  add({ ...lead, title: 'Amended telemetry processing' });
  assert.throws(() => db.answer(input));
});
test('unrelated grants and missing details do not solicit a decision', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  db.update(profile);
  const unrelated = { ...lead, title: 'Arts education', summary: 'Student arts scholarships.' };
  db.ingest(records({ topics: [unrelated, { ...lead, id: 'two', deadline: '' }] }, 'grants'), 'grants');
  assert.deepEqual(
    db.view().topics.map((t) => t.qualification.status),
    ['incomplete', 'lower'],
  );
});
test('lookup reads official award pages only and cites the business contact', async () => {
  const url = 'https://www.sbir.gov/awards/123';
  const seen = [];
  const result = await discoverContact(
    {
      source: 'sbir',
      awards: [
        { url: 'https://example.org/awards/123', year: 2026 },
        { url, year: 2025 },
      ],
    },
    async (address) => {
      seen.push(address);
      return new Response(
        '<h3>Business Contact</h3>Name: Test Person<br><a href="mailto:test@example.org">Email</a>',
      );
    },
  );
  assert.deepEqual(seen, [url]);
  assert.equal(result.email, 'test@example.org');
  assert.equal(result.evidence, url);
});
test('partial listings with a changed deadline or revision supersede stale decisions', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  db.update(profile);
  const ingest = (row) =>
    db.ingest(records({ topics: [row] }, 'grants'), 'grants', { preserveIncomplete: true });
  const current = () => db.view().topics[0];
  ingest({ ...lead, revision: 'one' });
  const original = current();
  db.decide({ id: original.id, decision: 'passed', revision: original.assessmentKey.revision });
  assert.equal(ingest({ ...lead, summary: '', revision: '' }).retained, 1);
  assert.equal(current().decision, 'passed');
  assert.equal(ingest({ ...lead, summary: '', revision: 'two' }).changed, 1);
  assert.equal(current().qualification.status, 'incomplete');
  assert.equal(current().decision, null);
  assert.notEqual(original.assessmentKey.revision, current().assessmentKey.revision);
  ingest({ ...lead, revision: 'three' });
  assert.equal(ingest({ ...lead, summary: '', revision: 'three', deadline: '2020-02-01' }).changed, 1);
  assert.equal(current().qualification.status, 'expired');
  assert.equal(current().deadline, '2020-02-01');
  assert.throws(
    () => db.decide({ id: original.id, decision: 'saved', revision: original.assessmentKey.revision }),
    /Source changed/,
  );
  assert.equal(db.sql('SELECT COUNT(*) AS total FROM revision').get().total, 4);
});
test('new submission dates and an agency link enrich the existing listing without erasing the decision', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  db.update(profile);
  const ingest = (t) => db.ingest(records({ topics: [t] }, 'sbir'), 'sbir');
  ingest(lead);
  const initial = db.view().topics[0];
  db.decide({ id: initial.id, decision: 'saved' });
  const solicitation = {
    number: 'EX-100',
    code: 'T3',
    url: 'https://example.gov/notice',
    dates: ['2098-01-01', '2099-02-01'],
  };
  const result = ingest({ ...lead, solicitation });
  const topic = db.view().topics[0];
  assert.deepEqual(topic.solicitation, solicitation);
  assert.equal(topic.assessmentKey.revision, initial.assessmentKey.revision);
  assert.equal(topic.decision, 'saved');
  assert.equal(result.changed, 0);
  ingest({ ...lead, solicitation: { ...solicitation, url: 'https://agency.gov.example.test/wrong' } });
  assert.notEqual(db.view().topics[0].solicitation.url, 'https://agency.gov.example.test/wrong');
});

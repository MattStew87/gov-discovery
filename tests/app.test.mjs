import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../store.mjs';
import { companyProfile, records } from '../records.mjs';
import { extract } from '../pdf.mjs';
import { statement, topic } from './fixture.mjs';
import { sync } from '../sources.mjs';
import { application } from '../server.mjs';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const profile = { name: 'Example Systems LLC', core: 2, max: 10, capabilities: ['Data engineering'] };

test('reviewable PDF fields, staffing bounds and untrusted evidence links', async () => {
  const parsed = await extract(statement());
  assert.equal(parsed.name, profile.name);
  assert.ok(parsed.capabilities.includes('Data engineering'));
  for (const [core, max] of [
    [1, 2],
    [3, 2],
    [2, 51],
  ])
    assert.throws(() => companyProfile({ ...profile, core, max }));
  assert.throws(() => records({ topics: [{ ...topic, url: 'javascript:1' }] }, 'import'));
  assert.throws(() => records({ topics: [{ ...topic, deadline: '2026-02-30' }] }, 'import'));
});

test('reimport is idempotent, analyses are versioned and new evidence reopens decisions', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  db.update(companyProfile(profile));
  const ingest = (row) => db.ingest(records({ topics: [row] }, 'sbir'), 'sbir');
  ingest(topic);
  const [first] = db.view().topics;
  db.decide({ id: first.id, decision: 'saved' });
  db.assess(first.assessmentKey, { summary: 'Example' });
  ingest(topic);
  assert.equal(db.view().topics[0].decision, 'saved');
  assert.equal(db.view().topics[0].analysis.summary, 'Example');
  db.update(companyProfile({ ...profile, max: 8 }));
  assert.equal(db.view().topics[0].analysis, undefined);
  assert.throws(() => db.assess(first.assessmentKey, {}));
  ingest({ ...topic, summary: 'At least 9 people are required for data engineering.' });
  assert.equal(db.view().topics[0].decision, null);
  assert.equal(db.view().topics[0].qualification.status, 'blocked');
  assert.equal(db.sql('SELECT count(*) n FROM revision').get().n, 2);
  db.configure({ sources: [] });
  assert.equal(db.view().topics.length, 0);
});

test('follow SBIR pagination without trusting foreign navigation targets', async () => {
  const result = await sync('sbir', {
    fetch: async (input) => {
      const u = new URL(input);
      if (u.hostname !== 'www.sbir.gov' || u.pathname.includes('awards'))
        return new Response('', { status: 503 });
      if (u.pathname === '/topics')
        return new Response(
          u.searchParams.has('page')
            ? '<a href="/topics/2">Second</a>'
            : '<a href="/topics/1">First</a><a href="https://example.org/?page=1">Next</a>',
        );
      return new Response('<h3>Funding Agency</h3>Example<h2>Description</h2>Data pipelines.');
    },
  });
  assert.deepEqual(
    result.topics.map((t) => t.title),
    ['First', 'Second'],
  );
});

test('local API rejects foreign origins, starts empty and keeps credentials out of the response', async (t) => {
  mkdirSync('.work', { recursive: true });
  const directory = mkdtempSync(resolve('.work/test-'));
  const server = application({
    directory,
    ai: { status: {}, close() {} },
    fetchSource: async () => ({ topics: [topic], companies: [], warnings: [] }),
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const root = 'http://127.0.0.1:' + server.address().port + '/api/';
  const post = (path, body = {}) =>
    fetch(root + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Local': '1' },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  assert.equal((await fetch(root + 'state', { headers: { Origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(root + 'demo', { method: 'POST' })).status, 404);
  assert.equal((await (await fetch(root + 'state')).json()).profile, null);
  assert.equal(
    (
      await fetch(root + 'demo', {
        method: 'POST',
        headers: { 'X-Local': '1', 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).status,
    400,
  );
  assert.match((await post('install-codex', { confirm: true })).error, /Confirm local/);
  await post('settings', { sources: ['sam'] });
  await post('profile', profile);
  assert.match((await post('install-codex')).error, /Confirm local/);
  await post('sync', { source: 'sam', apiKey: 'placeholder-for-test' });
  const state = await (await fetch(root + 'state')).json();
  assert.equal(state.topics.length, 1);
  assert.doesNotMatch(JSON.stringify(state), /placeholder-for-test/);
});

test('a draft can be refined with user edits, with explicit opt-in and no database write', async (t) => {
  mkdirSync('.work', { recursive: true });
  const directory = mkdtempSync(resolve('.work/draft-test-'));
  const calls = [];
  const server = application({
    directory,
    ai: {
      status: { available: true, signedIn: true, models: [] },
      close() {},
      async generate(kind, context, model) {
        calls.push({ kind, context, model });
        return { text: 'Private revised message.' };
      },
    },
    fetchSource: async () => ({ topics: [], companies: [], warnings: [] }),
    lookup: async () => ({
      name: 'Example recipient',
      email: 'recipient@example.test',
      evidence: 'https://example.org/award',
    }),
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => {
    if (server.listening) server.close();
  });
  const root = 'http://127.0.0.1:' + server.address().port + '/api/';
  const post = (path, body = {}) =>
    fetch(root + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Local': '1' },
      body: JSON.stringify(body),
    });
  await post('settings', { sources: [], automatic: false });
  await post('profile', profile);
  const imported = await post('import', {
    topics: [topic],
    companies: [
      {
        id: 'peer',
        name: 'Example Peer',
        capabilities: ['Data engineering'],
        url: 'https://example.org/peer',
        awards: [
          {
            id: 'award',
            title: 'Example project',
            agency: 'NASA',
            year: 2026,
            url: 'https://example.org/award',
            capabilities: ['Data engineering'],
          },
        ],
      },
    ],
  });
  assert.equal(imported.status, 200);
  const { companies, topics } = await imported.json();
  const companyId = companies[0].id;
  const topicId = topics[0].id;
  assert.equal((await post('contact', { companyId })).status, 200);
  const options = { companyId, topicId };
  const initial = await post('draft', options);
  assert.equal(initial.status, 200);
  assert.match((await initial.json()).text, /Example project/);
  assert.equal(calls.length, 0);
  const draft = 'Private original message.';
  const instruction = 'Make it more concise.';
  for (const invalid of [
    { draft, instruction },
    { ai: true, draft },
    { ai: true, draft: '', instruction },
    { ai: true, draft: 'd'.repeat(5001), instruction },
    { ai: true, draft, instruction: 'i'.repeat(501) },
  ])
    assert.equal((await post('draft', { ...options, ...invalid })).status, 400);
  assert.equal(calls.length, 0);
  const result = await post('draft', { ...options, ai: true, draft, instruction });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { text: 'Private revised message.' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'draft');
  assert.deepEqual(calls[0].context.revision, { draft, instruction });
  assert.equal(calls[0].context.company.awards[0].title, 'Example project');
  assert.doesNotMatch(JSON.stringify(calls[0].context), /recipient@example.test/);
  await new Promise((done) => server.close(done));
  assert.doesNotMatch(
    readFileSync(resolve(directory, 'discovery.sqlite')).toString(),
    /Private (original|revised) message/,
  );
});
test('a Save or Pass refreshes the decision without recalculating other qualifications', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  db.update(companyProfile(profile));
  db.ingest(
    records({ topics: [topic, { ...topic, id: 'other', title: 'Other telemetry processing' }] }, 'sbir'),
    'sbir',
  );
  const before = db.view();
  const first = before.topics[0];
  for (const decision of ['saved', 'passed', null]) {
    db.decide({ id: first.id, revision: first.assessmentKey.revision, decision });
    const view = db.view();
    assert.equal(view.topics[0].decision, decision);
    assert.equal(view.topics[1].qualification, before.topics[1].qualification);
    assert.equal(before.topics[0].decision, null);
  }
  db.decide({ id: first.id, revision: first.assessmentKey.revision, decision: 'saved' });
  db.configure({ sources: ['sbir'] });
  assert.equal(db.view().topics[0].decision, 'saved');
});

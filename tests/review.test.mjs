import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { review } from '../_tools/review.mjs';
import { Store } from '../store.mjs';

const profile = { name: 'Test Co', core: 3, max: 6, capabilities: ['Flight software'] };
const topic = {
  id: 'a',
  title: 'Flight software',
  summary: 'Spacecraft software.',
  agency: 'Example',
  url: 'https://example.org/a',
  deadline: '2099-03-15',
};
const company = (id) => ({
  id: 'co',
  name: 'Example',
  url: topic.url,
  awards: [{ ...topic, year: 2020, id }],
});
function fixture(topics) {
  mkdirSync('.work', { recursive: true });
  const folder = mkdtempSync('.work/fixture-');
  mkdirSync(join(folder, '01_collect'));
  writeFileSync(
    join(folder, '01_collect/source.json'),
    JSON.stringify({
      topics,
      companies: [company('a')],
      warnings: ['Partial source'],
      retrieved: '2026-12-22T01:00:00Z',
    }),
  );
  return folder;
}

test('SBIR snapshot qualifies every row, preserves choices and enriches award history', async () => {
  const folder = fixture([topic, { ...topic, id: 'b', summary: '', url: 'https://example.org/b' }]);
  await review(folder, profile);
  const db = new Store(join(folder, '02_qualify/discovery.sqlite'));
  try {
    db.decide({ id: 'sbir:a', decision: 'saved' });
  } finally {
    db.close();
  }
  writeFileSync(
    join(folder, '01_collect/awards.json'),
    JSON.stringify({ companies: [company('b')], topics: [topic] }),
  );
  const { counts, companies } = await review(folder, profile);
  assert.equal(companies, 1);
  assert.equal(counts.review, 1);
  assert.equal(counts.incomplete, 1);
  for (const stage of ['01_collect', '02_qualify', '03_review']) {
    assert.match(readFileSync(join(folder, stage, 'check.md'), 'utf8'), /^pass\n/);
  }
  const report = JSON.parse(readFileSync(join(folder, '03_review/results.json'), 'utf8'));
  assert.equal(report.descriptionCount, 1);
  assert.equal(report.companies[0].awards.length, 2);
  assert.equal(report.warnings.length, 2);
  assert.equal(report.topics.find((r) => r.id === 'sbir:a').decision, 'saved');
  assert.match(readFileSync(join(folder, '03_review/summary.md'), 'utf8'), /https:\/\/example.org\/a/);
});

test('empty or duplicate input halts before qualification', async () => {
  for (const topics of [[], [topic, topic], [topic, { ...topic, id: 'b' }]]) {
    const folder = fixture(topics);
    await assert.rejects(review(folder, profile));
    assert.match(readFileSync(join(folder, '01_collect/check.md'), 'utf8'), /^fail:/);
    assert.equal(existsSync(join(folder, '02_qualify')), false);
  }
});

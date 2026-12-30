import assert from 'node:assert/strict';
import test from 'node:test';
import { collections, rating, matches, fitFilters, topicDetail } from '../public/review.js';

const record = (status, decision = null) => ({ decision, qualification: { status, approaches: [] } });
test('review groups preserve saved decisions without treating old listings or plans as current', () => {
  const current = record('review', 'saved');
  const possible = record('teaming');
  const incomplete = record('incomplete');
  const expired = record('expired', 'saved');
  const passed = record('review', 'passed');
  const plan = record('watch', 'saved');
  const groups = collections({
    topics: [current, possible, incomplete, expired, passed, plan],
    companies: [],
  });
  assert.deepEqual(groups.discover, [current, possible, incomplete]);
  assert.deepEqual(groups.saved, [current, expired, plan]);
  assert.deepEqual(groups.passed, [passed]);
  assert.deepEqual(groups.closed, [expired]);
  assert.deepEqual(groups.forecasts, [plan]);
  assert.equal(rating(possible).group, 'clarify');
  assert.equal(rating(record('blocked')).group, 'lower');
  assert.equal(rating(incomplete).group, 'incomplete');
  assert.match(fitFilters(groups.discover, 'all'), /Unrated/);
});
test('search includes issuer identifiers and awards without using the company profile', () => {
  assert.ok(matches({ id: 'sbir:987', revision: 'NAV-412' }, 'nav-412'));
  assert.ok(matches({ capabilities: [], awards: [{ title: 'Spacecraft navigation' }] }, 'navigation'));
});
test('untrusted listing details render as text and an incomplete item cannot invite a fit answer', () => {
  const topic = {
    ...record('incomplete'),
    title: '<img onerror="example()">',
    summary: '<script>example()</script>',
    url: 'javascript:example()',
    awardLinks: [],
  };
  const output = topicDetail(topic, { companies: [], profile: { max: 10 }, codex: { signedIn: true } });
  assert.doesNotMatch(output, /<img|<script|javascript:|data-answer=|data-action="analyze"/);
  assert.match(output, /&lt;img/);
});
test('unrated topic titles explain the common solicitation and show future dates separately from closing', () => {
  const solicitation = {
    number: 'EX-50',
    code: 'T3',
    url: 'https://agency.gov/notice',
    dates: ['2027-01-01', '2027-02-01', '2027-06-01'],
  };
  const topic = {
    ...record('incomplete'),
    id: 'one',
    title: 'Test scope',
    agency: 'NSF',
    source: 'sbir',
    url: 'https://www.sbir.gov/topics/100',
    summary: '',
    deadline: '2027-06-01',
    awardLinks: [],
    solicitation,
  };
  const output = topicDetail(topic, {
    topics: [topic, { ...topic, id: 'two' }],
    today: '2027-01-22',
    companies: [],
    profile: { max: 6 },
    codex: {},
  });
  assert.match(output, /Next due Feb 1, 2027/);
  assert.match(output, /Closes Jun 1, 2027/);
  assert.match(output, /2 topic titles/);
  assert.match(output, /https:\/\/agency.gov\/notice/);
  assert.doesNotMatch(output, /data-answer=|data-action="analyze"/);
});

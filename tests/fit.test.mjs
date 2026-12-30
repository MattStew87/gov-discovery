import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveQualification } from '../domain.mjs';

const profile = { core: 2, max: 6, capabilities: ['Firmware'] };
const route = { name: 'Integration', needs: ['Firmware', 'Data analysis'] };
const topic = {
  title: 'Firmware',
  summary: 'Firmware and data analysis are required.',
  deadline: '2028-02-01',
  approaches: [route],
};
const screen = (answer, changes = {}, analysis = null, company = profile) =>
  resolveQualification(company, { ...topic, ...changes }, '2027-01-01', answer, analysis);

test('topic answers change the verdict without inventing skills', () => {
  for (const [answer, status] of [
    [null, 'clarify'],
    ['yes', 'review'],
    ['no', 'lower'],
    ['partner', 'teaming'],
  ]) {
    const result = screen(answer);
    assert.equal(result.canAnswer, true);
    assert.equal(result.answer, answer);
    assert.equal(result.status, status);
    assert.equal(result.approaches[0].status, status);
    assert.deepEqual(result.approaches[0].unknown, ['Data analysis']);
  }
  assert.deepEqual(profile.capabilities, ['Firmware']);
  assert.equal(screen(null).status, 'clarify');
});
test('answers cannot bypass unavailable evidence or an explicit restriction', () => {
  for (const [changes, status] of [
    [{ summary: '' }, 'incomplete'],
    [{ deadline: '' }, 'incomplete'],
    [{ deadline: '2020-01-01' }, 'expired'],
    [{ heading: true }, 'heading'],
    [{ program: 'Forecast' }, 'watch'],
    [{ approaches: [{ ...route, excluded: 'Not responsive' }] }, 'blocked'],
    [{ approaches: [{ ...route, minStaff: 10 }] }, 'blocked'],
  ]) {
    const result = screen('yes', changes);
    assert.equal(result.canAnswer, false);
    assert.equal(result.status, status);
    assert.equal(result.answer, null);
  }
  assert.equal(
    screen('yes', { partnerRequired: true }, null, { ...profile, partner: false }).status,
    'blocked',
  );
  assert.match(
    screen(null, { partnerRequired: true, phase: 'Phase II' }).question,
    /institution.*phase eligibility.*Data analysis/,
  );
});
test('advice depends on literal source evidence and cannot auto-qualify or reverse an exclusion', () => {
  const base = { approaches: [{ ...route, needs: ['Firmware'] }] };
  const advice = {
    evidence: 'Firmware and data analysis',
    needs: ['Firmware', 'data analysis', 'Wind turbines'],
  };
  assert.equal(screen(null, base).status, 'review');
  const result = screen(null, base, advice);
  assert.equal(result.status, 'clarify');
  assert.deepEqual(result.advice.unknown, ['data analysis']);
  assert.match(result.reason, /advisory/);
  assert.equal(screen(null, base, { ...advice, evidence: 'Wind turbines' }).status, 'review');
  assert.equal(
    screen(null, { approaches: [{ ...route, excluded: 'Ineligible' }] }, advice).status,
    'blocked',
  );
  const rescued = screen(null, { approaches: [{ ...route, needs: ['Data analysis'] }] }, advice);
  assert.equal(rescued.status, 'clarify');
});

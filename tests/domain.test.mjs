import test from 'node:test';
import assert from 'node:assert/strict';
import {extractProfile, inferApproaches, peers, qualify, related} from '../domain.mjs';

const today = '2026-12-21';
const applicant = {name: 'Example Engineering', core: 2, max: 10, capabilities: ['Firmware', 'Test automation'], ideas: '', partner: null};
const software = {name: 'Software path', needs: ['Embedded systems', 'Software verification'], question: '', evidence: 'Software is allowed.'};
const hardware = {name: 'Hardware path', needs: ['PCB design'], question: '', minStaff: 11, evidence: 'Hardware minimum is eleven people.'};
const topic = {deadline: '2027-01-06', approaches: [software, hardware]};

test('qualifies each approach independently and uses total maximum staffing', () => {
  const result = qualify(applicant, topic, today);
  assert.equal(result.status, 'review');
  assert.deepEqual(result.approaches.map(({status}) => status), ['review', 'blocked']);
  assert.deepEqual(result.approaches[0].matched, software.needs);
  assert.match(result.approaches[1].reason, /11 people.*10 total/);
  assert.match(result.approaches[1].reason, /Hardware minimum is eleven people/);
  const expanded = qualify({...applicant, max: 11}, topic, today);
  assert.equal(expanded.approaches[1].status, 'lower');
  assert.deepEqual(expanded.approaches[1].unknown, ['PCB design']);
});

test('keeps missing skills unknown and excludes only the explicit path', () => {
  const limited = {
    ...topic,
    approaches: [
      {...software, excluded: 'Software by itself is ineligible.'},
      {...hardware, minStaff: undefined, needs: ['Embedded systems', 'Circuit board design']},
    ],
  };
  const result = qualify(applicant, limited, today);
  assert.equal(result.status, 'clarify');
  assert.equal(result.approaches[0].status, 'blocked');
  assert.deepEqual(result.approaches[1].unknown, ['Circuit board design']);
  assert.deepEqual(result.approaches[1].matched, ['Embedded systems']);
});

test('treats partner status as a distinct eligibility constraint', () => {
  const collaboration = {...topic, partnerRequired: true};
  assert.equal(qualify(applicant, collaboration, today).status, 'clarify');
  assert.equal(qualify({...applicant, partner: false}, collaboration, today).status, 'blocked');
  assert.equal(qualify({...applicant, partner: true}, collaboration, today).status, 'review');
});

test('keeps the deadline day actionable and distinguishes headings', () => {
  assert.equal(qualify(applicant, topic, topic.deadline).status, 'review');
  assert.equal(qualify(applicant, topic, '2027-01-07').status, 'expired');
  assert.equal(qualify(applicant, {...topic, heading: true}, '2027-01-07').status, 'heading');
  assert.equal(qualify(applicant, {...topic, deadline: ''}, today).status, 'review');
});

test('extracts declared skills and avoids negative experience claims', () => {
  const result = extractProfile([
    'Company: Example Engineering',
    'Core competencies:',
    '- Firmware',
    '- Precision glass polishing',
    '- C++',
    'No experience with computer vision.',
    'Past projects use automated testing and digital twins.',
  ].join('\n'));
  assert.equal(result.name, applicant.name);
  assert.deepEqual(result.capabilities, ['Embedded systems', 'Precision glass polishing', 'C++', 'Software verification', 'Simulation']);
  assert.deepEqual(extractProfile('The header is generic.'), {name: '', capabilities: []});
});

test('infers separate advertised paths and distinguishes estimates from hard minimums', () => {
  const approaches = inferApproaches([
    'Proposals may use software or hardware.',
    'Software approach: Firmware and test automation.',
    'Hardware approach: PCB design. Hardware requires at least 4 people.',
    'The software staffing estimate recommends a minimum of 7 people.',
  ].join('\n'));
  assert.deepEqual(approaches.map(({needs}) => needs), [
    ['Software verification', 'Embedded systems'], ['Printed circuit board design'],
  ]);
  assert.equal(approaches[0].minStaff, undefined);
  assert.equal(approaches[1].minStaff, 4);
  assert.match(approaches[1].evidence, /at least 4 people/);
  const excluded = inferApproaches('A physical sensor is required. Software-only proposals are not responsive.');
  assert.match(excluded[0].evidence, /not responsive/);
  assert.ok(excluded[0].excluded);
  assert.equal(excluded[1].excluded, undefined);
  assert.equal(inferApproaches('Software-only proposals are not excluded.')[0].excluded, undefined);
});

test('ranks comparable companies with relevant awards and preserves the company identity', () => {
  const award = {id: 'example', title: 'Embedded prototype', year: 2024, summary: '', capabilities: ['Firmware']};
  const small = {id: 'small', name: 'In-range firm', employees: 3, capabilities: [], awards: [award]};
  const large = {...small, id: 'large', name: 'Larger firm', employees: 15};
  const unrelated = {...small, id: 'other', name: 'Unrelated firm', employees: 2, awards: []};
  const ranked = peers(applicant, [unrelated, large, small]);
  assert.deepEqual(ranked.map(({id}) => id), ['small', 'large', 'other']);
  assert.deepEqual(ranked[0].awards, [award]);
  assert.match(ranked[0].reason, /Award staffing is unknown/);
  assert.deepEqual(related(topic, [small, unrelated]), ['small']);
  assert.deepEqual(related({...topic, heading: true}, [small]), []);
});

test('distinguishes computing and instrument approaches with separate award evidence', () => {
  const profile = { ...applicant, capabilities:['Flight software'] };
  const computing = { ...topic, approaches:inferApproaches(
    'Spacecraft avionics. Technologies of interest include cards and software libraries that improve performance.')};
  const sensors = { ...topic, approaches:inferApproaches(
    'A spaceflight sensor is needed. Software-only proposals are excluded.') };
  assert.equal(qualify(profile, computing, today).approaches[0].status, 'clarify');
  const assessment = qualify(profile, sensors, today);
  assert.equal(assessment.approaches[0].status, 'blocked');
  assert.equal(assessment.approaches[1].status, 'lower');
  const companies = [{id:'one', awards:[{title:'Flight software'}]}, {id:'two', awards:[{title:'Flight computer hardware'}]}];
  assert.deepEqual(related(computing, companies),['one','two']);
});

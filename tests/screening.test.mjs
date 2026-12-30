import { test } from 'node:test';
import assert from 'node:assert/strict';
import { records } from '../records.mjs';
import { qualify, reviewPriority } from '../domain.mjs';

const applicant = {
  core: 2,
  max: 10,
  capabilities: ['Flight software', 'Software verification', 'Simulation'],
};
function screen(title, summary) {
  const [topic] = records(
    {
      topics: [
        {
          title,
          summary,
          id: 'one',
          agency: 'Example',
          source: 'sbir',
          deadline: '2028-06-30',
          url: 'https://example.org/topic',
          approaches: [{ name: 'Old inference', needs: ['Simulation'] }],
        },
      ],
    },
    'sbir',
  ).topics;
  return { ...topic, qualification: qualify(applicant, topic, '2027-01-01') };
}
test('source replay separates candidate software from hardware and optional examples', () => {
  const item = screen(
    'Onboard computing',
    'New spacecraft avionics. Technologies of interest include plug-in cards and software tools that improve processor performance. Example uses include machine learning.',
  );
  assert.equal(item.qualification.status, 'clarify');
  assert.deepEqual(item.qualification.approaches[0].matched, ['Flight software']);
  assert.deepEqual(item.qualification.approaches[0].unknown, ['Processor optimization']);
  assert.ok(item.approaches[0].evidence.includes('software tools'));
  const other = screen('Alternate approach', 'A simulation is included.');
  assert.ok(reviewPriority(item) > reviewPriority(other));
});
test('screening rejects incidental word overlap as a strong fit', () => {
  assert.equal(
    screen('Water quality sensors', 'Automated testing of water quality.').qualification.status,
    'lower',
  );
  assert.equal(
    screen('Flight software', 'D2P2 flight software for spacecraft.').qualification.status,
    'clarify',
  );
  assert.equal(screen('Flight software', 'Flight software for spacecraft.').qualification.status, 'review');
  assert.equal(screen('Flight software', '').qualification.status, 'clarify');
});

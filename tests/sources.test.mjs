import assert from 'node:assert/strict';
import test from 'node:test';
import { sync } from '../sources.mjs';

const now = new Date('2026-12-21T12:00:00Z');
const json = (value) => Response.json(value);
const html = (value) => new Response(value, { headers: { 'Content-Type': 'text/html' } });
const failure = () => new Response('', { status: 503 });

test('SBIR normalizes nested solicitation topics and groups historical awards', async () => {
  const award = {
    firm: 'Example Systems',
    award_title: 'Software for Data Pipelines',
    agency: 'NSF',
    award_year: '2021',
    award_amount: '$123,456',
    number_employees: '9',
    company_url: 'www.example.test/work',
    abstract: '<p>Design data pipelines and APIs.</p>',
    award_link: '/awards/99',
    poc_email: 'redacted@example.test',
  };
  const result = await sync('sbir', {
    now,
    async fetch(input) {
      const url = new URL(input);
      assert.equal(url.host, 'api.www.sbir.gov');
      if (url.pathname.endsWith('/awards'))
        return json([award, { ...award, award_year: '2019', award_link: '/awards/98' }, award]);
      assert.equal(url.searchParams.get('open'), '1');
      return json([
        {
          solicitation_title: 'Example R&D',
          solicitation_number: 'EX-1',
          program: 'STTR',
          agency: 'NSF',
          phase: 'Phase I',
          application_due_date: ['September 25, 2026', 'January 6, 2027'],
          solicitation_topics: [
            {
              topic_title: 'Software categories',
              topic_number: 'T1',
              sbir_topic_link: '/topics/123',
              subtopics: [
                {
                  subtopic_title: 'Data Systems',
                  subtopic_number: 'T1-A',
                  sbir_subtopic_link: '/topics/124',
                  subtopic_description: '<p>Software &amp; databases for data pipelines.</p>',
                },
              ],
            },
          ],
        },
      ]);
    },
  });
  assert.equal(result.topics.length, 2);
  assert.equal(result.topics[0].heading, true);
  assert.equal(result.topics[1].id, 'sbir-topics-124');
  assert.equal(result.topics[1].deadline, '2027-01-06');
  assert.equal(result.topics[1].partnerRequired, true);
  assert.equal(result.topics[1].summary, 'Software & databases for data pipelines.');
  assert.equal(result.companies.length, 1);
  assert.equal(result.companies[0].url, 'https://www.example.test/work');
  assert.equal(result.companies[0].employees, 9);
  assert.deepEqual(
    result.companies[0].awards.map((row) => [row.year, row.amount]),
    [
      [2021, 123456],
      [2019, 123456],
    ],
  );
  assert.doesNotMatch(JSON.stringify(result), /redacted@example\.test/);
});

test('SBIR uses public keyword results and official detail pages when APIs are unavailable', async () => {
  const result = await sync('sbir', {
    now,
    query: 'data pipelines',
    async fetch(input) {
      const url = new URL(input);
      if (url.host === 'api.www.sbir.gov') return failure();
      assert.equal(url.host, 'www.sbir.gov');
      switch (url.pathname) {
        case '/topics':
          assert.equal(url.searchParams.get('keywords'), 'data pipelines');
          assert.equal(url.searchParams.get('status'), 'Open');
          return html(
            '<h3><a href="/topics/7">Data Pipelines</a></h3><a href="/topics/8">Unavailable topic</a>',
          );
        case '/topics/7':
          return html(
            '<main><h3>Funding Agency</h3><p>NSF</p><p>Year: 2027</p><p>Tagged as: <span>SBIR</span> <span>Phase I</span></p><h2>Release Schedule</h2><p>Close Date</p><p>January 20, 2027</p><h2><span>Description</span></h2><p>Build data pipelines.</p></main>',
          );
        case '/topics/8':
          return failure();
        case '/awards':
          assert.equal(url.searchParams.get('keywords'), 'data pipelines');
          return html('<h4><a href="/awards/9">Historical Data Pipeline</a></h4>');
        case '/awards/9':
          return html(
            '<main><h3>Awardee</h3><a href="/portfolio/10"><h4>Example Labs</h4></a><p>Award Year: 2018</p><h3>Awarding Agency</h3><p>DOE</p><p>Branch: Program Office</p><p>Total Award Amount: $90,000</p><h2><span>Abstract</span></h2><p>Build data pipelines for public surveys.</p><h2>Award Schedule</h2></main>',
          );
        default:
          throw Error('Unrecognized fixture URL');
      }
    },
  });
  assert.deepEqual(
    result.topics.map((row) => [row.deadline, row.program, row.phase, row.summary]),
    [['2027-01-20', 'SBIR', 'Phase I', 'Build data pipelines.']],
  );
  assert.equal(result.companies[0].employees, null);
  assert.equal(result.companies[0].url, 'https://www.sbir.gov/portfolio/10');
  assert.equal(result.companies[0].awards[0].year, 2018);
  assert.equal(result.companies[0].awards[0].amount, 90000);
  assert.match(result.warnings[0], /Some SBIR\.gov topic details/);
});

test('SBIR preserves awards if public topic retrieval fails', async () => {
  const result = await sync('sbir', {
    now,
    fetch: async (input) =>
      String(input).endsWith('/awards?rows=100')
        ? json([
            {
              firm: 'Test Company',
              award_title: 'Data Processing',
              award_year: 2017,
              award_link: '/awards/9',
            },
          ])
        : failure(),
  });
  assert.equal(result.topics.length, 0);
  assert.equal(result.companies.length, 1);
  assert.match(result.warnings[0], /topics could not be retrieved/);
});

test('Grants.gov requests posted opportunities and keeps hits if one synopsis fails', async () => {
  const result = await sync('grants', {
    query: 'data',
    async fetch(input, options) {
      const url = new URL(input);
      assert.equal(url.host, 'api.grants.gov');
      assert.equal(options.method, 'POST');
      const body = JSON.parse(options.body);
      if (url.pathname.endsWith('/search2')) {
        assert.equal(body.keyword, 'data');
        assert.equal(body.oppStatuses, 'posted');
        assert.equal(body.eligibilities, '');
        assert.equal(body.sortBy, 'openDate|desc');
        return json({
          errorcode: 0,
          data: {
            hitCount: 2,
            oppHits: [
              {
                id: '91',
                title: 'Data modernization',
                oppStatus: 'posted',
                agencyName: 'Example Agency',
                closeDate: '01/11/2027',
              },
              {
                id: '92',
                title: 'Open science',
                oppStatus: 'posted',
                agencyCode: 'XYZ',
                closeDate: '02/30/2027',
              },
            ],
          },
        });
      }
      assert.match(url.pathname, /\/fetchOpportunity$/);
      if (body.opportunityId === 92) return failure();
      return json({
        errorcode: 0,
        data: {
          synopsis: {
            synopsisDesc: '<p>Build data pipelines.</p>',
            awardCeiling: '250000',
            agencyContactEmail: 'redacted@example.test',
          },
        },
      });
    },
  });
  const [first, second] = result.topics;
  assert.equal(first.url, 'https://www.grants.gov/search-results-detail/91');
  assert.equal(first.deadline, '2027-01-11');
  assert.equal(first.funding, 'Up to $250,000');
  assert.equal(first.summary, 'Build data pipelines.');
  assert.equal(second.deadline, '');
  assert.equal(second.summary, '');
  assert.match(result.warnings[0], /summaries were unavailable/);
  assert.doesNotMatch(JSON.stringify(result), /redacted@example\.test/);
});

test('SAM.gov uses the key for the request only and excludes non-solicitation notices', async () => {
  const key = 'fixture-only-key';
  const id = 'a'.repeat(32);
  const missing = await sync('sam', { fetch: () => assert.fail('Missing key should skip the request') });
  assert.match(missing.warnings[0], /Enter a SAM.gov API key/);
  const result = await sync('sam', {
    apiKey: key,
    query: 'data',
    now,
    async fetch(input, options) {
      const url = new URL(input);
      assert.equal(url.host, 'api.sam.gov');
      assert.equal(url.searchParams.get('api_key'), key);
      assert.equal(url.searchParams.get('postedFrom'), '09/22/2026');
      assert.equal(url.searchParams.get('postedTo'), '12/21/2026');
      assert.equal(options.redirect, 'error');
      const row = {
        noticeId: id,
        title: 'Data modernization ' + key,
        fullParentPathName: 'Example Agency',
        type: 'Solicitation',
        active: 'Yes',
        responseDeadLine: '2027-01-10T23:59:59-05:00',
        description: 'https://api.sam.gov/example?api_key=' + key,
      };
      return json({ opportunitiesData: [row, { ...row, noticeId: 'b'.repeat(32), type: 'Award Notice' }] });
    },
  });
  assert.equal(result.topics.length, 1);
  assert.equal(result.topics[0].deadline, '2027-01-10');
  assert.equal(result.topics[0].url, 'https://sam.gov/opp/' + id + '/view');
  assert.doesNotMatch(JSON.stringify(result), /fixture-only-key/);
  const failed = await sync('sam', {
    apiKey: key,
    fetch: async () => {
      throw new Error(key);
    },
  });
  assert.match(failed.warnings[0], /SAM.gov sync failed/);
  assert.doesNotMatch(JSON.stringify(failed), /fixture-only-key/);
});

test('DOE resolves a new publication and omits incumbent expiry as a bid deadline', async () => {
  const result = await sync('doe', {
    fetch: async (url) =>
      String(url).endsWith('/osbp/acquisition-forecast')
        ? html('<a href="/documents/osbp-acquisition-forecast-public-2026-12-14csv">Download</a>')
        : new Response(
            'Current Contract Number,Acquisition Description,Performance End Date,Estimated Value Range\nEX-1,"Software, flight software",2027-01-01,"$5,000"',
          ),
  });
  assert.equal(result.topics.length, 1);
  assert.equal(result.topics[0].program, 'Forecast');
  assert.equal(result.topics[0].deadline, '');
  assert.equal(result.topics[0].funding, '$5,000');
});

test('SAM and Grants retain successful pages when pagination stalls', async () => {
  const seen = [];
  const sam = await sync('sam', {
    apiKey: 'test-key',
    fetch: async (url) => {
      seen.push(new URL(url).searchParams.get('offset'));
      return json({
        totalRecords: 3,
        opportunitiesData: [{ noticeId: 'a'.repeat(32), type: 'Solicitation', title: 'Example' }],
      });
    },
  });
  assert.deepEqual(seen, ['0', '1']);
  assert.equal(sam.topics.length, 1);
  assert.match(sam.warnings[0], /Partial/);
  const grants = await sync('grants', {
    fetch: async (url, opts) => {
      if (url.endsWith('/fetchOpportunity')) return json({ errorcode: 0, data: { synopsis: {} } });
      if (JSON.parse(opts.body).startRecordNum > 0) return failure();
      return json({
        errorcode: 0,
        data: { hitCount: 200, oppHits: [{ id: 1, title: 'Example', oppStatus: 'posted' }] },
      });
    },
  });
  assert.equal(grants.topics.length, 1);
  assert.match(grants.warnings[0], /Partial/);
});

test('SBIR detects only empty headings with matching children and independent award query', async () => {
  const result = await sync('sbir', {
    awardQuery: 'simulation',
    fetch: async (input) => {
      const u = new URL(input);
      if (u.hostname.startsWith('api')) return failure();
      if (u.pathname === '/topics')
        return html('<a href="/topics/1">Overview</a><a href="/topics/2">Research</a>');
      if (u.pathname === '/awards') {
        assert.equal(u.searchParams.get('keywords'), 'simulation');
        return html('No results');
      }
      return html(
        '<h3>Funding Agency</h3>NASA Year: 2027 Topic Number: ' +
          (u.pathname.endsWith('1') ? 'ABC' : 'ABC.04') +
          ' Solicitation Number: EX<h2>Description</h2>',
      );
    },
  });
  assert.equal(result.topics[0].heading, true);
  assert.equal(result.topics[1].heading, undefined);
  assert.equal(
    result.warnings.some((w) => w.includes('could not')),
    false,
  );
});
test('the default Grants.gov check asks for recent small-business and unrestricted postings', async () => {
  const requests = [];
  await sync('grants', {
    async fetch(url, opts) {
      requests.push(JSON.parse(opts.body));
      return json({ errorcode: 0, data: { hitCount: 0, oppHits: [] } });
    },
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].eligibilities, '23|99');
  assert.equal(requests[0].sortBy, 'openDate|desc');
  assert.equal(requests[0].keyword, '');
});
test('SBIR preserves the parent solicitation and distinct submission dates for title-only topics', async () => {
  const batch = await sync('sbir', {
    now,
    fetch: async (input) => {
      const u = new URL(input);
      if (u.hostname.startsWith('api')) return failure();
      if (u.pathname === '/topics') return html('<a href="/topics/500">Supply logistics</a>');
      if (u.pathname === '/awards') return html('No results');
      return html(
        '<h3>Funding Agency</h3>NSF Year: 2026 Topic Number: AG9 Solicitation Number: NSF XX-123 Tagged as: BOTH BOTH ' +
          '<a href="https://www.nsf.gov/opportunity/example">View Official Solicitation</a>' +
          '<h2>Release Schedule</h2><strong>Due Date(s)</strong><br>June 1, 2026; March 4, 2027; July 7, 2027 ' +
          '<strong>Close Date</strong>July 7, 2027<h2>Description</h2>',
      );
    },
  });
  const [topic] = batch.topics;
  assert.equal(topic.summary, '');
  assert.equal(topic.deadline, '2027-07-07');
  assert.deepEqual(topic.solicitation, {
    number: 'NSF XX-123',
    code: 'AG9',
    url: 'https://www.nsf.gov/opportunity/example',
    dates: ['2026-06-01', '2027-03-04', '2027-07-07'],
  });
});

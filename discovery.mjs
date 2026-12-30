import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { check, records, sources } from './records.mjs';

const labels = {
  sbir: 'SBIR / STTR',
  grants: 'Grants.gov',
  sam: 'SAM.gov',
  nasa: 'NASA forecast',
  doe: 'DOE forecast',
};
export const availableSources = sources.map((id) => ({ id, label: labels[id] }));
const interval = 6 * 60 * 60 * 1000;
const empty = (source) => ({
  source,
  status: 'idle',
  at: null,
  topics: 0,
  companies: 0,
  added: 0,
  changed: 0,
  notices: [],
});

export class Discovery {
  constructor(store, fetchSource, { offline = false, now = Date.now, cache } = {}) {
    this.store = store;
    this.fetchSource = fetchSource;
    this.now = now;
    this.cache = cache;
    this.offline = offline;
    this.version = 0;
    this.jobs = new Map();
    this.health = new Map(
      store
        .sql('SELECT * FROM source_health')
        .all()
        .map((r) => [r.source, JSON.parse(r.body)]),
    );
  }
  progress() {
    const enabled = this.store.settings.sources;
    const samConnected = enabled.includes('sam') && Boolean(this.key);
    return {
      version: this.version,
      refreshing: enabled.some((source) => this.jobs.has(source)),
      samConnected,
      health: sources.map((source) => {
        const row = this.health.get(source) || empty(source);
        if (source === 'sam' && enabled.includes(source) && !samConnected)
          return {
            ...row,
            status: 'key',
            added: 0,
            changed: 0,
            notices: ['Enter your SAM.gov key for this session. Previous records remain available.'],
          };
        return row;
      }),
    };
  }
  save(row, persist = true) {
    this.health.set(row.source, row);
    if (persist)
      this.store.sql('INSERT OR REPLACE INTO source_health VALUES(?,?)').run(row.source, JSON.stringify(row));
    this.version++;
  }
  // A cold installation can start empty. A local public cache allows immediate review during sync.
  warm() {
    if (!this.cache) return;
    for (const source of this.store.settings.sources) {
      if (this.health.has(source) || source === 'sam') continue;
      try {
        const publicBatch = JSON.parse(readFileSync(resolve(this.cache, source + '.json'), 'utf8'));
        if (!Number.isFinite(Date.parse(publicBatch.retrieved))) continue;
        const normalized = records(publicBatch, source);
        const { added, changed } = this.store.ingest(normalized, source);
        this.save({
          source,
          at: publicBatch.retrieved,
          status: 'partial',
          topics: normalized.topics.filter((t) => !t.heading).length,
          companies: normalized.companies.length,
          added,
          changed,
          notices: [
            'Cached public listing. Verify the latest notice before acting.',
            ...(publicBatch.warnings || []),
          ],
        });
      } catch {
        /* Missing cache or old format. Start with a fresh fetch. */
      }
    }
  }
  start() {
    if (this.offline) return;
    if (this.store.profile().value) this.warm();
    this.refresh(true);
    this.timer = setInterval(() => this.refresh(true), 60000);
    this.timer.unref();
  }
  close() {
    this.closed = true;
    this.key = undefined;
    clearInterval(this.timer);
  }
  refresh(dueOnly = false, selected) {
    const { automatic, sources } = this.store.settings;
    if (this.offline || this.closed || !this.store.profile().value || (dueOnly && !automatic)) return;
    for (const source of sources) {
      if (selected && !selected.includes(source)) continue;
      if (source === 'sam' && !this.key) continue;
      const row = this.health.get(source);
      const since = this.now() - Date.parse(row?.fullCheck);
      if (this.jobs.has(source) || (dueOnly && since < (row?.status === 'error' ? 1800000 : interval)))
        continue;
      this.launch(source);
    }
  }
  launch(source, query = '', apiKey = '') {
    check(!this.closed && !this.offline, 'Source checks are offline.');
    const settings = this.store.settings;
    check(
      sources.includes(source) && settings.sources.includes(source),
      'Enable the source in Settings first.',
    );
    check(this.store.profile().value, 'Finish company setup first.');
    check(!this.jobs.has(source), 'Already checking this source.');
    const before = this.health.get(source) || empty(source);
    if (source === 'sam') {
      if (apiKey) this.key = apiKey;
      if (!this.key) return;
    }
    const key = source === 'sam' ? this.key : '';
    this.save({ ...before, status: 'running', notices: [] }, false);
    const job = Promise.resolve()
      .then(async () => {
        const batch = await this.fetchSource(source, { query, apiKey: key, awardQuery: '' });
        if (this.closed) return;
        if (!this.store.settings.sources.includes(source)) {
          this.save(before);
          return;
        }
        if (
          key &&
          [key, encodeURIComponent(key), JSON.stringify(key).slice(1, -1)].some((token) =>
            JSON.stringify(batch).includes(token),
          )
        )
          throw Error();
        const notices = [...(batch.warnings || [])];
        const normalized = records(batch, source);
        const topics = normalized.topics.filter((t) => !t.heading).length,
          companies = normalized.companies.length;
        const at = new Date(this.now()).toISOString();
        const limited = notices.some((n) =>
          /partial|unavailable|could not|failed|reached|up to|try again/i.test(n),
        );
        if (!topics && !companies && notices.some((n) => /unavailable|could not|failed|try again/i.test(n))) {
          this.save({
            ...before,
            status: 'error',
            at,
            fullCheck: query ? before.fullCheck : at,
            added: 0,
            changed: 0,
            notices: [...notices, 'No records retrieved. Previous records remain available.'],
          });
          return;
        }
        const status = limited ? 'partial' : 'ok';
        const { added, changed, retained } = this.store.ingest(normalized, source, {
          preserveIncomplete: limited,
        });
        if (!topics && !companies) notices.push('No records returned. Previous records remain available.');
        if (retained)
          notices.push('Some details were unavailable. Earlier versions of those records remain available.');
        this.save({
          source,
          status,
          at,
          fullCheck: query ? before.fullCheck : at,
          topics,
          companies,
          added,
          changed,
          notices,
        });
      })
      .catch(() => {
        if (this.closed) return;
        if (!this.store.settings.sources.includes(source)) {
          this.save(before);
          return;
        }
        const at = new Date(this.now()).toISOString();
        this.save({
          ...before,
          at,
          status: 'error',
          fullCheck: query ? before.fullCheck : at,
          added: 0,
          changed: 0,
          notices: ['Update failed. Previous records are available. Retry from Sources.'],
        });
      })
      .finally(() => {
        this.jobs.delete(source);
        this.version++;
      });
    this.jobs.set(source, job);
    return job;
  }
}

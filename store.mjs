import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { peers, resolveQualification, awardLinks, reviewPriority } from './domain.mjs';
import { check, sources, str } from './records.mjs';

const json = JSON.stringify;
const digest = (value) => createHash('sha256').update(json(value)).digest('hex');
const engine = digest(readFileSync(new URL('./domain.mjs', import.meta.url), 'utf8'));
const schema = readFileSync(new URL('./ontology.sql', import.meta.url), 'utf8');

export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec(schema);
    this.statements = new Map();
    this.warnings = [];
  }
  close() {
    this.db.close();
  }
  sql(text) {
    if (!this.statements.has(text)) this.statements.set(text, this.db.prepare(text));
    return this.statements.get(text);
  }
  change(name, details, write) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      write();
      this.sql('INSERT INTO action_log(action,details) VALUES (?,?)').run(name, json(details));
      this.db.exec('COMMIT');
      this.cached = null;
      if (name === 'Import' || name === 'Configure') this.relationships = null;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  get settings() {
    const value = this.sql("SELECT value FROM preference WHERE key='settings'").get()?.value;
    const { sources = ['sbir', 'grants'], model = '', automatic = true } = value ? JSON.parse(value) : {};
    return {
      sources,
      model,
      automatic,
    };
  }
  configure({ model = '', sources: list, automatic = true }) {
    check(Array.isArray(list) && list.every((x) => sources.includes(x)), 'Unknown source.');
    const prefs = {
      automatic: automatic === true,
      model: str(model, 150, true),
      sources: [...new Set(list)],
    };
    this.change('Configure', prefs, () =>
      this.sql("INSERT OR REPLACE INTO preference VALUES ('settings',?)").run(json(prefs)),
    );
  }
  profile() {
    const row = this.sql('SELECT * FROM profile ORDER BY version DESC LIMIT 1').get();
    return row ? { version: row.version, value: JSON.parse(row.body) } : { value: null };
  }
  update(value) {
    if (json(this.profile().value) === json(value)) return;
    this.change('ConfirmProfile', {}, () =>
      this.sql('INSERT INTO profile(body) VALUES (?)').run(json(value)),
    );
  }
  reference(revision, solicitation) {
    if (!solicitation) return;
    this.sql(
      'INSERT INTO solicitation_reference VALUES(?,?) ON CONFLICT(revision) DO UPDATE SET body=excluded.body WHERE body<>excluded.body',
    ).run(revision, json(solicitation));
  }
  ingest({ topics, companies }, source, { preserveIncomplete = false } = {}) {
    let added = 0,
      changed = 0,
      retained = 0;
    this.change('Import', { source, topics: topics.length, companies: companies.length }, () => {
      for (const incoming of topics) {
        const { solicitation, ...listing } = incoming;
        const topic = { ...listing, id: source + ':' + listing.id };
        const key = digest(topic);
        const before = this.sql('SELECT currentRevision FROM opportunity WHERE id=?').get(topic.id);
        if (before?.currentRevision === key) {
          this.reference(key, solicitation);
          continue;
        }
        if (preserveIncomplete && before && (!topic.summary || topic.heading)) {
          const previous = JSON.parse(
            this.sql('SELECT body FROM revision WHERE id=?').get(before.currentRevision).body,
          );
          const knownChange =
            ['revision', 'deadline', 'title', 'url', 'phase', 'funding', 'partnerRequired'].some(
              (field) => topic[field] && topic[field] !== previous[field],
            ) ||
            (topic.agency !== 'Agency unavailable' && topic.agency !== previous.agency) ||
            (topic.program && topic.program !== 'Grant' && topic.program !== previous.program);
          if (previous.summary && !previous.heading && !knownChange) {
            retained++;
            this.reference(before.currentRevision, solicitation);
            continue;
          }
        }
        if (before) changed++;
        else added++;
        this.sql(
          'INSERT INTO opportunity VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET currentRevision=excluded.currentRevision',
        ).run(topic.id, source, key);
        const inserted = this.sql('INSERT OR IGNORE INTO revision(id,topic,body) VALUES(?,?,?)').run(
          key,
          topic.id,
          json(topic),
        );
        this.reference(key, solicitation);
        if (!inserted.changes) continue;
        topic.approaches.forEach((a, i) => {
          this.sql('INSERT INTO approach VALUES(?,?,?,?)').run(key, i, a.name, a.evidence || '');
          const add = (kind, value) =>
            this.sql('INSERT INTO requirement VALUES(?,?,?,?)').run(key, i, kind, String(value));
          for (const capability of a.needs) add('capability', capability);
          if (a.excluded) add('exclusion', a.excluded);
          if (a.minStaff) add('minimumStaff', a.minStaff);
          if (topic.partnerRequired) add('partner', 'research institution');
        });
      }
      for (const { awards, ...record } of companies) {
        const id = source + ':' + record.id;
        const previous = this.sql('SELECT body FROM company WHERE id=?').get(id);
        const before = previous ? JSON.parse(previous.body) : {};
        const company = {
          ...before,
          ...record,
          id,
          source,
          employees: record.employees ?? before.employees ?? null,
          capabilities: [...new Set([...(before.capabilities || []), ...record.capabilities])],
        };
        this.sql('INSERT INTO company VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(
          id,
          json(company),
        );
        for (const award of awards)
          this.sql('INSERT OR REPLACE INTO award VALUES(?,?,?)').run(id, award.id, json(award));
      }
    });
    return { added, changed, retained };
  }
  contact(company, body) {
    this.change('CheckContact', { company }, () =>
      this.sql('INSERT OR REPLACE INTO business_contact VALUES(?,?,?)').run(
        company,
        new Date().toISOString(),
        json(body),
      ),
    );
  }
  answer({ id, revision, question, answer }) {
    const topic = this.view().topics.find((t) => t.id === id);
    check(
      topic?.qualification.canAnswer &&
        topic.assessmentKey.revision === revision &&
        topic.qualification.question === question,
      'This question changed. Review the current requirements first.',
    );
    check([null, 'yes', 'no', 'partner'].includes(answer), 'Invalid answer.');
    this.change('Answer', { revision, answer }, () =>
      this.sql('INSERT OR REPLACE INTO clarification(revision,profile,question,answer) VALUES(?,?,?,?)').run(
        revision,
        topic.assessmentKey.version,
        question,
        answer,
      ),
    );
  }
  decide({ id, decision, reason, revision }) {
    check(['saved', 'passed', null].includes(decision), 'Invalid choice.');
    const key = this.sql('SELECT currentRevision FROM opportunity WHERE id=?').get(
      str(id, 500),
    )?.currentRevision;
    const profile = this.profile();
    check(!revision || key === revision, 'Source changed. Reload and review the latest notice.');
    check(key && profile.version, 'Unknown topic or profile.');
    const snapshot = this.cached;
    this.change('RecordDecision', { id, decision }, () =>
      this.sql('INSERT INTO decision(revision,profile,choice,reason) VALUES(?,?,?,?)').run(
        key,
        profile.version,
        decision,
        str(reason, 500, true),
      ),
    );
    if (snapshot)
      this.cached = {
        ...snapshot,
        topics: snapshot.topics.map((topic) =>
          topic.assessmentKey.revision === key ? { ...topic, decision } : topic,
        ),
      };
  }
  assess({ revision, version, today }, analysis) {
    check(
      this.profile().version === version &&
        this.sql('SELECT id FROM opportunity WHERE currentRevision=?').get(revision),
      'The topic or profile changed. Review it again.',
    );
    this.change('Analyze', { revision, version }, () =>
      this.sql(
        'UPDATE qualification SET analysis=? WHERE revision=? AND profile=? AND engine=? AND assessed=?',
      ).run(json(analysis), revision, version, engine, today),
    );
  }
  view() {
    const today = new Date().toISOString().slice(0, 10);
    if (this.cached?.today === today) return { ...this.cached, warnings: this.warnings };
    const { version, value: profile } = this.profile(),
      settings = this.settings;
    const visible = (source) => !sources.includes(source) || settings.sources.includes(source);
    const result = {
      profile,
      today,
      settings,
      warnings: this.warnings,
      topics: [],
      companies: [],
    };
    if (!profile) return result;
    const companies = this.sql(
      'SELECT c.body,b.checked,b.body AS contact FROM company c LEFT JOIN business_contact b ON c.id=b.company',
    )
      .all()
      .map(({ body, checked, contact }) => ({
        ...JSON.parse(body),
        contactChecked: checked,
        contact: contact ? JSON.parse(contact) : null,
      }))
      .filter((c) => visible(c.source));
    for (const c of companies)
      c.awards = this.sql('SELECT body FROM award WHERE company=?')
        .all(c.id)
        .map((a) => JSON.parse(a.body));
    result.companies = peers(profile, companies);
    this.relationships ??= new Map();
    const rows = this.sql(
      `SELECT r.id,r.body,o.source,ref.body AS solicitation,
      EXISTS (SELECT 1 FROM revision old WHERE old.topic=o.id AND old.id<>r.id) AS amended,
      (SELECT choice FROM decision WHERE revision=r.id ORDER BY seq DESC LIMIT 1) AS choice
      FROM opportunity o JOIN revision r ON r.id=o.currentRevision LEFT JOIN solicitation_reference ref ON ref.revision=r.id`,
    ).all();
    for (const row of rows) {
      if (!visible(row.source)) continue;
      const topic = JSON.parse(row.body),
        params = [row.id, version, engine, today];
      if (topic.heading) continue;
      const previous = this.sql(
        'SELECT analysis FROM qualification WHERE revision=? AND profile=? AND engine=? AND analysis IS NOT NULL ORDER BY assessed DESC LIMIT 1',
      ).get(row.id, version, engine);
      const analysis = previous ? JSON.parse(previous.analysis) : undefined;
      let qualification = resolveQualification(profile, topic, today, null, analysis);
      if (qualification.canAnswer) {
        const stored = this.sql(
          'SELECT answer FROM clarification WHERE revision=? AND profile=? AND question=?',
        ).get(row.id, version, qualification.question);
        if (stored?.answer)
          qualification = resolveQualification(profile, topic, today, stored.answer, analysis);
      }
      this.sql(
        'INSERT INTO qualification VALUES(?,?,?,?,?,?) ON CONFLICT(revision,profile,engine,assessed) DO UPDATE SET body=excluded.body WHERE body<>excluded.body',
      ).run(...params, json(qualification), previous?.analysis ?? null);
      if (!this.relationships.has(row.id))
        this.relationships.set(row.id, awardLinks(topic, result.companies));
      result.topics.push({
        ...topic,
        ...(row.solicitation ? { solicitation: JSON.parse(row.solicitation) } : {}),
        qualification,
        awardLinks: this.relationships.get(row.id),
        companyIds: this.relationships.get(row.id).map((link) => link.id),
        decision: row.choice,
        assessmentKey: { revision: row.id, version, today },
        analysis,
        answer: qualification.answer,
        amended: Boolean(row.amended),
      });
    }
    const order = [
      'review',
      'clarify',
      'teaming',
      'watch',
      'incomplete',
      'lower',
      'blocked',
      'expired',
      'heading',
    ];
    result.topics.sort(
      (a, b) =>
        order.indexOf(a.qualification.status) - order.indexOf(b.qualification.status) ||
        reviewPriority(b) - reviewPriority(a) ||
        (a.deadline || '9999').localeCompare(b.deadline || '9999'),
    );
    this.cached = result;
    return result;
  }
}

PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS preference(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profile(version INTEGER PRIMARY KEY,body TEXT NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS opportunity(id TEXT PRIMARY KEY,source TEXT NOT NULL,currentRevision TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revision(
  id TEXT PRIMARY KEY, topic TEXT NOT NULL REFERENCES opportunity(id), body TEXT NOT NULL,
  retrieved TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS solicitation_reference(
  revision TEXT PRIMARY KEY REFERENCES revision(id), body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS approach(
  revision TEXT REFERENCES revision(id), ordinal INTEGER, name TEXT NOT NULL, evidence TEXT,
  PRIMARY KEY(revision,ordinal));
CREATE TABLE IF NOT EXISTS requirement(
  revision TEXT, ordinal INTEGER, kind TEXT, value TEXT,
  FOREIGN KEY(revision,ordinal) REFERENCES approach(revision,ordinal));
CREATE TABLE IF NOT EXISTS company(id TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS award(
  company TEXT REFERENCES company(id), id TEXT, body TEXT NOT NULL, PRIMARY KEY(company,id));
CREATE TABLE IF NOT EXISTS qualification(
  revision TEXT REFERENCES revision(id), profile INTEGER REFERENCES profile(version),
  engine TEXT, assessed TEXT, body TEXT NOT NULL, analysis TEXT,
  PRIMARY KEY(revision,profile,engine,assessed));
CREATE TABLE IF NOT EXISTS decision(
  seq INTEGER PRIMARY KEY, revision TEXT REFERENCES revision(id), profile INTEGER REFERENCES profile(version),
  choice TEXT CHECK(choice IN ('saved','passed') OR choice IS NULL), reason TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS latest_choice ON decision(revision,seq DESC);
CREATE TABLE IF NOT EXISTS action_log(
  seq INTEGER PRIMARY KEY, action TEXT, details TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS clarification(
  revision TEXT REFERENCES revision(id), profile INTEGER REFERENCES profile(version),
  question TEXT, answer TEXT CHECK(answer IN ('yes','no','partner')),
  updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(revision,profile,question));
CREATE TABLE IF NOT EXISTS source_health(source TEXT PRIMARY KEY,body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS business_contact(
  company TEXT PRIMARY KEY REFERENCES company(id), checked TEXT, body TEXT);
CREATE INDEX IF NOT EXISTS revisions_for_topic ON revision(topic);
CREATE VIEW IF NOT EXISTS company_capability AS
  SELECT company.id AS company, cap.value AS capability FROM company, json_each(company.body,'$.capabilities') cap;
CREATE VIEW IF NOT EXISTS profile_capability AS
  SELECT profile.version AS profile, cap.value AS capability FROM profile, json_each(profile.body,'$.capabilities') cap;

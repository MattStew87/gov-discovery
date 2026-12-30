import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.mjs';
import { check, companyProfile, InputError, records, str } from './records.mjs';
import { Codex } from './codex.mjs';
import { extract } from './pdf.mjs';
import { sync } from './sources.mjs';
import { Discovery, availableSources } from './discovery.mjs';
import { discoverContact } from './contact.mjs';

const home = fileURLToPath(new URL('.', import.meta.url));
const assets = new Map([
  ['/', 'text/html'],
  ['/app.js', 'text/javascript'],
  ['/style.css', 'text/css'],
  ['/inter.woff2', 'font/woff2'],
  ['/jetbrains-mono.woff2', 'font/woff2'],
]);

async function body(req, pdf) {
  check(
    req.headers['content-type']?.split(';')[0] === (pdf ? 'application/pdf' : 'application/json'),
    'Unexpected content type.',
  );
  const buffers = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    check(size <= 10 * 1024 * 1024, 'File exceeds 10 MB.');
    buffers.push(part);
  }
  const bytes = Buffer.concat(buffers);
  if (pdf) return bytes;
  let value;
  try {
    value = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new InputError('Invalid JSON.');
  }
  check(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  return value;
}

function draft(profile, company, topic) {
  const link = topic?.awardLinks?.find((a) => a.id === company.id);
  const work =
    company.awards.find((a) => a.id === link?.awardId) ||
    company.awards.find((a) => a.capabilities.some((c) => profile.capabilities.includes(c))) ||
    company.awards[0];
  const shared = work?.capabilities.filter((c) => profile.capabilities.includes(c));
  const focus = (shared?.length ? shared : profile.capabilities).slice(0, 2).join(' and ');
  const intro = work
    ? `I saw your ${work.agency} project on “${work.title}”.`
    : `I came across ${company.name} while researching ${focus}.`;
  const interest = topic ? `We're reviewing “${topic.title}”. ` : '';
  return `Hello ${company.contact?.name || company.name + ' team'},\n\n${intro} I’m with ${profile.name}, where we work on ${focus}. ${interest}Would you be open to a short conversation about how you tested your approach and where outside engineering support was useful? I’d be glad to compare notes on our process.`;
}

export function application({
  directory = resolve(home, 'data/workspace'),
  ai,
  fetchSource = sync,
  offline = false,
  lookup = discoverContact,
  cache,
} = {}) {
  mkdirSync(directory, { recursive: true });
  const store = new Store(resolve(directory, 'discovery.sqlite'));
  const codex = ai || new Codex(resolve(directory, 'codex'));
  const discovery = new Discovery(store, fetchSource, { offline, cache });
  const state = () => ({ ...store.view(), ...discovery.progress(), availableSources, codex: codex.status });
  async function api(path, input) {
    const current = store;
    switch (path) {
      case '/api/progress':
        return discovery.progress();
      case '/api/answer':
        current.answer(input);
        break;
      case '/api/contact': {
        const company = current.view().companies.find((c) => c.id === input.companyId);
        check(company, 'Select an award recipient.');
        check(!offline, 'Contact checks are offline.');
        const contact = await lookup(company);
        if (contact || !company.contact) current.contact(company.id, contact);
        break;
      }
      case '/api/refresh':
        discovery.refresh();
        break;
      case '/api/state':
        return state();
      case '/api/auth':
        if (offline) return codex.status;
        try {
          return await codex.auth();
        } finally {
          discovery.version++;
        }
      case '/api/install-codex':
        check(
          !offline && input.confirm === true && store.profile().value,
          'Confirm local Codex installation in Settings.',
        );
        try {
          return await codex.install();
        } finally {
          discovery.version++;
        }
      case '/api/login':
        check(!offline, 'Offline test mode.');
        return codex.login();
      case '/api/profile': {
        const first = !store.profile().value;
        const profile = companyProfile(input);
        current.update(profile);
        if (first) {
          discovery.warm();
          discovery.refresh();
        }
        break;
      }
      case '/api/extract':
        return extract(input);
      case '/api/settings': {
        const before = store.settings;
        current.configure(input);
        const next = store.settings;
        if (!next.sources.includes('sam')) discovery.key = undefined;
        if (store.profile().value) {
          discovery.warm();
          discovery.refresh(
            false,
            next.sources.filter((id) => !before.sources.includes(id)),
          );
          if (next.automatic && !before.automatic) discovery.refresh(true);
        }
        break;
      }
      case '/api/decision':
        current.decide(input);
        break;
      case '/api/import': {
        const batch = records(input, 'import');
        check(batch.topics.length + batch.companies.length, 'Include topics or companies.');
        current.ingest(batch, 'import');
        current.warnings = [];
        break;
      }
      case '/api/sync':
        discovery.launch(input.source, str(input.query, 150, true), str(input.apiKey, 512, true));
        break;
      case '/api/analyze':
      case '/api/draft': {
        const { topics, companies, profile, settings } = current.view();
        check(profile, 'Confirm your profile first.');
        const writing = path === '/api/draft';
        const topic = topics.find((t) => t.id === (writing ? input.topicId : input.id));
        const company = companies.find((c) => c.id === input.companyId);
        let revision;
        if (writing) {
          check(company, 'Select a company.');
          check(!input.topicId || topic, 'Select an available opportunity.');
          if (input.draft !== undefined || input.instruction !== undefined) {
            check(input.ai === true, 'Enable Codex to refine an introduction.');
            revision = {
              draft: str(input.draft, 5000),
              instruction: str(input.instruction, 500),
            };
          }
          if (input.ai !== true) return { text: draft(profile, company, topic) };
        } else check(topic, 'Select an opportunity.');
        check(!offline, 'Offline test mode.');
        const linkedAward = topic?.awardLinks?.find((l) => l.id === company?.id)?.awardId;
        const context = {
          profile,
          ...(revision && { revision }),
          topic: topic && {
            title: topic.title,
            agency: topic.agency,
            summary: topic.summary,
            approaches: topic.approaches,
            qualification: topic.qualification,
            deadline: topic.deadline,
            funding: topic.funding,
          },
          company: writing
            ? {
                name: company.name,
                awards: company.awards
                  .toSorted((a, b) => Number(b.id === linkedAward) - Number(a.id === linkedAward))
                  .slice(0, 3)
                  .map(({ title, agency, year }) => ({ title, agency, year })),
              }
            : undefined,
        };
        const response = await codex.generate(writing ? 'draft' : 'analysis', context, settings.model);
        if (writing) return response;
        current.assess(topic.assessmentKey, response);
        break;
      }
      default:
        throw new InputError('Unknown route.');
    }
    return state();
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    const host = '127.0.0.1:' + server.address().port;
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate')
    ) {
      res.writeHead(403).end();
      return;
    }
    const path = req.url;
    if (req.method === 'GET' && assets.has(path)) {
      res.setHeader('Content-Type', assets.get(path) + '; charset=utf-8');
      const font = path.slice(1, -6);
      const file = path.endsWith('.woff2')
        ? resolve(home, 'node_modules/@fontsource-variable', font, 'files', font + '-latin-wght-normal.woff2')
        : resolve(home, '.work', path === '/' ? 'index.html' : path.slice(1));
      try {
        res.end(readFileSync(file));
      } catch {
        res.writeHead(503).end('Run npm start to rebuild the application.');
      }
      return;
    }
    const get = req.method === 'GET' && ['/api/state', '/api/auth', '/api/progress'].includes(path);
    if (!get && !(req.method === 'POST' && req.headers['x-local'] === '1' && path.startsWith('/api/'))) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    try {
      const input = get ? {} : await body(req, path === '/api/extract');
      const value = await api(path, input);
      res.end(JSON.stringify(value));
    } catch (error) {
      const expected = error instanceof InputError;
      res.statusCode = expected ? 400 : 500;
      res.end(
        JSON.stringify({
          error: expected ? error.message : 'Request failed. Check local configuration and retry.',
        }),
      );
      if (!expected) console.error('Request failed:', error.name, error.code || '');
    }
  });
  server.once('listening', () => {
    discovery.start();
    if (!offline && !ai)
      codex
        .auth()
        .catch(() => {})
        .finally(() => discovery.version++);
  });
  server.once('close', () => {
    if (ai) codex.close();
    else codex.shutdown();
    discovery.close();
    store.close();
  });
  return server;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4317);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Choose a valid local port or clear PORT to use 4317.');
    process.exit(1);
  }
  let server;
  try {
    server = application({ cache: resolve(home, 'data/public-cache') });
  } catch {
    console.error(
      'Unable to open the local workspace. Extract the full folder to a writable location and check the files in data/workspace.',
    );
    process.exit(1);
  }
  server.once('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Port ${port} is in use. If Gov Discovery is running, open http://127.0.0.1:${port} or stop that instance and try again.`
        : `Could not listen on port ${port}. Set PORT to another available port and try again.`,
    );
    process.exitCode = 1;
    server.close();
  });
  server.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port;
    console.log('\nOpen Gov Discovery at ' + url + '\nKeep this window open. Press Ctrl+C to stop.\n');
    if (process.platform === 'win32' && process.env.GOV_DISCOVERY_OPEN === '1') {
      const browser = spawn('explorer.exe', [url], { stdio: 'ignore', windowsHide: true });
      browser.on('error', () => console.log('Open the address above in your browser.'));
      browser.unref();
    }
  });
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Codex, codexCommand } from '../codex.mjs';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { resolve } from 'node:path';
import { qualify, inferApproaches } from '../domain.mjs';

test('a technical match cannot settle missing scope, deadline, phase or grant eligibility', () => {
  const company = { capabilities: ['Data engineering'] };
  const topic = {
    source: 'sbir',
    summary: 'Data engineering',
    deadline: '2028-01-01',
    approaches: inferApproaches('Data engineering'),
  };
  const screen = (value) => qualify(company, { ...topic, ...value }, '2027-01-01').status;
  assert.equal(screen({}), 'review');
  for (const value of [{ phase: 'Phase II' }, { summary: '' }, { deadline: '' }, { source: 'grants' }])
    assert.equal(screen(value), 'clarify');
});

test('Codex uses structured read-only turns and omits account identity from status', async (t) => {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {},
  });
  const send = (msg) => child.stdout.write(JSON.stringify(msg) + '\n');
  const messages = [];
  let output = { text: 'Example draft' };
  child.stdin.on('data', (line) => {
    const { method, id, params } = JSON.parse(line);
    messages.push({ method, params });
    if (!id) return;
    const replies = {
      'account/read': { account: { type: 'chatgpt', email: 'example@example.test' } },
      'model/list': { data: [{ model: 'example' }] },
      'config/read': {
        config: {
          mcp_servers: { mail: { enabled: true, secret: 'private-placeholder' } },
          plugins: { test: { enabled: true } },
        },
      },
      'thread/start': { thread: { id: 't' } },
    };
    send({ id, result: replies[method] || {} });
    if (method === 'turn/start') {
      send({
        method: 'item/completed',
        params: { threadId: 't', item: { type: 'agentMessage', text: JSON.stringify(output) } },
      });
      send({ method: 'turn/completed', params: { threadId: 't', turn: { status: 'completed' } } });
    }
  });
  const c = new Codex(resolve('.work/mock'), () => child);
  t.after(() => c.close());
  assert.deepEqual(await c.auth(), { available: true, signedIn: true, models: ['example'] });
  assert.deepEqual(await c.generate('draft', { company: 'Example' }, 'example'), { text: 'Example draft' });
  const start = messages.find((m) => m.method === 'thread/start').params;
  assert.equal(start.ephemeral, true);
  assert.equal(start.sandbox, 'read-only');
  assert.deepEqual(start.config, {
    mcp_servers: { mail: { enabled: false } },
    plugins: { test: { enabled: false } },
  });
  const turn = messages.find((m) => m.method === 'turn/start').params;
  assert.equal(turn.sandboxPolicy.networkAccess, false);
  assert.deepEqual(turn.outputSchema.required, ['text']);
  const revision = { draft: 'Hello from our team.', instruction: 'Ask about subcontracting.' };
  output = { text: 'Hello from our team. Do you use subcontractors?' };
  const editing = c.generate('draft', { revision }, 'example');
  await assert.rejects(c.generate('draft', { revision }, 'example'), /already in progress/);
  assert.deepEqual(await editing, output);
  const editingStart = messages.filter((m) => m.method === 'thread/start').at(-1).params;
  const editingTurn = messages.filter((m) => m.method === 'turn/start').at(-1).params;
  assert.match(editingStart.developerInstructions, /Revise the unsent draft/);
  assert.deepEqual(JSON.parse(editingTurn.input[0].text).revision, revision);

  const context = { topic: { summary: 'Software must support simulation and data engineering.' } };
  output = {
    summary: 'Possible fit.',
    approach: 'Software',
    question: 'What is missing?',
    risks: [],
    evidence: 'simulation and data engineering',
    needs: ['simulation', 'firmware'],
  };
  assert.deepEqual((await c.generate('analysis', context, 'example')).needs, ['simulation']);
  output.evidence = 'firmware';
  const rejected = await c.generate('analysis', context, 'example');
  assert.deepEqual(rejected.needs, []);
  assert.equal(rejected.evidence, '');
  assert.equal(rejected.risks.length, 1);
});

test('Codex can recover from a missing CLI, and sign-in uses a safe browser URL', async (t) => {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {},
  });
  let account = null;
  let authUrl = 'https://auth.openai.com/authorize?state=example';
  child.stdin.on('data', (line) => {
    const { method, id } = JSON.parse(line);
    if (!id) return;
    const replies = {
      'account/read': { account },
      'model/list': { data: [{ model: 'example' }, { model: 'hidden', hidden: true }] },
      'account/login/start': { authUrl, privateField: 'keep-secret' },
    };
    child.stdout.write(JSON.stringify({ id, result: replies[method] || {} }) + '\n');
  });
  let attempts = 0;
  const c = new Codex(resolve('.work/mock-auth'), () => {
    if (++attempts === 1) {
      const missing = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        kill() {},
      });
      queueMicrotask(() => missing.emit('error', new Error('ENOENT')));
      return missing;
    }
    return child;
  });
  t.after(() => c.close());
  assert.deepEqual(await c.auth(), { available: false, signedIn: false, models: [] });
  const unsigned = { available: true, signedIn: false, models: [] };
  assert.deepEqual(await Promise.all([c.auth(), c.auth()]), [unsigned, unsigned]);
  assert.equal(attempts, 2);
  assert.deepEqual(await Promise.all([c.install(), c.install()]), [unsigned, unsigned]);
  assert.equal(attempts, 2);
  assert.deepEqual(await c.login(), { url: authUrl });
  account = { type: 'chatgpt', email: 'private@example.test' };
  assert.deepEqual(await c.auth(), { available: true, signedIn: true, models: ['example'] });
  authUrl = 'https://example.test/login';
  await assert.rejects(c.login(), /Unexpected sign-in URL/);
});

test('Windows global npm shim is resolved to a direct Node executable and script', () => {
  mkdirSync('.work', { recursive: true });
  const folder = mkdtempSync(resolve('.work/npm-cli-'));
  const bin = resolve(folder, 'node_modules', '@openai', 'codex', 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(resolve(folder, 'codex.cmd'), '');
  const script = resolve(bin, 'codex.js');
  writeFileSync(script, '');
  assert.deepEqual(codexCommand(folder, 'win32'), { command: process.execPath, args: [script] });
  writeFileSync(resolve(folder, 'codex.exe'), '');
  assert.deepEqual(codexCommand(folder, 'win32'), { command: resolve(folder, 'codex.exe'), args: [] });
});

import { chromium } from 'playwright-core';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { application } from '../server.mjs';
import { statement, topic } from '../tests/fixture.mjs';

mkdirSync('.work', { recursive: true });
const directory = mkdtempSync(resolve('.work/check-'));
const calls = [];
const lead = {
  ...topic,
  id: 'alpha',
  title: 'Telemetry systems for environmental monitoring',
  deadline: '2099-01-01',
  summary: 'Telemetry processing and sensor integration are required.',
};
const forecast = {
  ...lead,
  id: 'planned',
  title: 'Future sensor services',
  program: 'Forecast',
  deadline: '',
};
const peer = {
  name: 'Example Instruments',
  id: 'lab',
  url: 'https://example.org/company',
  awards: [
    { ...topic, title: 'Orbital telemetry processing', year: 2024, capabilities: ['Telemetry processing'] },
  ],
};
const revisions = [];
const analyses = [];
let installs = 0;
const ai = {
  install() {
    installs++;
    this.status = { available: true, signedIn: false, models: [] };
    return this.status;
  },
  generate(kind, context, model) {
    if (kind === 'analysis') {
      assert.equal(model, 'test-model');
      analyses.push(context.topic.title);
      return {
        summary: 'Verify the sensor scope before applying.',
        risks: ['Staff availability is unconfirmed.'],
        question: 'Who handles integration?',
        approach: 'Telemetry',
        needs: [],
        evidence: '',
      };
    }
    assert.equal(kind, 'draft');
    assert.equal(model, 'test-model');
    revisions.push(context.revision);
    return { text: 'Revised note.' };
  },
  status: { available: false, signedIn: false, models: [] },
  auth() {
    return this.status;
  },
  close() {},
  login() {
    this.status = { available: true, signedIn: true, models: ['test-model'] };
    return { url: 'https://example.test/authorize' };
  },
};
let nextGrantSearch;
const server = application({
  directory,
  ai,
  fetchSource: async (source) => {
    calls.push(source);
    if (source === 'grants' && nextGrantSearch) return nextGrantSearch;
    await new Promise((r) => setTimeout(r, 100));
    return {
      topics:
        source === 'sbir'
          ? [lead, { ...lead, id: 'group', heading: true }]
          : source === 'nasa'
            ? [forecast]
            : [],
      companies: source === 'sbir' ? [peer] : [],
      warnings: [],
    };
  },
  lookup: async () => ({
    role: 'Business Contact',
    name: 'Test Recipient',
    email: 'contact@example.test',
    evidence: peer.url,
  }),
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push('Server error ' + new URL(response.url()).pathname);
  });
  await page.context().route('https://example.test/**', (route) => route.fulfill({ body: 'Signed in' }));
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(directory, name + '.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
    assert.ok(
      await page.evaluate(() =>
        [...document.querySelectorAll('dialog[open]')].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
      name + ' dialog overflow',
    );
  };
  const click = (action) =>
    page
      .locator('[data-action="' + action + '"]:visible')
      .first()
      .click();
  const first = '#profile-form button[type=submit]';
  console.log(directory);
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForSelector('#pick-pdf');
  await snap('setup');
  await page.setViewportSize({ width: 320, height: 640 });
  await snap('compact-setup');
  assert.equal(await page.locator('body > header :is(button,select):visible').count(), 0);
  await page.setViewportSize({ width: 1366, height: 850 });
  assert.equal(await page.locator('[name=core]').count(), 0);
  await page.setInputFiles('#profile-pdf', {
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('invalid'),
  });
  await page.waitForSelector('#profile-form [role=alert]:visible');
  await page.setInputFiles('#profile-pdf', {
    name: 'example.pdf',
    mimeType: 'application/pdf',
    buffer: statement(),
  });
  await page.waitForSelector('[name=skills]');
  assert.equal(await page.inputValue('[name=core]'), '');
  await page.fill('[name=core]', '3');
  await page.fill('[name=max]', '2');
  await page.click(first);
  assert.ok(await page.locator('[name=max]').evaluate((el) => !el.checkValidity()));
  await page.fill('[name=core]', '2');
  await page.fill('[name=max]', '10');
  assert.match(await page.inputValue('[name=skills]'), /Data engineering/);
  assert.equal(calls.length, 0);
  await page.fill('[name=company]', 'Example Instruments Lab');
  await snap('confirm');
  await page.setViewportSize({ width: 320, height: 640 });
  await snap('compact-confirm');
  assert.equal(
    (await page.locator('[name=core]').boundingBox()).y,
    (await page.locator('[name=max]').boundingBox()).y,
  );
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.click(first);
  await page.waitForSelector('[data-answer=yes]');
  assert.deepEqual(calls.sort(), ['grants', 'sbir']);
  assert.equal(await page.locator('[data-action=topic]').count(), 1);
  await snap('desktop');
  await click('guide');
  await page.waitForSelector('#fit-help[open]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#fit-help', { state: 'hidden' });
  const query = page.locator('#query');
  await query.pressSequentially('no results');
  assert.equal(await query.inputValue(), 'no results');
  assert.equal(await page.locator('[data-action=reset]').count(), 1);
  assert.equal(await page.locator('#detail').isVisible(), false);
  await click('reset');
  await page.click('[data-status=clarify]');
  await page.locator('[data-status=clarify][aria-pressed=true]').waitFor();
  await click('passed');
  await page.getByText('Undo', { exact: true }).click();
  await page.waitForSelector('[data-answer=yes]');
  await click('passed');
  await page.locator('#total-passed:text("1")').waitFor();
  await page.click('[data-view=passed]');
  await page.getByText('Restore', { exact: true }).click();
  await page.waitForSelector('[data-action=discover]');
  await click('discover');
  await page.waitForSelector('[data-answer=yes]');
  for (const choice of ['partner', 'no', 'yes']) {
    await page.click('[data-answer=' + choice + ']');
    await page.waitForSelector('[data-answer=' + choice + '][aria-pressed=true]');
  }
  await click('saved');
  await page.waitForSelector('[data-action=saved][aria-pressed=true]');
  await page.reload();
  await page.waitForSelector('[data-answer=yes][aria-pressed=true]');
  await page.waitForSelector('[data-action=saved][aria-pressed=true]');
  await page.click('[data-view=saved]');
  await click('related-company');
  await click('draft');
  await page.waitForSelector('#draft-text');
  assert.equal(await page.locator('#email-draft').count(), 0);
  await click('close-editor');
  await click('contact');
  await page.getByText('contact@example.test', { exact: true }).waitFor();
  await click('draft');
  await page.waitForSelector('#draft-text');
  assert.match(await page.inputValue('#draft-text'), /Orbital telemetry/);
  await page.fill('#draft-text', 'Editable note');
  assert.match(await page.getAttribute('#email-draft', 'href'), /Editable%20note/);
  await snap('draft');
  await page.setViewportSize({ width: 320, height: 640 });
  await snap('compact-draft');
  await page.setViewportSize({ width: 1366, height: 850 });
  await click('close-editor');
  await page.getByText('Resume draft', { exact: true }).click();
  assert.equal(await page.inputValue('#draft-text'), 'Editable note');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#editor', { state: 'hidden' });
  await snap('company');
  await click('return');
  assert.equal(await page.textContent('#view-title'), 'Saved');
  await page.click('#mode-action');
  await page.waitForSelector('#source-health');
  await snap('sources');
  await page.check('[data-source=sam]');
  await page.waitForSelector('#key-form');
  await page.fill('#key-form input', 'synthetic-key');
  await page.click('#key-form button');
  await page.waitForSelector('[data-health=sam] .badge.review');
  assert.equal(await page.inputValue('#key-form input'), '');
  await page.uncheck('[data-source=sam]');
  await page.waitForSelector('#key-form', { state: 'detached' });
  await page.check('[data-source=nasa]');
  await page.waitForSelector('[data-health=nasa] .badge.review');
  await page.uncheck('#automatic');
  await page.waitForSelector('#settings[aria-busy=false]');
  assert.ok(!(await page.isChecked('#automatic')));
  await page.click('[data-panel=codex]');
  await page.waitForSelector('[data-action=auth]');
  await snap('codex');
  assert.equal(installs, 0);
  await click('install-codex');
  await page.waitForSelector('[data-action=login]');
  assert.equal(installs, 1);
  await click('auth');
  await page.waitForSelector('[data-action=login]');
  const popup = page.waitForEvent('popup');
  await click('login');
  const authTab = await popup;
  await authTab.waitForURL('https://example.test/authorize');
  await authTab.close();
  await page.waitForSelector('#model-form', { state: 'attached' });
  await page.click('#settings-content summary');
  await page.selectOption('[name=model]', 'test-model');
  await page.click('#model-form button');
  await page.waitForSelector('#settings-notice:text("Model saved")');
  assert.equal(
    (await (await page.request.get('http://127.0.0.1:' + server.address().port + '/api/state')).json())
      .settings.model,
    'test-model',
  );
  await page.click('[data-panel=company]');
  assert.equal(await page.inputValue('[name=max]'), '10');
  await snap('profile');
  await page.fill('#profile-form [name=company]', 'Unsaved profile');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#profile-form [name=company]'), 'Unsaved profile');
  page.once('dialog', (dialog) => dialog.accept());
  await page.keyboard.press('Escape');
  await page.click('[data-view=forecasts]');
  assert.equal(await page.textContent('#detail-title'), forecast.title);
  assert.equal(await page.locator('[data-answer]').count(), 0);
  assert.equal(await page.textContent('#total-discover'), '1');
  await page.click('[data-view=discover]');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await snap('mobile');
  await click('topic');
  await snap('mobile-detail');
  await click('back');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.selectOption('#mobile-view', 'companies');
  await snap('compact');
  assert.ok(await page.locator('#mobile-view').evaluate((el) => el.clientWidth >= 100));
  await page.click('#mobile-settings');
  await page.click('[data-panel=sources]');
  await snap('compact-sources');
  await click('close-settings');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.keyboard.press('Control+k');
  await page.fill('#global-query', 'Example Instruments');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-action=contact]');
  await page.setViewportSize({ width: 1280, height: 800 });
  await click('draft');
  await page.fill('#draft-text', 'Original text');
  await page.click('#refinement summary');
  await page.fill('[name=instruction]', 'Shorten the note');
  await page.click('#refinement button[type=submit]');
  await page.waitForSelector('#suggestion:visible');
  assert.equal(await page.inputValue('#draft-text'), 'Original text');
  assert.deepEqual(revisions, [{ draft: 'Original text', instruction: 'Shorten the note' }]);
  await snap('suggestion');
  await click('reject');
  assert.equal(await page.inputValue('#draft-text'), 'Original text');
  await page.click('#refinement summary');
  await page.fill('[name=instruction]', 'Try again');
  await page.click('#refinement button[type=submit]');
  await click('accept');
  assert.equal(await page.inputValue('#draft-text'), 'Revised note.');
  await click('close-editor');
  await page.click('#settings-open');
  await page.click(first);
  await page.waitForSelector('#settings', { state: 'hidden' });
  await page.getByText('Resume draft', { exact: true }).click();
  assert.equal(await page.inputValue('#draft-text'), 'Revised note.');
  await click('close-editor');
  const { promise, resolve: complete } = Promise.withResolvers();
  nextGrantSearch = promise;
  await page.click('[data-view=discover]');
  await page.click('#mode-action');
  await page.getByText('Search a public source', { exact: true }).click();
  await page.selectOption('#sync-form select', 'grants');
  await page.fill('#sync-form input', 'weather');
  await page.click('#sync-form button');
  await page.waitForSelector('[data-health=grants] .badge:text("Checking")');
  await click('close-settings');
  await page.fill('#query', 'weather');
  await page.locator('#query').evaluate((el) => el.setSelectionRange(2, 5));
  complete({
    topics: [{ ...lead, id: 'weather-1', title: 'Weather telemetry systems' }],
    companies: [],
    warnings: [],
  });
  await page.waitForSelector('.result-title:text("Weather telemetry")');
  assert.deepEqual(
    await page
      .locator('#query')
      .evaluate((el) => [el === document.activeElement, el.selectionStart, el.selectionEnd]),
    [true, 2, 5],
  );
  assert.equal(await page.inputValue('#query'), 'weather');
  await click('reset');
  await page.selectOption('#source-filter', 'grants');
  assert.equal(await page.locator('.result-title').count(), 1);
  page.once('dialog', (dialog) => dialog.dismiss());
  await click('analyze');
  assert.equal(analyses.length, 0);
  page.once('dialog', (dialog) => dialog.accept());
  await click('analyze');
  await page.getByText('Verify the sensor scope before applying.', { exact: true }).waitFor();
  assert.deepEqual(analyses, ['Weather telemetry systems']);
  assert.deepEqual(errors, []);
  console.log(
    'Passed onboarding, automatic discovery, answers, decisions, contact, draft, sources and search',
  );
} finally {
  await browser?.close();
  server.close();
}

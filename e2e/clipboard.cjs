/**
 * End-to-end test of From the clipboard on the Start screen, with the clipboard
 * and the OpenAI API both played by this script: Mermaid code opens as a chart,
 * text goes to the notes (and is asked at once, with a key), a picture is read,
 * and an empty or refused clipboard leaves the Start screen open with a message.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/clipboard.cjs            # APP_URL and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
const { startWithSample } = require('./sample.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT = process.env.OUT_DIR || path.join(__dirname, '..', 'test-results');
fs.mkdirSync(OUT, { recursive: true });
const PICTURE = fs.readFileSync(path.join(__dirname, '..', 'media', 'screenshot.png')).toString('base64');

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
};
const same = (got, want, msg) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  check(ok, ok ? msg : `${msg}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};

const KEY = 'sk-proj-e2e-test-key-0000';
const MODEL = 'gpt-6.2-sol';

/** The response object the API sends at the start and at the end of an answer. */
function response(status, json) {
  return {
    id: 'resp_e2e',
    object: 'response',
    created_at: 1790000000,
    model: MODEL,
    status,
    error: null,
    incomplete_details: null,
    output:
      status === 'completed'
        ? [
            { type: 'reasoning', id: 'rs_e2e', summary: [] },
            { type: 'message', id: 'msg_e2e', role: 'assistant', status, content: [{ type: 'output_text', text: json, annotations: [] }] },
          ]
        : [],
    usage: status === 'completed' ? { input_tokens: 1300, output_tokens: 2500, total_tokens: 3800 } : null,
  };
}

/** The API's stream for an answer: the JSON in small text pieces, then the finished response. */
function answerStream(json) {
  let n = 0;
  const ev = [
    { type: 'response.created', sequence_number: n++, response: response('in_progress', '') },
    { type: 'response.in_progress', sequence_number: n++, response: response('in_progress', '') },
  ];
  for (let k = 0; k < json.length; k += 40) {
    ev.push({ type: 'response.output_text.delta', sequence_number: n++, item_id: 'msg_e2e', output_index: 1, content_index: 0, delta: json.slice(k, k + 40), logprobs: [] });
  }
  ev.push({ type: 'response.completed', sequence_number: n++, response: response('completed', json) });
  return ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
};


const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stored = async (page) => {
  // The chart is saved a moment after each change.
  await wait(700);
  return page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
};
/** Write's lines: two spaces a level, the text. */
const list = (page) =>
  page.evaluate(() => [...document.querySelectorAll('.write .wl')].map((l) => `${'  '.repeat(Number(l.dataset.depth))}${l.querySelector('.wl-text').value}`));

/** A clipboard as the browser offers one, answering from window.__clip: { text }, { png: base64 }, { uri }, { refuse: true } or {}. */
function clipStub() {
  window.__clip = {};
  window.__readEvents = [];
  const read = async () => {
    // The event being handled when read() starts: iPad Safari only reads inside the tap.
    window.__readEvents.push(window.event && window.event.type);
    const c = window.__clip || {};
    if (c.refuse) throw new DOMException('Not allowed', 'NotAllowedError');
    if (c.png) {
      const blob = new Blob([Uint8Array.from(atob(c.png), (ch) => ch.charCodeAt(0))], { type: 'image/png' });
      return [{ types: ['image/png'], getType: async () => blob }];
    }
    if (c.uri) {
      const blob = new Blob([c.uri], { type: 'text/uri-list' });
      return [{ types: ['text/uri-list'], getType: async () => blob }];
    }
    if (c.text !== undefined) {
      const blob = new Blob([c.text], { type: 'text/plain' });
      return [{ types: ['text/plain'], getType: async () => blob }];
    }
    return [];
  };
  Object.defineProperty(navigator, 'clipboard', { value: { read }, configurable: true });
}

const box = (id, text, row, x) => ({ id, text, row, x });
const link = (cause, effect, type = 'plain', label = '') => ({ cause, effect, type, label });
/** What the picture is read as: two pathways meeting in one box, and a drug beside a step. */
const PICTURE_ANSWER = {
  title: 'Calcium balance',
  boxes: [
    box('b1', 'Low Ca²⁺', 0, 0.5),
    box('b2', 'PTH release', 1, 0.4),
    box('b6', 'Cinacalcet', 1, 0.8),
    box('b3', 'Plasma Ca²⁺', 2, 0.5),
    box('b4', 'Calcitriol', 3, 0.5),
    box('b5', 'Kidney 1α-hydroxylase', 4, 0.5),
  ],
  connections: [
    link('b1', 'b2', 'stimulates'),
    link('b6', 'b2', 'inhibits'),
    link('b2', 'b3', 'stimulates', 'bone resorption'),
    link('b4', 'b3', 'stimulates', 'gut absorption'),
    link('b5', 'b4'),
  ],
  terms: [{ term: 'PTH release', stands_for: 'release of parathyroid hormone', other_names: [] }],
};

/** A draft answer from box texts and [cause, effect, type, label] connections. */
const draft = (title, texts, links, summary) => ({
  summary,
  terms: texts.map((t) => ({ term: t, stands_for: '', other_names: [] })),
  progression: [summary],
  title,
  boxes: texts.map((t, i) => ({ id: `b${i + 1}`, text: t })),
  connections: links.map(([c, e, type, label = '']) => ({ cause: `b${texts.indexOf(c) + 1}`, effect: `b${texts.indexOf(e) + 1}`, type, label })),
});
const FIRST = draft('Stress and cortisol', ['Stress', 'Cortisol'], [['Stress', 'Cortisol', 'stimulates']], 'Stress raises cortisol.');
const SECOND = draft(
  'Stress and cortisol',
  ['Acute stress', 'CRH', 'Cortisol', 'Immune response'],
  [
    ['Acute stress', 'CRH', 'stimulates'],
    ['CRH', 'Cortisol', 'stimulates'],
    ['Cortisol', 'Immune response', 'inhibits'],
    ['Cortisol', 'CRH', 'plain', 'feedback'],
  ],
  'Stress releases CRH, which leads to cortisol; cortisol feeds back on CRH and suppresses the immune response.',
);

const MERMAID = 'flowchart TD\n  A[Stress] --> B[Cortisol]\n  B --> C[Immune response]';
const NOTES = 'Stress raises cortisol. Cortisol suppresses the immune response.';

(async () => {
  const samples = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'samples.ts')).href);
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false, deviceScaleFactor: 2 });
  await context.addInitScript(clipStub);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  const sent = [];
  const named = (name) => sent.filter((s) => s.body.text?.format?.name === name);
  let slowFirst = false;
  await page.route('https://api.openai.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(req.postData() || '{}');
    sent.push({ body });
    const ok = (json) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(json)) }).catch(() => {});
    const format = body.text?.format?.name;
    if (format === 'chart_name') return ok({ title: '' });
    if (format === 'text_formatting') return ok({ items: [] });
    if (format === 'flowchart_picture') {
      await wait(600);
      return ok(PICTURE_ANSWER);
    }
    const slow = slowFirst && format === 'flowchart_draft';
    if (slow) slowFirst = false;
    await wait(slow ? 4000 : 300);
    return ok(format === 'flowchart_check' ? samples.checkOf(FIRST) : FIRST);
  });

  await page.goto(URL);
  await startWithSample(page, { 'chartdesign.openai.key': KEY, 'chartdesign.tab': 'write' });
  const before = await list(page);
  const dialog = page.getByRole('dialog', { name: 'New chart' });
  const openChooser = async () => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: /New chart/ }).click();
    await dialog.waitFor();
  };
  const tile = () => dialog.getByRole('button', { name: /^From the clipboard/ });
  const tap = async (clip) => {
    await page.evaluate((c) => (window.__clip = c), clip);
    await openChooser();
    await tile().click();
  };
  const note = () => dialog.locator('.start-note');

  /* ---- the tile ---- */
  await openChooser();
  const names = await dialog.locator('.preset .preset-name').allTextContents();
  const at = names.indexOf('From the clipboard');
  check(at === names.indexOf('From a picture') + 1, `the Start screen has From the clipboard after From a picture (${names.slice(0, 7).join(', ')})`);
  const b = await tile().boundingBox();
  check(!!b && b.height >= 44 && b.width >= 44, 'and it is at least 44 px for a finger');
  check((await tile().innerText()).includes('Copy text or a picture anywhere, then tap here.'), 'with its line of use');
  await dialog.getByRole('button', { name: 'Close' }).click();

  /* ---- an empty clipboard, a refused read ---- */
  const unchanged = JSON.stringify(await stored(page));
  await tap({});
  await note().waitFor();
  check((await note().innerText()).includes('The clipboard is empty'), `an empty clipboard says so (${await note().innerText()})`);
  check(await dialog.isVisible(), 'the Start screen stays open');
  await tile().click();
  await wait(300);
  check((await note().innerText()).includes('The clipboard is empty'), 'a second tap says it again');
  await page.evaluate(() => (window.__clip = { refuse: true }));
  await tile().click();
  await page.waitForFunction(() => /could not be read/.test(document.querySelector('.start-note')?.textContent ?? ''));
  check(
    (await note().innerText()).includes('If the iPad shows Paste, tap it. Or paste into From notes or Paste Mermaid code; for a picture, use From a picture.'),
    `a refused read says what to do (${await note().innerText()})`,
  );
  same(await page.evaluate(() => window.__readEvents), ['click', 'click', 'click'], 'each read started inside the tap itself');
  check(await dialog.isVisible(), 'the Start screen stays open');
  check(JSON.stringify(await stored(page)) === unchanged, 'the stored chart is unchanged');
  check(sent.length === 0, 'nothing was sent');
  // Something the page can't use (a photo copied from a web page arrives as its address only).
  await page.evaluate(() => (window.__clip = { uri: 'https://example.com/photo.jpg' }));
  await tile().click();
  await page.waitForFunction(() => /Safari only passes pictures/.test(document.querySelector('.start-note')?.textContent ?? ''));
  check((await note().innerText()).includes('For a photo, tap From a picture and choose it there.'), `an address alone says what to do (${await note().innerText()})`);
  check(await dialog.isVisible(), 'the Start screen stays open');
  check(JSON.stringify(await stored(page)) === unchanged, 'the stored chart is unchanged');
  check(sent.length === 0, 'and nothing was sent');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await openChooser();
  check((await note().count()) === 0, 'the message is gone when the Start screen opens again');
  await dialog.getByRole('button', { name: 'Close' }).click();

  /* ---- Mermaid code ---- */
  await tap({ text: MERMAID });
  await dialog.waitFor({ state: 'detached' });
  check((await page.locator('.chart-svg [data-box]').count()) === 3, 'Mermaid code on the clipboard opens as a chart with its 3 boxes');
  check(sent.length === 0, 'and no request reached the API');
  check((await page.locator('.toast').innerText()).includes('The Mermaid code from the clipboard opened'), 'the notice says it opened');
  await page.getByRole('button', { name: 'Undo' }).click();
  same(await list(page), before, 'Undo brings back the chart before');

  /* ---- text, with a key ---- */
  await tap({ text: NOTES });
  await dialog.waitFor({ state: 'detached' });
  const result = page.getByRole('status', { name: 'What the AI did' });
  await result.waitFor({ timeout: 15000 });
  same(await list(page), ['Stress', '  Cortisol'], 'text on the clipboard: the chart is the answer');
  check(named('flowchart_draft').length === 1 && String(named('flowchart_draft')[0].body.input).includes(NOTES), 'one notes request was sent, with the text');
  check((await stored(page)).notes === NOTES, 'and the chart’s notes are the text');
  // The Ask is one step, the new chart another.
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await page.getByRole('button', { name: 'Undo' }).first().click();
  same(await list(page), before, 'Undo twice brings back the chart before');

  /* ---- a picture ---- */
  await tap({ png: PICTURE });
  await page.getByText('Reading the picture…').waitFor();
  check(true, 'a picture on the clipboard: it says it is reading the picture');
  await page.locator('.picture-status').waitFor({ state: 'detached', timeout: 15000 });
  check((await page.locator('.chart-svg [data-box]').count()) === 6, 'and makes the chart from the answer');
  check(named('flowchart_picture').length === 1, 'with one picture request');
  await page.getByRole('button', { name: 'Undo' }).first().click();
  same(await list(page), before, 'Undo brings back the chart before');

  /* ---- text while an Ask is running ---- */
  slowFirst = true;
  const draftsBefore = named('flowchart_draft').length;
  await openChooser();
  await dialog.getByRole('button', { name: /^Blank/ }).click();
  const notes = page.getByRole('region', { name: 'Ask AI' }).getByLabel('Notes for the AI to read');
  await notes.fill('Old notes about insulin.');
  await page.getByRole('region', { name: 'Ask AI' }).getByRole('button', { name: 'Ask', exact: true }).click();
  await wait(500);
  const NEW = 'Newer notes about glucagon raising blood sugar.';
  await tap({ text: NEW });
  await dialog.waitFor({ state: 'detached' });
  const deadline = Date.now() + 9000;
  while (named('flowchart_draft').length < draftsBefore + 2 && Date.now() < deadline) await wait(100);
  const drafts = named('flowchart_draft');
  check(drafts.length === draftsBefore + 2, `a second notes request was sent (${drafts.length - draftsBefore} new)`);
  check(String(drafts[drafts.length - 1]?.body.input).includes(NEW), 'with the new text');
  await result.waitFor({ timeout: 15000 });
  check((await stored(page)).notes === NEW, 'and the chart is the new one');

  /* ---- text, without a key ---- */
  await page.evaluate(() => localStorage.removeItem('chartdesign.openai.key'));
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  const requests = sent.length;
  await tap({ text: NOTES });
  await page.getByRole('dialog', { name: 'AI settings' }).waitFor();
  check(true, 'without a key, text opens the AI settings');
  check((await stored(page)).notes === NOTES, 'and the chart’s notes are the text');
  check(sent.length === requests, 'with no request');
  await page.screenshot({ path: path.join(OUT, 'clipboard-nokey.png') });

  check(errors.length === 0, errors.length ? `console errors: ${errors.join(' | ')}` : 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * End-to-end test of Prepare and of the notation check, with the OpenAI API
 * played by this script: requests to api.openai.com are answered with the
 * saved drafts and checks in src/ai/samples.ts (the draft, the check and the
 * notation request told apart by their answer format), streamed the way the
 * API streams them. No key or credit is needed, and nothing leaves the machine.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/prepare.cjs            # APP_URL and OUT_DIR can be overridden
 *
 * Node 22.18 or later reads the TypeScript samples directly.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT = process.env.OUT_DIR || path.join(__dirname, '..', 'test-results');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
};

const KEY = 'sk-proj-e2e-test-key-0000';
const BAD_KEY = 'sk-proj-e2e-wrong-key-9999';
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

const same = (got, want, msg) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  check(ok, ok ? msg : `${msg}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};
/** The list's items as lines: two spaces a level, the text, the label in brackets. */
const list = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.list .li')].map((li) => {
      const row = li.querySelector('.li-row:not(.link)');
      const label = row.querySelector('.li-label');
      return `${'  '.repeat(Number(li.style.getPropertyValue('--d')))}${row.querySelector('.li-text').value}${label && label.value ? ` (${label.value})` : ''}`;
    }),
  );
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
const menu = async (page, name) => {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: new RegExp(name) }).click();
};
/** A new, empty chart: New chart offers the presets, with the blank one first. */
const newChart = async (page) => {
  await menu(page, 'New chart');
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).click();
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** What the notation check is answered with. */
const NOTATION = { 'H1 receptor': 'H₁ receptor', 'H2 receptor blocker': 'H₂ receptor blocker', 'Ca2+': 'Ca²⁺', CO2: 'CO₂' };

(async () => {
  const samples = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'samples.ts')).href);
  const { FIXTURES } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'fixtures.ts')).href);
  const HPA = FIXTURES.find((f) => f.id === 'hpa').paragraph;
  // The stress paragraph's draft gets one sign wrong, and its check puts it right.
  const FIX = 'Cortisol suppresses the immune response, so that arrow now inhibits (⊖).';
  const wrongSign = {
    ...samples.DRAFTS.hpa,
    connections: samples.DRAFTS.hpa.connections.map((c) => (c.cause === 'b5' && c.effect === 'b7' ? { ...c, type: 'stimulates' } : c)),
  };
  // A list typed by hand, read back by Prepare.
  const small = {
    summary: 'Stress raises cortisol.',
    terms: [{ term: 'Stress', stands_for: '', other_names: [] }, { term: 'Cortisol', stands_for: 'the main stress hormone', other_names: ['hydrocortisone'] }],
    progression: ['Stress raises cortisol.'],
    title: 'Stress and cortisol, short',
    boxes: [{ id: 'b1', text: 'Stress' }, { id: 'b2', text: 'Cortisol' }],
    connections: [{ cause: 'b1', effect: 'b2', type: 'stimulates', label: '' }],
  };
  const answerFor = (input, format) => {
    const check = format === 'flowchart_check';
    if (input.includes(HPA.slice(0, 60))) return check ? { ...samples.CHECKS.hpa, fixes: [FIX], notes: [samples.HPA_NOTE] } : wrongSign;
    if (input.includes('Stress → Cortisol')) return check ? samples.checkOf(small) : small;
    return undefined;
  };

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  const sent = [];
  const named = (name) => sent.filter((s) => s.body.text?.format?.name === name);
  await page.route('https://api.openai.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(req.postData() || '{}');
    const headers = req.headers();
    sent.push({ url: req.url(), headers, body });
    const ok = (json) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(json)) });
    if ((headers.authorization || '').includes(BAD_KEY)) {
      // OpenAI answers a wrong key with a 401 that has no CORS header, so a
      // browser cannot read it and the request fails as if the connection had.
      // (Playwright would make a fulfilled 401 readable, so fail it here.)
      return route.abort('failed');
    }
    const input = String(body.input ?? '');
    if (body.text?.format?.name === 'chart_name') {
      const title = input.includes('Histamine') ? 'Histamine and itch' : input.includes('Stress') ? 'Stress and cortisol' : '';
      return ok({ title });
    }
    if (body.text?.format?.name === 'text_formatting') {
      const items = [...input.matchAll(/^(\d+)\. (.*)$/gm)].filter((m) => NOTATION[m[2]]).map((m) => ({ n: Number(m[1]), formatted: NOTATION[m[2]] }));
      return ok({ items });
    }
    if (input.includes('Slow notes')) {
      await wait(4000);
      return ok({}).catch(() => {});
    }
    const answer = answerFor(input, body.text?.format?.name);
    if (!answer) return route.fulfill({ status: 500, headers: CORS, body: 'no answer for this text' });
    await wait(input.includes('Take your time') ? 1500 : 400);
    return ok(answer);
  });

  await page.goto(URL);
  // A key saved by the Claude version of the app.
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('chartdesign.ai.key', 'sk-ant-api03-old-key');
  });
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  const boxes = () => page.locator('.chart-svg [data-box]').count();
  const prepareTop = page.locator('.topbar button.prepare');
  const notes = page.getByLabel('Notes for Prepare to read');
  const dialog = page.getByRole('dialog', { name: 'AI settings' });

  /* ---- the notes, and the key ---- */
  check((await page.evaluate(() => localStorage.getItem('chartdesign.ai.key'))) === null, 'an old Anthropic key is removed, not used');
  check(await page.locator('.notes-fold').isVisible(), 'a chart with a list shows its notes folded to one line');
  await newChart(page);
  check(await notes.isVisible(), 'a new chart opens with its notes open');
  check(await page.locator('.notes-box button.primary').isDisabled(), 'Prepare in the notes waits for something to read');
  await prepareTop.click();
  check((await page.locator('.toast').innerText()).includes('Write or paste your notes first'), 'Prepare with nothing to read says to write notes first');
  check(await notes.evaluate((el) => el === document.activeElement), 'and puts the cursor in the notes');
  await page.getByRole('tab', { name: 'Terms' }).click();
  await prepareTop.click();
  check(await notes.evaluate((el) => el === document.activeElement), 'from another tab too');
  check(sent.length === 0, 'nothing is sent');

  await notes.fill(HPA);
  check((await stored(page).then(() => wait(400)).then(() => stored(page))).notes === HPA, 'the notes are kept with the chart');
  await prepareTop.click();
  check(await dialog.isVisible(), 'Prepare without a key opens the AI settings');
  check(await page.getByLabel('OpenAI API key').evaluate((el) => el === document.activeElement), 'with the cursor in the key field');
  await page.getByLabel('OpenAI API key').fill('sk-ant-api03-something');
  check((await dialog.locator('.error').innerText()).includes('This is an Anthropic (Claude) key'), 'an Anthropic key is pointed out');
  await page.getByLabel('OpenAI API key').fill(KEY);
  check((await dialog.locator('.error').count()) === 0, 'an OpenAI key gets no warning');
  await page.getByRole('button', { name: 'Save key' }).click();
  check((await dialog.count()) === 0, 'saving the key closes the settings');
  check((await page.evaluate(() => localStorage.getItem('chartdesign.openai.key'))) === KEY, 'the key is kept in this browser');
  check(sent.length === 0, 'still nothing is sent');

  /* ---- Prepare makes the list, the name and the terms ---- */
  await prepareTop.click();
  check(await page.getByText('Reading your notes…').isVisible(), 'Prepare says it is reading the notes');
  check(await prepareTop.isDisabled(), 'and cannot be started twice');
  await page.getByText('Checking it against your notes…').waitFor();
  check(true, 'then that it is checking the list against them');
  const result = page.getByRole('status', { name: 'What Prepare made' });
  await result.waitFor();
  const head = await result.locator('.ai-result-head').innerText();
  check(/Made “Stress and cortisol”: 7 boxes, 8 arrows, 10 terms\./.test(head), `the result says what was made (${head.replace(/\n/g, ' ')})`);
  check((await boxes()) === 7, 'the chart shows 7 boxes');
  check((await page.locator('.chart-name').inputValue()) === 'Stress and cortisol', 'the chart has the answer’s name');
  const made = await list(page);
  check(made[0] === 'Stress' && made[1] === '  Hypothalamus' && made.includes('          Immune response'), `the list is made, level under level (${made.slice(0, 3).join(' | ')})`);
  check(made.includes('    Anterior pituitary (CRH)'), 'with the labels on the arrows');
  check(await page.locator('.notes-fold').isVisible(), 'the notes fold away once there is a list');
  check((await page.locator('.notes-first').innerText()).startsWith('Stress activates the hypothalamus'), 'showing how they begin');
  same(named('flowchart_draft').length + named('flowchart_check').length, 2, 'two requests were sent: the draft and its check');
  check(String(sent[0].body.input).includes(HPA.slice(0, 80)), 'the notes were sent');
  check(String(sent[0].body.input).includes('<existing_terms>\n(none yet)'), 'no old terms were handed on');
  check(String(sent[0].body.instructions).includes('H₁'), 'the AI is told how to write notation');
  await result.getByText('Put right by the check').click();
  check((await result.locator('.ai-fixes').innerText()).includes(FIX), 'what the check put right is listed');
  check((await result.locator('.ai-meta').innerText()).includes('about $0.06'), 'and what it cost');

  // A medical note is applied only when asked.
  const note = result.locator('.ai-note').first();
  check(await note.isVisible(), 'a medical note is shown');
  await note.getByRole('button', { name: 'Apply' }).click();
  check((await note.innerText()).includes('Applied.'), 'applying it changes the chart');
  const withNote = await boxes();
  await note.getByRole('button', { name: 'Undo' }).click();
  check((await boxes()) === 7 && withNote !== 7, 'and undoing it puts the chart back');

  // The terms are the answer's.
  await page.getByRole('tab', { name: 'Terms' }).click();
  check((await page.getByLabel('What “ACTH” stands for').inputValue()) === 'Adrenocorticotropic hormone', 'the Terms tab has the terms, with what they stand for (capitalized)');
  await page.getByRole('tab', { name: 'List' }).click();

  // Undo brings the empty chart back, with the notes.
  await result.getByRole('button', { name: 'Undo' }).click();
  same(await list(page), [''], 'Undo in the result takes the list away again');
  check((await notes.inputValue()) === HPA, 'the notes stay');
  await page.keyboard.press('Control+Shift+Z');
  check((await boxes()) === 7, 'Redo brings the list back');

  /* ---- Prepare again: made from the chart and the notes, the old terms kept ---- */
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check((await page.locator('.notes-first').innerText()).startsWith('Stress activates'), 'the notes are still there after a reload');
  await page.getByRole('tab', { name: 'Terms' }).click();
  await page.getByLabel('New term').fill('Zebra');
  await page.keyboard.press('Enter');
  const zebra = page.getByLabel('Rename the term “Zebra”');
  check((await zebra.count()) === 1, 'a term added by hand is in the Terms tab');
  const again = sent.length;
  await prepareTop.click();
  check((await page.getByRole('tab', { name: 'List' }).getAttribute('aria-selected')) === 'true', 'Prepare shows the List tab');
  await result.waitFor();
  await page.getByRole('tab', { name: 'Terms' }).click();
  check(/<current_chart>\n[^<]*Stress →/.test(String(sent[again].body.input)), 'the chart is sent with the notes, as lines');
  check(String(sent[again].body.input).includes('\n- Zebra\n'), 'and its terms are handed on');
  check((await zebra.count()) === 1 && (await page.getByLabel('Rename the term “ACTH”').count()) === 1, 'after Prepare the old term stays, and the answer’s terms are there');
  await page.getByRole('tab', { name: 'List' }).click();
  await result.getByRole('button', { name: 'Close' }).click();
  check((await result.count()) === 0, 'the result can be put away');

  /* ---- with no notes, Prepare reads the list ---- */
  await newChart(page);
  await page.locator('.li-text').first().click();
  await page.keyboard.type('Stress');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cortisol');
  await page.keyboard.press('Tab');
  same(await list(page), ['Stress', '  Cortisol'], 'a list typed by hand');
  const before = sent.length;
  await prepareTop.click();
  check(await page.getByText('Reading the list…').isVisible(), 'with no notes, Prepare reads the list');
  await result.waitFor();
  check(String(sent[before].body.input).includes('Stress → Cortisol'), 'the list was sent, as lines');
  check((await result.locator('.ai-result-head').innerText()).includes('Made “Stress and cortisol, short”: 2 boxes, 1 arrow, 2 terms.'), 'and the chart is set up from the answer');
  await result.getByRole('button', { name: 'Close' }).click();

  /* ---- stopping, and a key that does not work ---- */
  await newChart(page);
  await notes.fill('Slow notes about something.');
  await page.locator('.notes-box button.primary').click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await page.locator('.ai-status').waitFor({ state: 'detached' });
  same(await list(page), [''], 'Stop leaves the chart as it was');
  check(await prepareTop.isEnabled(), 'and Prepare can be used again');

  // A chart started while Prepare is still reading is not the one its answer is for.
  await notes.fill(`Take your time. ${HPA}`);
  await prepareTop.click();
  await page.getByText('Reading your notes…').waitFor();
  await menu(page, 'New chart');
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Cycle/ }).click();
  same(await list(page), ['Step 1', '  Step 2', '    Step 3', '      Step 4'], 'a new chart can be started while Prepare is reading');
  await page.locator('.ai-status').waitFor({ state: 'detached' });
  check(await prepareTop.isEnabled(), 'that stops Prepare');
  await wait(4500);
  same(await list(page), ['Step 1', '  Step 2', '    Step 3', '      Step 4'], 'and its answer does not replace the new chart');
  check((await page.locator('.chart-name').inputValue()) === 'Untitled flowchart' && (await result.count()) === 0, 'which keeps its name, with no result shown');
  await newChart(page);

  await menu(page, 'AI settings');
  check((await dialog.locator('.ai-key-line').innerText()).includes('…0000'), 'the AI settings show the saved key, shortened');
  await dialog.getByRole('button', { name: 'Change' }).click();
  await page.getByLabel('OpenAI API key').fill(BAD_KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await notes.fill(HPA);
  await prepareTop.click();
  const failed = page.locator('.ai-status.failed');
  await failed.waitFor({ timeout: 20000 });
  check((await failed.innerText()).includes('OpenAI'), `a request that fails says why (${(await failed.innerText()).slice(0, 70).replace(/\n/g, ' ')}…)`);
  same(await list(page), [''], 'and leaves the chart as it was');
  await failed.getByRole('button', { name: 'AI settings' }).click();
  await dialog.getByRole('button', { name: 'Change' }).click();
  await page.getByLabel('OpenAI API key').fill(KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await failed.getByRole('button', { name: 'Try again' }).click();
  await result.waitFor();
  check((await boxes()) === 7, 'with the right key again, Try again makes the chart');
  await result.getByRole('button', { name: 'Close' }).click();

  /* ---- notation typed by hand ---- */
  check(named('text_formatting').length === 0, 'the texts the AI wrote are not sent for a notation check');
  await newChart(page);
  await page.locator('.li-text').first().click();
  await page.keyboard.type('Histamine');
  await page.keyboard.press('Enter');
  await page.keyboard.type('H1 receptor');
  await page.keyboard.press('Tab');
  await page.locator('input.li-label').first().click();
  await page.keyboard.type('Ca2+');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Itch');
  await page.waitForFunction(() => [...document.querySelectorAll('.li-text')].some((t) => t.value === 'H₁ receptor'), null, { timeout: 8000 });
  same(await list(page), ['Histamine', '  H₁ receptor (Ca²⁺)', '  Itch'], 'a moment after typing, H1 and Ca2+ are written as notation');
  const asked = named('text_formatting');
  check(asked.length === 1 && /1\. H1 receptor\n2\. Ca2\+/.test(String(asked[0].body.input)), 'one small request asked about the two texts with notation, not the plain ones');
  check(asked[0].body.reasoning?.effort === 'low', 'a quick one');
  const toast = page.locator('.toast');
  check((await toast.innerText()).includes('H1 receptor → H₁ receptor'), 'a notice says what changed');
  check(await page.evaluate(() => document.activeElement?.value === 'Itch'), 'the cursor stays where it was');
  const chartName = page.locator('.chart-name');
  await page.waitForFunction(() => document.querySelector('.chart-name').value === 'Histamine and itch', null, { timeout: 8000 });
  check(true, 'a chart with boxes of its own is named by the AI after what it shows');
  check(named('chart_name').length === 1 && String(named('chart_name')[0].body.input).includes('Histamine'), 'in one small request with the chart as lines');
  check(named('chart_name')[0].body.reasoning?.effort === 'low', 'a quick one too');
  await toast.getByRole('button', { name: 'Undo' }).click();
  same(await list(page), ['Histamine', '  H1 receptor (Ca2+)', '  Itch'], 'Undo in the notice puts the texts back as typed');
  await wait(4000);
  same(await list(page), ['Histamine', '  H1 receptor (Ca2+)', '  Itch'], 'and they are left alone after that');
  check(named('text_formatting').length === 1, 'without asking again');

  // A chart that comes back by Undo is the one that was left: its texts are not looked at again.
  await newChart(page);
  same(await list(page), [''], 'a new chart');
  await page.locator('.chart-svg').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Undo' }).click();
  same(await list(page), ['Histamine', '  H1 receptor (Ca2+)', '  Itch'], 'Undo brings the chart from before back');
  await wait(4000);
  same(await list(page), ['Histamine', '  H1 receptor (Ca2+)', '  Itch'], 'with its texts as they were left, not changed again');

  // The field with the cursor: its notation is written a little later, and the cursor stays in its place.
  await page.locator('.li-text').last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('H2 receptor blocker');
  for (let k = 0; k < 8; k++) await page.keyboard.press('ArrowLeft');
  const caret = () => page.evaluate(() => [document.activeElement.value, document.activeElement.selectionStart, document.activeElement.selectionEnd]);
  same(await caret(), ['H2 receptor blocker', 11, 11], 'the cursor is put in the middle of a text just typed');
  await wait(4000);
  same(await caret(), ['H2 receptor blocker', 11, 11], 'while the cursor is in it, the text is left alone at first');
  await page.waitForFunction(() => document.activeElement?.value === 'H₂ receptor blocker', null, { timeout: 9000 });
  same(await caret(), ['H₂ receptor blocker', 11, 11], 'then its notation is written, and the cursor stays where it was');
  await page.keyboard.type('s');
  same((await caret())[0], 'H₂ receptors blocker', 'so that typing goes on in the same place');

  // Switched off, nothing is sent.
  const askedSoFar = named('text_formatting').length;
  await menu(page, 'AI settings');
  await dialog.getByRole('checkbox', { name: /Fix notation/ }).uncheck();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('.li-text').last().click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('CO2');
  await page.keyboard.press('Enter');
  await wait(4000);
  check(named('text_formatting').length === askedSoFar && (await list(page)).includes('  CO2'), 'with the notation check switched off, nothing is sent or changed');
  await menu(page, 'AI settings');
  await dialog.getByRole('checkbox', { name: /Fix notation/ }).check();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.li-text')].some((t) => t.value === 'CO₂'), null, { timeout: 12000 });
  check(true, 'switched on again, what was typed meanwhile is checked');

  /* ---- the chart's name, and the file names ---- */
  const asksForName = () => named('chart_name').length;
  let nameAsks = asksForName();
  await wait(3500);
  check(asksForName() === nameAsks, 'a chart is named once, not again as it changes');

  await newChart(page);
  await page.locator('.li-text').first().click();
  await page.keyboard.type('Stress');
  await wait(3500);
  check(asksForName() === nameAsks && (await chartName.inputValue()) === 'Untitled flowchart', 'a chart of one box is not named yet');
  await page.getByRole('button', { name: 'Save' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /Mermaid code \(\.mmd\)/ }).click();
  same((await download).suggestedFilename(), 'Stress-and-cortisol.mmd', 'Save names it first, and the file takes the name');
  check((await chartName.inputValue()) === 'Stress and cortisol', 'the name is shown at the top');
  const png = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('menuitem', { name: /PNG/ }).click();
  same((await png).suggestedFilename(), 'Stress-and-cortisol.png', 'every format gets the same name');
  nameAsks = asksForName();

  await newChart(page);
  await chartName.fill('My own name');
  await page.locator('.li-text').first().click();
  await page.keyboard.type('Stress');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cortisol');
  await wait(3800);
  check(asksForName() === nameAsks && (await chartName.inputValue()) === 'My own name', 'a name typed by the user is kept, and nothing is asked');

  await menu(page, 'AI settings');
  await dialog.getByRole('checkbox', { name: /Name my charts/ }).uncheck();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await newChart(page);
  await page.locator('.li-text').first().click();
  await page.keyboard.type('Stress');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cortisol');
  await wait(3800);
  const mmd = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('menuitem', { name: /Mermaid code \(\.mmd\)/ }).click();
  same((await mmd).suggestedFilename(), 'Untitled-flowchart.mmd', 'with naming switched off, nothing is asked and the file keeps the chart’s name');
  check(asksForName() === nameAsks, 'and no request was sent');

  await page.screenshot({ path: path.join(OUT, 'prepare.png') });
  check(errors.length === 0, `no errors in the console${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

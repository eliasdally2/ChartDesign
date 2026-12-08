/**
 * End-to-end test of the check at Save: choosing a format opens a panel with
 * the changes the checks offer (the writing check's, at once, and the AI's
 * notation corrections, when they come), each to accept or skip, then Save or
 * Back to editing. The OpenAI API is played by this script, as in e2e/ask.cjs:
 * no key or credit is needed, and nothing leaves the machine.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/savecheck.cjs      # APP_URL and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
const { SAMPLE, startWithSample } = require('./sample.cjs');
const fs = require('node:fs');
const path = require('node:path');

const URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT = process.env.OUT_DIR || path.join(__dirname, '..', 'test-results');
fs.mkdirSync(OUT, { recursive: true });
const WRITE_TAB = { 'chartdesign.tab': 'write' };

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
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
    usage: status === 'completed' ? { input_tokens: 300, output_tokens: 100, total_tokens: 400 } : null,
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

/** What the AI corrects: only the receptor; "Ca2+ influx" it leaves alone here. */
const NOTATION = { 'H1 receptor': 'H₁ receptor' };

/** The sample chart with three more boxes: one with notation to correct, one the AI leaves, one misspelt. */
const CHART = {
  ...SAMPLE,
  rows: [
    ...SAMPLE.rows,
    {
      id: 'r5',
      boxes: [
        { id: 'n6', text: 'H1 receptor', style: {} },
        { id: 'n7', text: 'Ca2+ influx', style: {} },
        { id: 'n8', text: 'Glucagnon release', style: {} },
      ],
    },
  ],
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
const textOf = (c, id) => c.rows.flatMap((r) => r.boxes).find((b) => b.id === id)?.text;
/** The box's text as saved, a moment after a change. */
const boxText = async (page, id) => {
  await wait(700);
  return textOf(await stored(page), id);
};
/** At least 44 px high and wide, for a finger. */
const big = async (loc) => {
  const b = await loc.boundingBox();
  return !!b && b.height >= 44 && b.width >= 44;
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  const sent = [];
  const named = (name) => sent.filter((s) => s.body.text?.format?.name === name);
  /** While set, the notation answer waits for it. */
  let hold = null;
  let fail = false;
  await page.route('https://api.openai.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(req.postData() || '{}');
    sent.push({ body });
    const ok = (json) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(json)) });
    const format = body.text?.format?.name;
    if (format === 'chart_name') return ok({ title: '' });
    if (format === 'text_formatting') {
      if (hold) await hold;
      if (fail)
        return route.fulfill({
          status: 500,
          headers: { ...CORS, 'content-type': 'application/json' },
          body: JSON.stringify({ error: { message: 'The server had an error', type: 'server_error' } }),
        });
      const input = String(body.input ?? '');
      const items = [...input.matchAll(/^(\d+)\. (.*)$/gm)].filter((m) => NOTATION[m[2]]).map((m) => ({ n: Number(m[1]), formatted: NOTATION[m[2]] }));
      return ok({ items });
    }
    return route.fulfill({ status: 400, headers: CORS, body: '{}' });
  });

  const panel = page.getByRole('dialog', { name: 'Before saving as PNG' });
  const row = (text) => panel.locator('.change-row', { hasText: text });
  const savePng = panel.getByRole('button', { name: 'Save PNG' });
  const back = panel.getByRole('button', { name: 'Back to editing' });
  const checking = panel.getByText('Checking notation…');
  const openSave = async (label = /^PNG/) => {
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('menuitem', { name: label }).click();
  };
  /** True when a download starts within the time. */
  const downloads = (ms = 1500) =>
    page.waitForEvent('download', { timeout: ms }).then(
      () => true,
      () => false,
    );
  const undo = () => page.getByRole('button', { name: 'Undo' }).click();
  const menu = async (name) => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: new RegExp(name) }).click();
  };

  await page.goto(URL);
  let release;
  hold = new Promise((r) => (release = r));
  await startWithSample(page, { 'chartdesign.openai.key': KEY, ...WRITE_TAB }, CHART);

  /* ---- 1. the panel opens, with the writing check's change at once ---- */
  await openSave();
  await panel.waitFor({ timeout: 5000 }).catch(() => {});
  check(await panel.isVisible(), 'Save → PNG opens "Before saving as PNG"');
  check((await row('Glucagnon').count()) === 1, 'it shows the misspelling at once');
  check(await checking.isVisible(), 'and "Checking notation…" while the AI answers');
  check((await savePng.count()) === 1 && (await savePng.isEnabled()), 'Save PNG can be pressed while checking');

  /* ---- 2. the notation answer ---- */
  release();
  hold = null;
  await row('H₁ receptor').waitFor({ timeout: 10000 }).catch(() => {});
  check((await row('H₁ receptor').count()) === 1, 'once the answer comes, the H₁ receptor row appears');
  check((await row('Ca2+').count()) === 0, 'and nothing is offered for Ca2+ influx');
  check(!(await checking.isVisible()), 'and "Checking notation…" is gone');
  check(named('text_formatting').length === 1, `one notation request (${named('text_formatting').length})`);
  await page.screenshot({ path: path.join(OUT, 'savecheck-panel.png') });

  /* ---- 3. Accept one ---- */
  await row('H₁ receptor').getByRole('button', { name: 'Accept', exact: true }).click();
  check((await boxText(page, 'n6')) === 'H₁ receptor', 'Accept changes the box on the chart');
  check((await row('H₁ receptor').count()) === 0, 'and takes the row away');
  check((await page.locator('.chart-svg [data-box] text', { hasText: 'H₁ receptor' }).count()) === 1, 'the chart behind the panel shows it');
  await back.click();
  await undo();
  check((await boxText(page, 'n6')) === 'H1 receptor', 'one Undo, after closing, brings H1 receptor back');

  /* ---- 3b. the same changes in ⋯ → Check the writing ---- */
  const asked = named('text_formatting').length;
  await menu('Check the writing');
  const view = page.locator('.writing-panel');
  await view.locator('.change-row', { hasText: 'H₁ receptor' }).waitFor({ timeout: 5000 }).catch(() => {});
  check((await view.locator('.change-row', { hasText: 'H₁ receptor' }).count()) === 1, '⋯ → Check the writing offers the H₁ receptor change too');
  check((await view.locator('.change-row', { hasText: 'Glucagnon' }).count()) === 1, 'and the misspelling');
  check(named('text_formatting').length === asked, `without a second request (${named('text_formatting').length})`);
  await page.screenshot({ path: path.join(OUT, 'savecheck-writing.png') });

  // Typing on the chart while the writing view is open sends nothing until the edit is finished.
  const ca = page.locator('.chart-svg [data-box="n7"]');
  await ca.click();
  await ca.click();
  const editor = page.getByLabel('Box text');
  await editor.waitFor();
  await editor.press('End');
  const typing = named('text_formatting').length;
  await page.keyboard.type(' and CO2 retention', { delay: 40 });
  await wait(1500);
  check(named('text_formatting').length === typing, `typing on the chart with the writing view open sends no notation request (${named('text_formatting').length - typing})`);
  await editor.press('Escape');
  await wait(1500);
  check(named('text_formatting').length === typing + 1, `once the edit is finished, one request asks about the new text (${named('text_formatting').length - typing})`);
  await undo();
  check((await boxText(page, 'n7')) === 'Ca2+ influx', 'Undo takes the typing back');

  /* ---- 4. Skip ---- */
  await openSave();
  await row('H₁ receptor').waitFor({ timeout: 5000 }).catch(() => {});
  check((await row('H₁ receptor').count()) === 1, 'opened again, the H₁ row is there at once (the answer is kept)');
  await row('Glucagnon').getByRole('button', { name: 'Skip' }).click();
  check((await row('Glucagnon').count()) === 0, 'Skip takes the row away');
  check((await boxText(page, 'n8')) === 'Glucagnon release', 'and leaves the text as it is');
  await back.click();
  await openSave();
  await row('H₁ receptor').waitFor({ timeout: 5000 }).catch(() => {});
  check((await row('Glucagnon').count()) === 0, 'saving again does not offer it');
  await back.click();
  await menu('Check the writing');
  const writing = page.locator('.writing-panel');
  await writing.waitFor();
  check(!(await writing.innerText()).includes('Glucagnon'), 'nor does Check the writing');
  check(await big(writing.getByRole('button', { name: /Check ignored again/ })), 'Check ignored again is at least 44 px for a finger');
  await writing.getByRole('button', { name: /Check ignored again/ }).click();
  check((await writing.innerText()).includes('Glucagnon'), 'until "Check ignored again" offers it again');

  /* ---- 5. Accept all, and the size of each button ---- */
  await openSave();
  await row('H₁ receptor').waitFor({ timeout: 5000 }).catch(() => {});
  check((await row('Glucagnon').count()) === 1 && (await row('H₁ receptor').count()) === 1, 'both changes are offered');
  const all = panel.getByRole('button', { name: 'Accept all' });
  for (const [name, b] of [
    ['Accept', row('Glucagnon').getByRole('button', { name: 'Accept', exact: true })],
    ['Skip', row('Glucagnon').getByRole('button', { name: 'Skip' })],
    ['Accept all', all],
    ['Back to editing', back],
    ['Save PNG', savePng],
  ])
    check(await big(b), `${name} is at least 44 px for a finger`);
  await all.click();
  check((await panel.locator('.change-row').count()) === 0, 'Accept all makes every change');
  check((await panel.getByText('All good: nothing to change.').count()) === 1, 'and the panel says all is good');
  check((await boxText(page, 'n6')) === 'H₁ receptor' && (await boxText(page, 'n8')) === 'Glucagon release', 'both boxes are changed');
  await back.click();
  await undo();
  check((await boxText(page, 'n6')) === 'H1 receptor' && (await boxText(page, 'n8')) === 'Glucagnon release', 'one Undo takes back all of them');

  /* ---- 6. Save ---- */
  await openSave();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), savePng.click()]);
  check(dl.suggestedFilename().endsWith('.png'), `Save PNG downloads a .png (${dl.suggestedFilename()})`);
  check((await panel.count()) === 0, 'and closes the panel');

  /* ---- 7. Back to editing, Escape, ✕ ---- */
  for (const [how, close] of [
    ['Back to editing', () => back.click()],
    ['Escape', () => page.keyboard.press('Escape')],
    ['✕', () => panel.getByRole('button', { name: 'Close' }).click()],
    ['a tap outside', () => page.mouse.click(8, 810)],
  ]) {
    await openSave();
    await panel.waitFor();
    const got = downloads();
    await close();
    check((await panel.count()) === 0 && !(await got), `${how} closes the panel with no download`);
  }

  /* ---- 8. what was accepted is in the file; then nothing to change ---- */
  await openSave(/^SVG/);
  const svgPanel = page.getByRole('dialog', { name: 'Before saving as SVG' });
  await svgPanel.locator('.change-row', { hasText: 'H₁ receptor' }).waitFor({ timeout: 5000 }).catch(() => {});
  await svgPanel.getByRole('button', { name: 'Accept all' }).click();
  const [svgDl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), svgPanel.getByRole('button', { name: 'Save SVG' }).click()]);
  const svg = fs.readFileSync(await svgDl.path(), 'utf8');
  check(
    svg.includes('H₁ receptor') && svg.includes('Glucagon release') && !svg.includes('Glucagnon') && !svg.includes('H1 receptor'),
    'the saved SVG has the changes accepted in the panel',
  );
  await openSave();
  await panel.waitFor();
  check((await panel.getByText('All good: nothing to change.').count()) === 1, 'with nothing to change, the panel says "All good: nothing to change."');
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), savePng.click()]);
  check(dl2.suggestedFilename().endsWith('.png'), 'and Save PNG downloads');

  /* ---- 9. no key ---- */
  await startWithSample(page, WRITE_TAB, CHART);
  const before = named('text_formatting').length;
  await openSave();
  await panel.waitFor();
  check((await row('Glucagnon').count()) === 1, 'without a key, the writing change is shown');
  check((await panel.getByText('The notation check needs an OpenAI key').count()) === 1, 'with the line "The notation check needs an OpenAI key"');
  check(named('text_formatting').length === before, 'and nothing is sent');
  await panel.getByRole('button', { name: 'AI settings' }).click();
  const settings = page.getByRole('dialog', { name: 'AI settings' });
  check(await settings.isVisible(), 'its AI settings button opens AI settings');
  await settings.getByRole('button', { name: 'Close' }).click();
  check((await settings.count()) === 0 && (await panel.isVisible()), 'closing AI settings goes back to the panel');
  await back.click();

  /* ---- 10. the check fails ---- */
  fail = true;
  await startWithSample(page, { 'chartdesign.openai.key': KEY, ...WRITE_TAB }, CHART);
  await openSave();
  await panel.getByText(/The notation check could not run/).waitFor({ timeout: 30000 }).catch(() => {});
  check((await panel.getByText(/The notation check could not run/).count()) === 1, 'when the API fails, the panel says the notation check could not run');
  check((await row('Glucagnon').count()) === 1, 'the writing change is still offered');
  const [dl3] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), savePng.click()]);
  check(dl3.suggestedFilename().endsWith('.png'), 'and Save PNG still downloads');
  fail = false;

  /* ---- 10b. the notation check switched off ---- */
  await startWithSample(page, { 'chartdesign.openai.key': KEY, ...WRITE_TAB }, CHART);
  await menu('AI settings');
  const box = settings.getByRole('checkbox', { name: 'Check notation when saving' });
  await box.uncheck();
  await settings.getByRole('button', { name: 'Close' }).click();
  const off = named('text_formatting').length;
  await openSave();
  await panel.waitFor();
  await wait(2000);
  check(named('text_formatting').length === off, 'with "Check notation when saving" off, no notation request is sent');
  check((await checking.count()) === 0, 'and there is no "Checking notation…" line');
  check((await row('Glucagnon').count()) === 1, 'the writing change is still offered');
  await back.click();

  /* ---- 11. Mermaid code… ---- */
  await openSave(/^Mermaid code…/);
  check(await page.getByLabel('Mermaid code to open').isVisible(), 'Save → Mermaid code… opens the code window');
  check((await page.getByRole('dialog', { name: /^Before saving/ }).count()) === 0, 'and no panel');

  check(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

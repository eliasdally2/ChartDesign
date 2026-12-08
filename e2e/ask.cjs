/**
 * End-to-end test of the Ask AI box at the top of the list, with the OpenAI
 * API played by this script (as e2e/prepare.cjs does): notes make the chart,
 * notes asked again make it again from the chart and the notes, a change is
 * asked in a sentence, and what each answer changed is marked until it is
 * kept or undone. No key or credit is needed, and nothing leaves the machine.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/ask.cjs            # APP_URL and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
const { startWithSample } = require('./sample.cjs');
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

/** The list's items as lines: two spaces a level, the text, the label in brackets. */
const list = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.list .li')].map((li) => {
      const row = li.querySelector('.li-row:not(.link)');
      const label = row.querySelector('.li-label');
      return `${'  '.repeat(Number(li.style.getPropertyValue('--d')))}${row.querySelector('.li-text').value}${label && label.value ? ` (${label.value})` : ''}`;
    }),
  );
/** The list's lines without the labels. */
const texts = async (page) => (await list(page)).map((l) => l.replace(/ \(.*\)$/, ''));
const field = (page, which) => page.locator('.li-row:not(.link) .li-text')[which]();
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** At least 44 px high and wide, for a finger. */
const big = async (loc) => {
  const b = await loc.boundingBox();
  return !!b && b.height >= 44 && b.width >= 44;
};
const textOf = (c, id) => c.rows.flatMap((r) => r.boxes).find((b) => b.id === id)?.text;
/** The texts of the boxes outlined on the chart, and the arrows outlined, as "cause → effect". */
const marked = async (page) => {
  // The chart is saved a moment after each change.
  await wait(700);
  const c = await stored(page);
  const boxes = await page.locator('.chart-svg [data-mark-box]').evaluateAll((els) => els.map((e) => e.getAttribute('data-mark-box')));
  const arrows = await page.locator('.chart-svg [data-mark-arrow]').evaluateAll((els) => els.map((e) => e.getAttribute('data-mark-arrow')));
  return {
    boxes: boxes.map((id) => textOf(c, id)).sort(),
    arrows: arrows
      .map((id) => c.arrows.find((a) => a.id === id))
      .map((a) => (a.up ? `${textOf(c, a.to)} → ${textOf(c, a.from)}` : `${textOf(c, a.from)} → ${textOf(c, a.to)}`))
      .sort(),
  };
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
const CHANGE = {
  summary: 'Cortisol now inhibits CRH.',
  changes: [{ op: 'arrow', box: '', text: '', under: '', from: 'Cortisol', to: 'CRH', type: 'inhibits', label: '' }],
};
const MORE = 'Stress makes the hypothalamus release CRH, which leads to cortisol. Cortisol feeds back on CRH and suppresses the immune response.';

(async () => {
  const samples = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'samples.ts')).href);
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
    sent.push({ body });
    const ok = (json) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(json)) });
    const format = body.text?.format?.name;
    const input = String(body.input ?? '');
    if (format === 'chart_name') return ok({ title: '' });
    if (format === 'text_formatting') return ok({ items: [] });
    await wait(300);
    if (format === 'chart_change') return ok(CHANGE);
    const answer = input.includes('<current_chart>') ? SECOND : FIRST;
    return ok(format === 'flowchart_check' ? samples.checkOf(answer) : answer);
  });

  await page.goto(URL);
  await startWithSample(page, { 'chartdesign.openai.key': KEY });

  const box = page.getByRole('region', { name: 'Ask AI' });
  const notes = box.getByLabel('Notes for the AI to read');
  const ask = box.getByRole('button', { name: 'Ask', exact: true });
  const changeField = box.getByLabel('Change the chart');
  const changeBtn = box.getByRole('button', { name: 'Change', exact: true });
  const result = page.getByRole('status', { name: 'What the AI did' });
  const head = () => result.locator('.ai-result-head').innerText();

  /* ---- the way in ---- */
  check((await page.locator('.topbar button.prepare').count()) === 0, 'the top bar has no Prepare button: asking is in the list');
  await page.getByRole('button', { name: 'More' }).click();
  check((await page.getByRole('menuitem', { name: /Chart from a picture/ }).count()) === 0, 'nor the ⋯ menu a picture item: the Ask box has it');
  await page.getByRole('menuitem', { name: /New chart/ }).click();
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).click();
  check(await notes.isVisible(), 'a new chart shows the Ask box with its notes open');
  check(await ask.isDisabled(), 'Ask waits for notes');
  check((await changeField.count()) === 0, 'there is nothing to change yet');

  /* ---- notes on a blank chart make the chart ---- */
  await notes.fill('Stress raises cortisol.');
  for (const [name, b] of [['Ask', ask], ['Chart from a picture', box.getByRole('button', { name: 'Chart from a picture' })]])
    check(await big(b), `${name} is at least 44 px for a finger`);
  await ask.click();
  await result.waitFor();
  check(await big(result.getByRole('button', { name: 'Keep' })), 'Keep is at least 44 px for a finger');
  same(await list(page), ['Stress', '  Cortisol'], 'Ask makes the chart from the notes');
  check(!String(named('flowchart_draft')[0].body.input).includes('<current_chart>'), 'a blank chart sends no current chart');
  check((await head()).includes('Added 2 boxes and 1 arrow'), `the bar says what was added (${(await head()).replace(/\n/g, ' ')})`);
  await result.getByRole('button', { name: 'Keep' }).click();
  check((await result.count()) === 0, 'Keep puts the bar away');

  /* ---- an edited chart and more notes: made again from both ---- */
  await field(page, 'first').fill('Acute stress');
  await page.locator('.notes-fold').click();
  await notes.fill(`Stress raises cortisol. ${MORE}`);
  check(await big(box.getByRole('button', { name: 'Hide notes' })), 'Hide notes is at least 44 px for a finger');
  await ask.click();
  await result.waitFor();
  const second = String(named('flowchart_draft')[1].body.input);
  const current = second.split('<current_chart>\n')[1]?.split('\n</current_chart>')[0] ?? '';
  check(current.includes('Acute stress') && current.includes('Cortisol'), `the request carries the chart's lines, with the edited box (${current.replace(/\n/g, ' | ')})`);
  check(second.includes(MORE.slice(0, 40)), 'and the notes');
  check(String(named('flowchart_check')[1].body.input).includes('<current_chart>'), 'so does the check');
  same(await texts(page), ['Acute stress', '  CRH', '    Cortisol', '      Immune response'], 'the chart is made again from the answer');
  const m = await marked(page);
  same(m.boxes, ['CRH', 'Immune response'], 'the new boxes are marked on the chart');
  check(m.arrows.length === 4, `and the new arrows (${m.arrows.join(', ')})`);
  const rows = await page.locator('.li-row.marked .li-text').evaluateAll((els) => els.map((e) => e.value));
  check(rows.includes('Immune response') && rows.includes('CRH'), `and their rows in the list (${rows.join(', ')})`);
  check((await head()).includes('Added 2 boxes'), `the bar says so (${(await head()).replace(/\n/g, ' ')})`);
  await page.screenshot({ path: path.join(OUT, 'ask-marks.png') });

  check(await big(result.getByRole('button', { name: 'Undo' })), 'Undo is at least 44 px for a finger');
  await result.getByRole('button', { name: 'Undo' }).click();
  same(await list(page), ['Acute stress', '  Cortisol'], 'Undo brings back the chart before the second Ask');
  same(await marked(page), { boxes: [], arrows: [] }, 'with no marks');
  check((await result.count()) === 0, 'and puts the bar away');

  await page.locator('.notes-fold').click();
  await ask.click();
  await result.waitFor();
  await result.getByRole('button', { name: 'Keep' }).click();
  same(await marked(page), { boxes: [], arrows: [] }, 'Keep takes the marks away');

  /* ---- a change in a sentence ---- */
  await changeField.fill('make cortisol inhibit CRH');
  await changeBtn.click();
  await result.waitFor();
  const asked = named('chart_change')[0];
  check(!!asked && String(asked.body.input).includes('<instruction>\nmake cortisol inhibit CRH'), 'the change is asked in a request of its own');
  check(String(asked?.body.input).includes('<current_chart>\nAcute stress'), 'with the chart as its lines');
  const c = await stored(page);
  const back = c.arrows.find((a) => a.label === 'Feedback');
  check(back?.kind === 'negative', 'the arrow from Cortisol to CRH turns ⊖');
  same(await marked(page), { boxes: [], arrows: ['Cortisol → CRH'] }, 'and is marked');
  check((await head()).includes('Changed 1 arrow') && (await result.innerText()).includes('Cortisol now inhibits CRH.'), 'the bar says what changed, with the AI’s summary');

  // Any other change takes the marks away.
  await field(page, 'last').fill('Immune responses');
  await field(page, 'last').evaluate((el) => el.blur());
  same(await marked(page), { boxes: [], arrows: [] }, 'a change by hand takes the marks away');
  check((await result.getByRole('button', { name: 'Undo' }).count()) === 0, 'and the bar no longer offers Undo');
  await result.getByRole('button', { name: 'Keep' }).click();
  check((await changeField.inputValue()) === '', 'Keep empties the change field');

  /* ---- a picture ---- */
  const chooser = page.waitForEvent('filechooser', { timeout: 3000 }).then(
    () => true,
    () => false,
  );
  await box.getByRole('button', { name: 'Chart from a picture' }).click();
  check(await chooser, 'the picture button opens a file chooser');

  check(errors.length === 0, errors.length ? `console errors: ${errors.join(' | ')}` : 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * End-to-end test of a chart made from a picture, with the OpenAI API played
 * by this script: the picture is sent, the answer is streamed back the way
 * the API streams it, and the chart is built from it. No key or credit is
 * needed, and nothing leaves the machine.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/picture.cjs            # APP_URL and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT = process.env.OUT_DIR || path.join(__dirname, '..', 'test-results');
fs.mkdirSync(OUT, { recursive: true });
const PICTURE = path.join(__dirname, '..', 'media', 'screenshot.png');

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const box = (id, text, row, x) => ({ id, text, row, x });
const link = (cause, effect, type = 'plain', label = '') => ({ cause, effect, type, label });
/** What the picture is read as: two pathways meeting in one box, and a drug beside a step. */
const ANSWER = {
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

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  const sent = [];
  let answer = ANSWER;
  let slow = false;
  await page.route('https://api.openai.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(req.postData() || '{}');
    sent.push({ headers: req.headers(), body });
    if (body.text?.format?.name !== 'flowchart_picture') return route.fulfill({ status: 500, headers: CORS, body: 'not this test' });
    await wait(slow ? 4000 : 600);
    return route
      .fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(answer)) })
      .catch(() => {});
  });

  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  const before = await list(page);
  const dialog = page.getByRole('dialog', { name: 'New chart' });
  const openChooser = async () => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: /New chart/ }).click();
    await dialog.waitFor();
  };
  const fromPicture = async () => {
    await openChooser();
    const chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: /^From a picture/ }).click();
    await (await chooser).setFiles(PICTURE);
  };

  /* ---- the way in ---- */
  await openChooser();
  const names = await dialog.locator('.preset .preset-name').allTextContents();
  check(names[0] === 'Blank' && names[1] === 'From a picture', `New chart offers a chart from a picture, after the blank one (${names.slice(0, 3).join(', ')})`);
  await dialog.getByRole('button', { name: /^From a picture/ }).click();
  check(await page.getByRole('dialog', { name: 'AI settings' }).isVisible(), 'without a key it opens the AI settings first');
  await page.getByLabel('OpenAI API key').fill(KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  check(sent.length === 0, 'nothing is sent');
  const fileInput = await page.locator('input[type="file"][accept^="image"]').count();
  check(fileInput === 1, 'the picture is chosen with a file field that takes images (on iPad: Photos, the camera or Files)');

  /* ---- reading a picture ---- */
  await fromPicture();
  await page.getByText('Reading the picture…').waitFor();
  check(true, 'it says it is reading the picture');
  await page.locator('.picture-status').waitFor({ state: 'detached', timeout: 15000 });
  const made = await list(page);
  check(made.includes('Low Ca²⁺') && made.some((l) => l.includes('Kidney 1α-hydroxylase')), `the chart in the picture is now the list (${made.join(' | ')})`);
  check((await page.locator('.chart-svg [data-box]').count()) === 6 && (await page.locator('.chart-svg polyline.hit').count()) === 5, 'drawn with its 6 boxes and 5 arrows');
  check((await page.locator('.chart-name').inputValue()) === 'Calcium balance', 'named after the picture');
  const stored = await page.waitForTimeout(450).then(() => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1'))));
  const byText = (t) => stored.rows.flatMap((r) => r.boxes).find((b) => b.text === t).id;
  const up = stored.arrows.find((a) => a.to === byText('Calcitriol') || a.from === byText('Calcitriol'));
  check(up && up.up === true && up.kind === 'positive' && up.label === 'Gut absorption', 'an arrow that points up in the picture points up here, with its type and label (capitalized)');
  const side = stored.arrows.find((a) => a.side);
  check(side && side.kind === 'negative' && side.to === byText('Cinacalcet'), 'the drug beside its step stays beside it, inhibiting it');
  const toast = page.locator('.toast');
  check((await toast.innerText()).includes('6 boxes'), `a notice says what was made (${(await toast.innerText()).replace(/\n/g, ' ')})`);
  const s = sent[sent.length - 1].body;
  const image = s.input?.[0]?.content?.find((p) => p.type === 'input_image');
  check(image && /^data:image\/jpeg;base64,/.test(image.image_url) && image.detail === 'high', 'the picture was sent as a JPEG, in detail');
  check(s.store === false, 'and nothing is kept on OpenAI’s side');
  await page.screenshot({ path: path.join(OUT, 'picture.png') });

  await page.getByRole('button', { name: 'Undo' }).click();
  check(JSON.stringify(await list(page)) === JSON.stringify(before), 'Undo brings back the chart from before');
  await page.getByRole('button', { name: 'Redo' }).click();
  check((await list(page)).includes('Low Ca²⁺'), 'and Redo the one from the picture');
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check((await list(page)).includes('Low Ca²⁺'), 'it is kept over a reload');

  /* ---- no chart in the picture ---- */
  answer = { title: '', boxes: [], connections: [], terms: [] };
  await fromPicture();
  const failed = page.locator('.picture-status.failed');
  await failed.waitFor({ timeout: 15000 });
  check((await failed.innerText()).includes('No chart was found'), 'a picture with no chart says so');
  check((await list(page)).includes('Low Ca²⁺'), 'and leaves the chart as it was');
  answer = ANSWER;
  await failed.getByRole('button', { name: 'Try again' }).click();
  await page.locator('.picture-status').waitFor({ state: 'detached', timeout: 15000 });
  check((await page.locator('.chart-svg [data-box]').count()) === 6, 'Try again sends the same picture again');

  /* ---- stopping ---- */
  slow = true;
  await openChooser();
  await dialog.getByRole('button', { name: /^Blank/ }).click();
  await fromPicture();
  await page.getByText('Reading the picture…').waitFor();
  await page.locator('.picture-status').getByRole('button', { name: 'Stop' }).click();
  await page.locator('.picture-status').waitFor({ state: 'detached' });
  await wait(4500);
  check(JSON.stringify(await list(page)) === JSON.stringify(['']), 'Stop leaves the chart as it was, and the late answer is not used');

  /* ---- from the Ask box ---- */
  slow = false;
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('region', { name: 'Ask AI' }).getByRole('button', { name: 'Chart from a picture' }).click();
  await (await chooser).setFiles(PICTURE);
  await page.locator('.picture-status').waitFor({ state: 'detached', timeout: 15000 });
  check((await page.locator('.chart-svg [data-box]').count()) === 6, 'the Ask box has it too');

  /* ---- from New chart, on an iPad held upright, with the editor hidden ---- */
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.getByRole('button', { name: /Full width/ }).click();
  await fromPicture();
  const shown = await page
    .getByText('Reading the picture…')
    .waitFor({ timeout: 3000 })
    .then(() => true, () => false);
  check(shown, 'with the editor hidden, it comes back to show the picture being read');
  await page.locator('.picture-status').waitFor({ state: 'detached', timeout: 15000 });
  check((await page.locator('.chart-svg [data-box]').count()) === 6, 'and makes the chart');

  check(errors.length === 0, errors.length ? `console errors: ${errors.join(' | ')}` : 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

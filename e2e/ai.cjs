/**
 * End-to-end test of the AI tab, with the Anthropic API played by this script:
 * requests to api.anthropic.com are answered with the saved good answers in
 * src/ai/samples.ts, streamed the way the API streams them. No key or credit
 * is needed, and nothing leaves the machine.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/ai.cjs            # APP_URL and OUT_DIR can be overridden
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

const KEY = 'sk-ant-api03-e2e-test-key-0000';
const BAD_KEY = 'sk-ant-api03-e2e-wrong-key-9999';

/** The API's stream for an answer: a thinking block, then the JSON in small text pieces. */
function answerStream(json) {
  const ev = [
    {
      type: 'message_start',
      message: {
        id: 'msg_e2e',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1300, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  ];
  for (let k = 0; k < json.length; k += 40) ev.push({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: json.slice(k, k + 40) } });
  ev.push(
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1900 } },
    { type: 'message_stop' },
  );
  return ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
};

(async () => {
  const samples = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'samples.ts')).href);
  const { FIXTURES } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'fixtures.ts')).href);
  const answerFor = (paragraph) => {
    const f = FIXTURES.find((x) => paragraph.includes(x.paragraph.slice(0, 60)));
    return f && samples.GOOD_ANSWERS[f.id];
  };

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  global.__page = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  const sent = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(req.postData() || '{}');
    const headers = req.headers();
    sent.push({ url: req.url(), headers, body });
    const auth = headers.authorization || headers['x-api-key'] || '';
    if (auth.includes(BAD_KEY)) {
      return route.fulfill({
        status: 401,
        headers: { ...CORS, 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }),
      });
    }
    const paragraph = String(body.messages?.[0]?.content ?? '');
    if (paragraph.includes('Slow paragraph')) {
      await new Promise((r) => setTimeout(r, 4000));
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream('{}') }).catch(() => {});
    }
    const answer = answerFor(paragraph);
    if (!answer) return route.fulfill({ status: 500, headers: CORS, body: 'no answer for this paragraph' });
    await new Promise((r) => setTimeout(r, 400));
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(answer)) });
  });

  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  const boxes = () => page.locator('.chart-svg [data-box]').count();

  // A first visit opens on the AI tab, asking for a key.
  check((await page.getByRole('tab', { name: 'AI' }).getAttribute('aria-selected')) === 'true', 'opens on the AI tab');
  check(await page.getByRole('region', { name: 'Connect to Claude' }).isVisible(), 'asks to connect to Claude first');
  check(await page.getByRole('button', { name: 'Make chart' }).isDisabled(), 'Make chart waits for a key');

  // New: the start screen offers the ways to begin.
  await page.getByRole('button', { name: 'New' }).click();
  const startScreen = page.getByRole('region', { name: 'Start a chart' });
  check(await startScreen.isVisible(), 'New shows the start screen');
  await startScreen.getByRole('button', { name: /Box by box/ }).click();
  check((await page.getByRole('tab', { name: 'Build' }).getAttribute('aria-selected')) === 'true', 'start screen: Box by box opens Build');
  check((await startScreen.count()) === 0, 'start screen closes once a way is picked');
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByRole('region', { name: 'Start a chart' }).getByRole('button', { name: /From your notes/ }).click();
  check((await page.getByRole('tab', { name: 'AI' }).getAttribute('aria-selected')) === 'true', 'start screen: From your notes opens the AI tab');
  check(await page.getByLabel('Anthropic API key').evaluate((el) => el === document.activeElement), 'the key field takes focus');

  // Save the key.
  await page.getByLabel('Anthropic API key').fill(KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  check((await page.locator('.ai-key-line').innerText()).includes('…0000'), 'key saved and shown shortened');
  check((await page.evaluate(() => localStorage.getItem('chartdesign.ai.key'))) === KEY, 'key kept in this browser');

  // Make a chart from the example paragraph.
  await page.getByRole('button', { name: 'Try an example' }).click();
  check((await page.getByLabel('Paragraph to make a chart from').inputValue()).startsWith('Stress activates the hypothalamus'), 'example paragraph filled in');
  await page.getByRole('button', { name: 'Make chart' }).click();
  check(await page.getByText('Reading the paragraph…').isVisible(), 'shows progress while waiting');
  await page.locator('.ai-result').waitFor();
  const head = await page.locator('.ai-result-head').innerText();
  check(head.includes('Made “Stress and cortisol”: 7 boxes and 8 arrows.'), `result summary (${head})`);
  check((await boxes()) === 7, 'preview: 7 boxes drawn');
  check((await page.locator('.chart-svg text', { hasText: 'ACTH' }).count()) === 1, 'preview: ACTH label drawn');
  check((await page.locator('.chart-svg [stroke="#d1242f"]').count()) > 0, 'preview: inhibiting arrows drawn red');
  check((await page.locator('.chart-svg circle[stroke="#1a7f37"]').count()) >= 4, 'preview: stimulating arrows drawn green with ⊕');
  check((await page.getByLabel('Chart name (used as the file name)').inputValue()) === 'Stress and cortisol', 'chart named from the answer');
  check((await page.locator('.ai-links li').count()) === 8, 'result lists the 8 connections');
  check((await page.locator('.ai-meta').innerText()).includes('Claude Opus 5.5'), 'result names the model');
  await page.screenshot({ path: path.join(OUT, 'ai-result.png') });

  // What was sent.
  const req = sent[sent.length - 1];
  check(req.url === 'https://api.anthropic.com/v1/messages', 'request goes to the Messages API');
  check((req.headers.authorization || '').includes(KEY) || req.headers['x-api-key'] === KEY, 'request carries the saved key');
  check(req.headers['anthropic-dangerous-direct-browser-access'] === 'true', 'request marked as from a browser');
  check(req.body.model === 'claude-opus-5-5' && req.body.stream === true, 'request: model and streaming');
  check(req.body.output_config?.format?.type === 'json_schema', 'request: structured output');
  check(String(req.body.messages[0].content).includes('Stress activates the hypothalamus'), 'request: the paragraph');

  // Edit the answer in Build: it is an ordinary chart.
  await page.getByRole('button', { name: 'Edit in Build' }).click();
  check((await page.getByRole('tab', { name: 'Build' }).getAttribute('aria-selected')) === 'true', 'Edit in Build opens Build');
  const texts = await page.locator('.card textarea.box-text').evaluateAll((els) => els.map((e) => e.value));
  check(texts.includes('Cortisol') && texts.includes('Immune response'), 'Build lists the boxes from the answer');
  const glucose = page.locator('.card textarea.box-text').nth(texts.indexOf('Blood glucose'));
  await glucose.fill('Blood glucose rises');
  check((await page.locator('.chart-svg text', { hasText: 'Blood glucose rises' }).count()) === 1, 'a box edited in Build changes the preview');
  await page.getByRole('tab', { name: 'Lines' }).click();
  const lines = await page.getByLabel('Connections, one per line').inputValue();
  check(lines.includes('Hypothalamus → (stimulate: CRH) Anterior pituitary'), 'Lines tab holds the answer as lines');
  check((await page.locator('.nl-banner').count()) === 1, 'Lines notice the edit made in Build');
  await page.getByRole('button', { name: 'Rewrite the lines from the chart' }).click();
  check((await page.getByLabel('Connections, one per line').inputValue()).includes('Blood glucose rises'), 'Lines rewritten with the edit');

  // Add a second paragraph to the chart.
  await page.getByRole('tab', { name: 'AI' }).click();
  await page.getByLabel('Paragraph to make a chart from').fill(FIXTURES.find((f) => f.id === 'insulin').paragraph);
  await page.getByRole('button', { name: 'Add to chart' }).click();
  await page.locator('.ai-result').waitFor();
  check((await page.locator('.ai-result-head').innerText()).includes('Added 6 boxes and 6 arrows'), 'Add to chart: summary');
  check((await boxes()) === 13, 'Add to chart: 7 + 6 boxes drawn');
  check((await page.locator('.chart-svg text', { hasText: 'Blood glucose rises' }).count()) === 1, 'Add to chart keeps the edit');
  await page.locator('.ai-result').getByRole('button', { name: 'Undo' }).click();
  check((await boxes()) === 7 && (await page.locator('.ai-result').count()) === 0, 'Undo takes the added part away');

  // Stop a request that takes a while.
  await page.getByLabel('Paragraph to make a chart from').fill('Slow paragraph: a leads to b.');
  await page.getByRole('button', { name: 'Make chart' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  check((await page.locator('.ai-status').innerText()).includes('Stopped.'), 'Stop ends the request');
  check((await boxes()) === 7, 'a stopped request changes nothing');

  // A key the API refuses.
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByLabel('Anthropic API key').fill(BAD_KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await page.getByLabel('Paragraph to make a chart from').fill(FIXTURES[0].paragraph);
  await page.getByRole('button', { name: 'Make chart' }).click();
  await page.locator('.ai-status.failed').waitFor();
  check((await page.locator('.ai-status.failed').innerText()).includes('The API key was not accepted'), 'a refused key is explained');
  await page.locator('.ai-status.failed').getByRole('button', { name: 'Change key' }).click();
  await page.getByLabel('Anthropic API key').fill(KEY);
  await page.getByRole('button', { name: 'Save key' }).click();

  // The answer check, with the four test paragraphs.
  await page.locator('.ai-test > summary').click();
  await page.getByRole('button', { name: 'Run the check' }).click();
  await page.locator('.ai-pass, .ai-fail').waitFor({ timeout: 20000 });
  const verdict = await page.locator('.ai-pass, .ai-fail').innerText();
  check(/^All 4 answers passed every check \((\d+)\/\1 checks\)/.test(verdict), `answer check: ${verdict}`);
  check((await page.locator('.ai-run').count()) === 4, 'answer check: one row per paragraph');
  await page.locator('.ai-run', { hasText: 'Renin' }).getByRole('button', { name: 'Show chart' }).click();
  check((await page.locator('.chart-svg text', { hasText: 'Angiotensin II' }).count()) === 1, 'answer check: Show chart puts that answer in the chart');
  await page.getByRole('button', { name: 'Copy report' }).click();
  const report = await page.evaluate(() => navigator.clipboard.readText());
  check(report.startsWith('✓ Stress and cortisol (HPA axis): 22/22 checks'), 'answer check: report copied');
  await page.screenshot({ path: path.join(OUT, 'ai-check.png') });

  // Forget the key.
  await page.getByRole('button', { name: 'Forget key' }).click();
  check((await page.evaluate(() => localStorage.getItem('chartdesign.ai.key'))) === null, 'Forget key removes it');
  check(await page.getByRole('region', { name: 'Connect to Claude' }).isVisible(), 'asks for a key again');

  // Full width.
  await page.getByRole('button', { name: 'Full width' }).click();
  check(!(await page.locator('.pane.left').isVisible()), 'Full width hides the editor');
  await page.getByRole('button', { name: 'Show editor' }).click();
  check(await page.locator('.pane.left').isVisible(), 'Show editor brings it back');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  await global.__page?.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
  process.exit(1);
});

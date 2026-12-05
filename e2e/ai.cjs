/**
 * End-to-end test of the AI tab, with the OpenAI API played by this script:
 * requests to api.openai.com are answered with the saved drafts and checks in
 * src/ai/samples.ts (the draft request and the check request told apart by
 * their answer format), streamed the way the API streams them. No key or
 * credit is needed, and nothing leaves the machine.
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

(async () => {
  const samples = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'samples.ts')).href);
  const { FIXTURES } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'ai', 'fixtures.ts')).href);
  // The stress paragraph's draft gets one sign wrong, and its check puts it right.
  const FIX = 'Cortisol suppresses the immune response, so that arrow now inhibits (⊖).';
  const wrongSign = {
    ...samples.DRAFTS.hpa,
    connections: samples.DRAFTS.hpa.connections.map((c) => (c.cause === 'b5' && c.effect === 'b7' ? { ...c, type: 'stimulates' } : c)),
  };
  // The ACTH paragraph is answered with the long name, which the app turns into the chart's term.
  const longName = (a) => JSON.parse(JSON.stringify(a).replaceAll('"ACTH"', '"Adrenocorticotropic hormone"'));
  const answerFor = (paragraph, format) => {
    const f = FIXTURES.find((x) => paragraph.includes(x.paragraph.slice(0, 60)));
    if (!f) return undefined;
    const check = format === 'flowchart_check';
    if (f.id === 'hpa') return check ? { ...samples.CHECKS.hpa, fixes: [FIX] } : wrongSign;
    if (f.id === 'terms' && paragraph.includes('Long name')) return longName(check ? samples.CHECKS.terms : samples.DRAFTS.terms);
    return check ? samples.CHECKS[f.id] : samples.DRAFTS[f.id];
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
  await page.route('https://api.openai.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(req.postData() || '{}');
    const headers = req.headers();
    sent.push({ url: req.url(), headers, body });
    if ((headers.authorization || '').includes(BAD_KEY)) {
      // OpenAI answers a wrong key with a 401 that has no CORS header, so a
      // browser cannot read it and the request fails as if the connection had.
      // (Playwright would make a fulfilled 401 readable, so fail it here.)
      return route.abort('failed');
    }
    const paragraph = String(body.input ?? '');
    if (paragraph.includes('Slow paragraph')) {
      await new Promise((r) => setTimeout(r, 4000));
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream('{}') }).catch(() => {});
    }
    const answer = answerFor(paragraph, body.text?.format?.name);
    if (!answer) return route.fulfill({ status: 500, headers: CORS, body: 'no answer for this paragraph' });
    await new Promise((r) => setTimeout(r, 400));
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: answerStream(JSON.stringify(answer)) });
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

  // A first visit opens on the AI tab, asking for a key.
  check((await page.getByRole('tab', { name: 'AI' }).getAttribute('aria-selected')) === 'true', 'opens on the AI tab');
  check(await page.getByRole('region', { name: 'Connect to OpenAI' }).isVisible(), 'asks to connect to OpenAI first');
  check((await page.evaluate(() => localStorage.getItem('chartdesign.ai.key'))) === null, 'an old Anthropic key is removed, not used');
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
  check(await page.getByLabel('OpenAI API key').evaluate((el) => el === document.activeElement), 'the key field takes focus');

  // An Anthropic key pasted by mistake is pointed out.
  await page.getByLabel('OpenAI API key').fill('sk-ant-api03-something');
  check((await page.locator('.ai-key .error').innerText()).includes('This is an Anthropic (Claude) key'), 'an Anthropic key is pointed out');

  // Save the key.
  await page.getByLabel('OpenAI API key').fill(KEY);
  check((await page.locator('.ai-key .error').count()) === 0, 'an OpenAI key gets no warning');
  await page.getByRole('button', { name: 'Save key' }).click();
  check((await page.locator('.ai-key-line').innerText()).includes('…0000'), 'key saved and shown shortened');
  check((await page.evaluate(() => localStorage.getItem('chartdesign.openai.key'))) === KEY, 'key kept in this browser');

  // Make a chart from the example paragraph.
  await page.getByRole('button', { name: 'Try an example' }).click();
  check((await page.getByLabel('Paragraph to make a chart from').inputValue()).startsWith('Stress activates the hypothalamus'), 'example paragraph filled in');
  await page.getByRole('button', { name: 'Make chart' }).click();
  check(await page.getByText('Reading the paragraph…').isVisible(), 'shows progress while waiting');
  await page.getByText('Checking it against your paragraph…').waitFor();
  check(true, 'then shows that the chart is being checked');
  await page.locator('.ai-result').waitFor();
  const head = await page.locator('.ai-result-head').innerText();
  check(head.includes('Made “Stress and cortisol”: 7 boxes and 8 arrows.'), `result summary (${head})`);
  check((await boxes()) === 7, 'preview: 7 boxes drawn');
  check((await page.locator('.chart-svg text', { hasText: 'ACTH' }).count()) === 1, 'preview: ACTH label drawn');
  check((await page.locator('.chart-svg [stroke="#d1242f"]').count()) > 0, 'preview: inhibiting arrows drawn red');
  check((await page.locator('.chart-svg circle[stroke="#1a7f37"]').count()) >= 4, 'preview: stimulating arrows drawn green with ⊕');
  check((await page.getByLabel('Chart name (used as the file name)').inputValue()) === 'Stress and cortisol', 'chart named from the answer');
  check((await page.locator('.ai-links li').count()) === 8, 'result lists the 8 connections');
  const meta = await page.locator('.ai-meta').innerText();
  check(meta.includes('GPT-6.2 Sol') && meta.includes('about $0.06'), `result names the model and the cost of both requests (${meta})`);
  // What the AI read, what the check fixed, and its notes.
  check((await page.locator('.ai-summary').innerText()) === samples.DRAFTS.hpa.summary, 'result: the summary');
  const steps = await page.locator('.ai-progression li').allInnerTexts();
  check(steps.length === samples.DRAFTS.hpa.progression.length && steps[0] === 'Stress activates the hypothalamus.', `result: the ${steps.length} steps in order`);
  const fixes = await page.locator('.ai-fixes').innerText();
  check(fixes.includes('Fixed by the check') && fixes.includes(FIX), 'result: what the check fixed');
  check((await page.locator('.chart-svg [stroke="#d1242f"]').count()) > 0, 'the checked sign is drawn (inhibiting arrows red)');
  const note = page.locator('.ai-note');
  check((await note.count()) === 1 && (await note.textContent()).includes('Missing step'), 'result: one medical note, with its kind');
  check((await boxes()) === 7, 'a note changes nothing by itself');
  await page.screenshot({ path: path.join(OUT, 'ai-result.png') });
  await note.getByRole('button', { name: 'Apply' }).click();
  check((await boxes()) === 8 && (await page.locator('.chart-svg text', { hasText: 'Gluconeogenesis' }).count()) === 1, 'Apply makes the note’s change: a new box');
  check((await note.innerText()).includes('Applied.'), 'the note says it was applied');
  await note.getByRole('button', { name: 'Undo' }).click();
  check((await boxes()) === 7 && (await page.locator('.chart-svg text', { hasText: 'Gluconeogenesis' }).count()) === 0, 'Undo takes the note’s change back');
  await note.getByRole('button', { name: 'Dismiss' }).click();
  check((await page.locator('.ai-note').count()) === 0 && (await boxes()) === 7, 'Dismiss hides the note and changes nothing');

  // What was sent: a draft, then its check.
  const [draftReq, req] = sent.slice(-2);
  check(draftReq.body.text?.format?.name === 'flowchart_draft' && req.body.text?.format?.name === 'flowchart_check', 'two requests: a draft, then its check');
  check(String(req.body.input).includes('<draft>'), 'the check is sent the draft');
  check(req.url === 'https://api.openai.com/v1/responses', 'request goes to the Responses API');
  check(req.headers.authorization === `Bearer ${KEY}`, 'request carries the saved key');
  check(req.body.model === MODEL && req.body.stream === true, 'request: model and streaming');
  check(req.body.text?.format?.type === 'json_schema' && req.body.text.format.strict === true, 'request: structured output, strict');
  check(req.body.store === false, 'request: nothing stored at OpenAI');
  check(String(req.body.input).includes('Stress activates the hypothalamus'), 'request: the paragraph');
  check(String(draftReq.body.input).includes('<existing_terms>\n(none yet)'), 'a new chart has no terms to send');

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
  check(
    (await page.locator('.nl-banner').count()) === 0 && lines.includes('Blood glucose rises'),
    'Lines show the edit made in Build at once',
  );

  // Add a second paragraph to the chart.
  await page.getByRole('tab', { name: 'AI' }).click();
  await page.getByLabel('Paragraph to make a chart from').fill(FIXTURES.find((f) => f.id === 'insulin').paragraph);
  await page.getByRole('button', { name: 'Add to chart' }).click();
  await page.locator('.ai-result').waitFor();
  check((await page.locator('.ai-result-head').innerText()).includes('Added 6 boxes and 6 arrows'), 'Add to chart: summary');
  const added = String(sent.at(-2).body.input);
  check(
    added.includes('- ACTH — stands for: adrenocorticotropic hormone; other names: corticotropin') && added.includes('- Blood glucose rises\n'),
    'Add to chart sends the chart’s terms, with the meanings the first answer gave',
  );
  check((await boxes()) === 13, 'Add to chart: 7 + 6 boxes drawn');
  check((await page.locator('.chart-svg text', { hasText: 'Blood glucose rises' }).count()) === 1, 'Add to chart keeps the edit');
  await page.locator('.ai-result').getByRole('button', { name: 'Undo' }).click();
  check((await boxes()) === 7 && (await page.locator('.ai-result').count()) === 0, 'Undo takes the added part away');

  // A paragraph that writes out a term the chart has as an abbreviation.
  await page.getByLabel('Paragraph to make a chart from').fill(`Long name: ${FIXTURES.find((f) => f.id === 'terms').paragraph}`);
  await page.getByRole('button', { name: 'Add to chart' }).click();
  await page.locator('.ai-result').waitFor();
  const matched = await page.locator('.ai-matched').innerText();
  check(matched.includes('Used your term ACTH for “Adrenocorticotropic hormone”.'), `the chart’s own term is used for the long name (${matched.split('\n')[0]})`);
  check(
    (await page.locator('.chart-svg [data-box]', { hasText: /^ACTH$/ }).count()) === 1 &&
      (await page.locator('.chart-svg text', { hasText: 'Adrenocorticotropic' }).count()) === 0,
    'the chart shows ACTH, not the long name',
  );
  await page.locator('.ai-result').getByRole('button', { name: 'Undo' }).click();
  check((await boxes()) === 7, 'Undo takes it away');

  // Stop a request that takes a while.
  await page.getByLabel('Paragraph to make a chart from').fill('Slow paragraph: a leads to b.');
  await page.getByRole('button', { name: 'Make chart' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  check((await page.locator('.ai-status').innerText()).includes('Stopped.'), 'Stop ends the request');
  check((await boxes()) === 7, 'a stopped request changes nothing');

  // A key the API refuses.
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByLabel('OpenAI API key').fill(BAD_KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await page.getByLabel('Paragraph to make a chart from').fill(FIXTURES[0].paragraph);
  await page.getByRole('button', { name: 'Make chart' }).click();
  await page.locator('.ai-status.failed').waitFor({ timeout: 20000 });
  const refused = await page.locator('.ai-status.failed').innerText();
  check(refused.includes('Check that the API key is copied in full and that the account has credit'), `a refused key points at the key and credit (${refused})`);
  check((await boxes()) === 7, 'a refused request changes nothing');
  await page.locator('.ai-status.failed').getByRole('button', { name: 'Change key' }).click();
  await page.getByLabel('OpenAI API key').fill(KEY);
  await page.getByRole('button', { name: 'Save key' }).click();

  // The answer check, with the five test paragraphs.
  await page.locator('.ai-test > summary').click();
  await page.getByRole('button', { name: 'Run the check' }).click();
  await page.locator('.ai-pass, .ai-fail').waitFor({ timeout: 20000 });
  const verdict = await page.locator('.ai-pass, .ai-fail').innerText();
  check(/^All 5 answers passed every check \((\d+)\/\1 checks\)/.test(verdict), `answer check: ${verdict}`);
  check((await page.locator('.ai-run').count()) === 5, 'answer check: one row per paragraph');
  await page.locator('.ai-run', { hasText: 'Renin' }).getByRole('button', { name: 'Show chart' }).click();
  check((await page.locator('.chart-svg text', { hasText: 'Angiotensin II' }).count()) === 1, 'answer check: Show chart puts that answer in the chart');
  await page.getByRole('button', { name: 'Copy report' }).click();
  const report = await page.evaluate(() => navigator.clipboard.readText());
  check(report.startsWith('✓ Stress and cortisol (HPA axis): 22/22 checks'), 'answer check: report copied');
  await page.screenshot({ path: path.join(OUT, 'ai-check.png') });

  // Forget the key.
  await page.getByRole('button', { name: 'Forget key' }).click();
  check((await page.evaluate(() => localStorage.getItem('chartdesign.openai.key'))) === null, 'Forget key removes it');
  check(await page.getByRole('region', { name: 'Connect to OpenAI' }).isVisible(), 'asks for a key again');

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

/**
 * End-to-end test of the app built as a Claude page (npm run build:page). Such
 * a page may not reach OpenAI or start a download itself: the AI asks Claude
 * through the page's `sample`, and files are saved through its `downloads`.
 * This script plays both, as Claude's page runtime would offer them, serves
 * the build itself, and checks that nothing is sent to OpenAI.
 *
 *   npm run build:page
 *   node e2e/page.cjs      # PAGE_DIR and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { SAMPLE, startWithSample } = require('./sample.cjs');

const DIR = path.resolve(process.env.PAGE_DIR || path.join(__dirname, '..', 'dist-page'));
const OUT = process.env.OUT_DIR || path.join(__dirname, '..', 'test-results');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
};

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };

/** The build, served as files beside its page. */
function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.join(DIR, rel);
    if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** Claude's page runtime, as this test plays it: `sample` answers from the prompt, `downloads` keeps what is saved. */
function runtime() {
  const log = { asked: [], saved: [] };
  window.__claudeLog = log;
  const CHANGE = {
    summary: 'Blood glucose falls now inhibits insulin release.',
    changes: [{ op: 'arrow', box: '', text: '', under: '', from: 'Blood glucose falls', to: 'Pancreatic β-cells release insulin', type: 'inhibits', label: '' }],
  };
  const answer = (prompt) => {
    if (prompt.includes('"formatted"')) {
      const items = [...prompt.matchAll(/^(\d+)\. H1 receptor$/gm)].map((m) => ({ n: Number(m[1]), formatted: 'H₁ receptor' }));
      return { items };
    }
    if (prompt.includes('<instruction>')) return CHANGE;
    if (prompt.includes('"title"')) return { title: 'Insulin and Glucose' };
    throw { code: 'invalid_json', message: 'not played' };
  };
  const json = async (prompt, o = {}) => {
    log.asked.push({ prompt, tier: o.modelTier, images: o.images?.length ?? 0 });
    await new Promise((r) => setTimeout(r, 50));
    const value = answer(prompt);
    o.onText?.({ text: JSON.stringify(value), delta: JSON.stringify(value) });
    return value;
  };
  const sample = Object.assign(async () => ({ text: '', truncated: false }), { json });
  const downloads = {
    save: async ({ filename, data }) => {
      const blob = data instanceof Blob ? data : new Blob([data]);
      log.saved.push({ filename, size: blob.size, head: await blob.slice(0, 200).text() });
      return { status: 'saved' };
    },
  };
  window.claude = { use: async (name) => (name === 'sample' ? sample : name === 'downloads' ? downloads : null) };
}

/** A clipboard the frame refuses to read, as a Claude page's can be. */
function refusingClipboard() {
  Object.defineProperty(navigator, 'clipboard', {
    value: { read: async () => { throw new DOMException('Not allowed', 'NotAllowedError'); } },
    configurable: true,
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
const log = (page) => page.evaluate(() => window.__claudeLog);

const CHART = {
  ...SAMPLE,
  rows: [...SAMPLE.rows, { id: 'r9', boxes: [{ id: 'n9', text: 'H1 receptor', style: {} }] }],
};

(async () => {
  if (!fs.existsSync(path.join(DIR, 'index.html'))) {
    console.log(`FAIL no build in ${DIR}: run npm run build:page first`);
    process.exit(1);
  }
  const server = await serve();
  const URL = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await context.addInitScript(runtime);
  await context.addInitScript(refusingClipboard);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  let toOpenAI = 0;
  await page.route('https://api.openai.com/**', (route) => {
    toOpenAI++;
    return route.abort();
  });
  let anchors = 0;
  page.on('download', () => anchors++);

  await page.goto(URL);
  await startWithSample(page, { 'chartdesign.tab': 'write' }, CHART);

  /* ---- 0. From the clipboard: the tile is there, and a refused read says what to do instead ---- */
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: /New chart/ }).click();
  const start = page.getByRole('dialog', { name: 'New chart' });
  const clipTile = start.getByRole('button', { name: /^From the clipboard/ });
  await clipTile.waitFor();
  check(true, 'the Start screen has From the clipboard');
  await clipTile.click();
  const clipNote = start.locator('.start-note');
  await clipNote.waitFor();
  check(/The clipboard could not be read\. If the iPad shows Paste, tap it/.test(await clipNote.innerText()), `a refused read says what to do (${await clipNote.innerText()})`);
  check((await stored(page)).rows.length === CHART.rows.length, 'and the chart is unchanged');
  await start.getByRole('button', { name: 'Close' }).click();

  /* ---- 1. the AI settings say Claude, with no key ---- */
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: /AI settings/ }).click();
  const settings = page.getByRole('dialog', { name: 'AI settings' });
  await settings.waitFor();
  const words = await settings.innerText();
  check(/no key is needed/.test(words), 'AI settings: Claude needs no key');
  check((await settings.getByLabel('OpenAI API key').count()) === 0, 'and there is no key to type');
  check(!/OpenAI/.test(words), 'and OpenAI is not named');
  await page.screenshot({ path: path.join(OUT, 'page-ai-settings.png') });
  await settings.getByRole('button', { name: 'Close' }).click();

  /* ---- 2. the check at Save asks Claude about notation, and the SVG is saved through Claude ---- */
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('menuitem', { name: /^SVG/ }).click();
  const panel = page.getByRole('dialog', { name: 'Before saving as SVG' });
  await panel.waitFor({ timeout: 5000 });
  const row = panel.locator('.change-row', { hasText: 'H₁ receptor' });
  await row.waitFor({ timeout: 10000 }).catch(() => {});
  check((await row.count()) === 1, 'the notation check, asked of Claude, offers H₁ receptor');
  check((await panel.getByText(/needs an OpenAI key/).count()) === 0, 'with no word of a missing key');
  await row.getByRole('button', { name: 'Accept', exact: true }).click();
  await panel.getByRole('button', { name: 'Save SVG' }).click();
  await page.waitForFunction(() => window.__claudeLog.saved.length > 0, null, { timeout: 10000 }).catch(() => {});
  let l = await log(page);
  const svg = l.saved[0];
  check(!!svg && /\.svg$/.test(svg.filename) && svg.size > 1000 && svg.head.includes('<svg'), `the SVG goes to Claude's save (${svg?.filename}, ${svg?.size} bytes)`);
  const kinds = l.asked.map((a) => (a.prompt.includes('"formatted"') ? 'notation' : a.prompt.includes('"title"') ? 'name' : 'other'));
  check(kinds.includes('notation') && l.asked.every((a) => a.tier === 'quick'), `the notation check and name ask the quick model (${kinds.join(', ')})`);

  /* ---- 3. a PDF (its font is a file beside the page) and the Mermaid code as text ---- */
  const saveAs = async (item, button) => {
    const before = (await log(page)).saved.length;
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
    const p = page.locator('.dialog.save-check');
    await p.waitFor({ timeout: 5000 });
    await p.getByRole('button', { name: button }).click();
    await page.waitForFunction((n) => window.__claudeLog.saved.length > n, before, { timeout: 15000 }).catch(() => {});
    return (await log(page)).saved[before];
  };
  const pdf = await saveAs(/^PDF/, 'Save PDF');
  check(!!pdf && /\.pdf$/.test(pdf.filename) && pdf.head.startsWith('%PDF') && pdf.size > 5000, `the PDF is saved, with its font (${pdf?.size} bytes)`);
  const mmd = await saveAs(/^Mermaid code \(\.txt\)/, 'Save Mermaid');
  check(!!mmd && /\.mmd\.txt$/.test(mmd.filename) && /flowchart/.test(mmd.head), `the Mermaid code is saved as text (${mmd?.filename})`);
  check(anchors === 0, 'no download is started by the page itself');

  /* ---- 4. Ask AI changes the chart through Claude ---- */
  const box = page.getByRole('region', { name: 'Ask AI' });
  await box.getByLabel('Change the chart').fill('make the fall in glucose inhibit insulin release');
  await box.getByRole('button', { name: 'Change', exact: true }).click();
  const result = page.getByRole('status', { name: 'What the AI did' });
  await result.waitFor({ timeout: 10000 }).catch(() => {});
  await wait(800);
  const c = await stored(page);
  // An arrow up the chart is kept from the higher box, marked up.
  const added = c.arrows.find((a) => a.from === 'n2' && a.to === 'n5' && a.up);
  check(added?.kind === 'negative', 'Ask AI → Change adds the arrow Claude answered: Blood glucose falls ⊖ up to insulin release');
  const meta = (await result.locator('.ai-meta').innerText().catch(() => '')) || '';
  check(/Claude/.test(meta) && !/\$/.test(meta), `the result names Claude and no cost ("${meta}")`);
  l = await log(page);
  check(l.asked.some((a) => a.prompt.includes('<instruction>') && a.tier === 'default'), 'the change asks the default model');
  await page.screenshot({ path: path.join(OUT, 'page-ask.png') });

  check(toOpenAI === 0, `nothing is sent to OpenAI (${toOpenAI})`);
  check(errors.length === 0, `no errors on the page${errors.length ? ': ' + errors.join(' | ') : ''}`);

  await browser.close();
  server.close();
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

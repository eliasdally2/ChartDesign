/**
 * End-to-end test of the Start screen: one screen for every way to begin a
 * chart, opened on the first visit and from ⋯ → New chart….
 * Drives the real app in Chromium.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/start.cjs           # APP_URL and OUT_DIR can be overridden
 *
 * Needs Playwright with a Chromium browser available to `require('playwright')`.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CHART_KEY, SAMPLE, startWithSample } = require('./sample.cjs');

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

const texts = (page) => page.evaluate(() => [...document.querySelectorAll('.list .li-row:not(.link) .li-text')].map((t) => t.value));
const boxes = (page) => page.locator('.chart-svg [data-box]').count();
/** The chart as it is saved (a moment after the last change). */
const stored = async (page) => {
  await page.waitForTimeout(450);
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k)), CHART_KEY);
};
const start = (page) => page.getByRole('dialog', { name: 'New chart' });
const tile = (page, name) => start(page).getByRole('button', { name: new RegExp(`^${name}`) });
const openStart = async (page) => {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: /New chart/ }).click();
  await start(page).waitFor();
};
const closed = (page) => start(page).waitFor({ state: 'detached' });
const undo = async (page) => {
  await page.locator('.chart-svg').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Undo' }).click();
};
/** The sample chart with a term and a text kept as typed, saved; then the app loaded again. */
const withSample = (page, entries = {}) =>
  startWithSample(page, entries, { ...SAMPLE, terms: { Insulin: { meaning: 'The hormone that lowers blood glucose' } }, keepCase: ['pH'] });

const WAYS = ['Blank', 'From notes', 'From a picture', 'Open a file', 'Paste Mermaid code'];
const PRESETS = ['Flow chart', 'Split and rejoin', 'Two pathways that meet', 'Causes and effects', 'Feedback loop', 'Decision path', 'Drug on a pathway', 'Cycle'];

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  /* ---------- the first visit ---------- */
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await start(page).waitFor({ timeout: 5000 }).catch(() => {});
  check(await start(page).isVisible(), 'a first visit (nothing saved) opens the Start screen');
  same(await start(page).locator('.preset .preset-name').allTextContents(), [...WAYS, ...PRESETS], 'it offers every way in, then the presets');
  check((await start(page).locator('.preset .preset-thumb svg').count()) === WAYS.length + PRESETS.length, 'each with a drawing');
  check(await tile(page, 'Blank').evaluate((el) => el === document.activeElement), 'Blank has the focus: it is the default');
  check((await start(page).getByRole('button', { name: 'Close' }).count()) === 0, 'on the first visit there is no Close: there is no chart to go back to');
  same(await texts(page), [''], 'behind it, a blank chart');
  await page.screenshot({ path: path.join(OUT, 'start-first.png') });
  await page.keyboard.press('Escape');
  await closed(page);
  same(await texts(page), [''], 'closing it leaves the blank chart, as Blank does');
  check(await page.getByRole('button', { name: 'Undo' }).isDisabled(), 'with nothing to undo');
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check(await start(page).isVisible(), 'a blank chart saved is not a chart: the Start screen opens again');
  await tile(page, 'Blank').click();
  await closed(page);
  check(await page.getByRole('button', { name: 'Undo' }).isDisabled(), 'Blank on the first visit: nothing to undo');
  await page.keyboard.type('Stress');
  await page.waitForTimeout(450);
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check((await start(page).count()) === 0, 'once something is typed, the chart opens without the Start screen');
  same(await texts(page), ['Stress'], 'as it was left');

  /* ---------- the ⋯ menu ---------- */
  await page.getByRole('button', { name: 'More' }).click();
  const items = (await page.getByRole('menuitem').allTextContents()).map((t) => t.trim());
  check(items[0].startsWith('New chart…'), 'the ⋯ menu starts with New chart…');
  check(!items.some((t) => t.startsWith('Open a file')), 'and no longer has Open a file…: the Start screen does');
  check(items.some((t) => t.startsWith('Check the writing')) && items.some((t) => t.startsWith('AI settings')), 'it keeps Check the writing and AI settings');
  await page.keyboard.press('Escape');

  /* ---------- from the ⋯ menu ---------- */
  await withSample(page);
  await openStart(page);
  check((await start(page).getByRole('button', { name: 'Close' }).count()) === 1, 'opened from the menu, it has a Close button');
  await start(page).getByRole('button', { name: 'Close' }).click();
  await closed(page);
  check((await boxes(page)) === 5, 'which leaves the chart as it was');

  // A preset.
  await openStart(page);
  await tile(page, 'Cycle').click();
  await closed(page);
  check((await boxes(page)) === 4, 'a preset starts a chart of its shape');
  let c = await stored(page);
  check(!c.terms || Object.keys(c.terms).length === 0, 'the terms of the chart before go with it');
  check(!c.keepCase || c.keepCase.length === 0, 'and so do its texts kept as typed');
  await undo(page);
  c = await stored(page);
  check((await boxes(page)) === 5 && c.terms && c.terms.Insulin && (c.keepCase || []).length === 1, 'Undo brings the chart before back, with its terms and kept texts');

  // From notes.
  await openStart(page);
  await tile(page, 'From notes').click();
  await closed(page);
  same(await texts(page), [''], 'From notes: a blank chart');
  await page.waitForTimeout(150);
  check(
    await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label') === 'Notes for the AI to read'),
    'with the cursor in the notes for the AI to read',
  );
  await page.keyboard.type('Stress raises cortisol.');
  check((await page.getByLabel('Notes for the AI to read').inputValue()) === 'Stress raises cortisol.', 'so the notes can be typed or pasted at once');
  await undo(page);
  await undo(page);
  check((await boxes(page)) === 5, 'Undo brings the chart before back');

  // Open a file.
  const file = path.join(os.tmpdir(), 'start-test.mmd');
  fs.writeFileSync(file, 'graph TD\n  A[Heat] --> B[Sweating]\n  B --> C[Cooling]\n');
  await openStart(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null);
  await tile(page, 'Open a file').click();
  const picker = await chooser;
  check(!!picker, 'Open a file asks for a file');
  if (picker) {
    await picker.setFiles(file);
    await page.waitForTimeout(300);
    same(await texts(page), ['Heat', 'Sweating', 'Cooling'], 'and opens it as the chart');
    check((await start(page).count()) === 0, 'the Start screen has closed');
    await undo(page);
    check((await boxes(page)) === 5, 'Undo brings the chart before back');
  }

  // Paste Mermaid code.
  await openStart(page);
  await tile(page, 'Paste Mermaid code').click();
  await closed(page);
  const paste = page.getByLabel('Mermaid code to open');
  check(await paste.isVisible(), 'Paste Mermaid code shows the field to paste it in');
  check(await paste.evaluate((el) => el === document.activeElement), 'with the cursor in it');
  await paste.fill('graph TD\n  A[Cold] --> B[Shivering]');
  await page.getByRole('button', { name: 'Open this code' }).click();
  await page.waitForTimeout(300);
  check((await boxes(page)) === 2, 'the code opens as the chart');
  await undo(page);
  check((await boxes(page)) === 5, 'Undo brings the chart before back');

  // From a picture: without a key, the AI settings first; with one, the picture picker.
  await openStart(page);
  await tile(page, 'From a picture').click();
  check(await page.getByRole('dialog', { name: 'AI settings' }).isVisible(), 'From a picture without a key opens the AI settings first');
  await page.keyboard.press('Escape');
  await withSample(page, { 'chartdesign.openai.key': 'sk-test-start' });
  await openStart(page);
  const pictures = page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null);
  await tile(page, 'From a picture').click();
  const pic = await pictures;
  check(!!pic && (await pic.element().getAttribute('accept')) === 'image/*', 'with a key it asks for a picture');
  check((await start(page).count()) === 0 && (await boxes(page)) === 5, 'and leaves the chart as it is until one is read');

  /* ---------- small screens ---------- */
  for (const [name, width, height] of [
    ['iPad upright', 820, 1180],
    ['a narrow window', 375, 820],
  ]) {
    await page.setViewportSize({ width, height });
    await openStart(page);
    const ok = await start(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cards = [...el.querySelectorAll('.preset')].map((x) => x.getBoundingClientRect());
      return r.left >= 0 && r.right <= window.innerWidth && cards.every((x) => x.left >= r.left && x.right <= r.right && x.height >= 44);
    });
    check(ok, `${name}: the Start screen and its tiles fit across, each at least 44 px high`);
    const ways = await start(page).evaluate((el) => [...el.querySelectorAll('.preset')].slice(0, 5).every((x) => x.getBoundingClientRect().bottom <= window.innerHeight));
    check(ways, `${name}: the five ways in show without scrolling`);
    await page.screenshot({ path: path.join(OUT, `start-${width}.png`) });
    await start(page).getByRole('button', { name: 'Close' }).click();
    await closed(page);
  }

  check(errors.length === 0, errors.length ? `console errors: ${errors.join(' | ')}` : 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * End-to-end test of the presets: the Start screen (New chart) offers shapes to start from.
 * Drives the real app in Chromium.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/presets.cjs         # APP_URL and OUT_DIR can be overridden
 *
 * Needs Playwright with a Chromium browser available to `require('playwright')`.
 */
const { chromium } = require('playwright');
const { startWithSample } = require('./sample.cjs');
const fs = require('node:fs');
const path = require('node:path');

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

/** The list as lines: two spaces a level, the text, the label in brackets, links as "~ to". */
const list = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.list .li')].flatMap((li) => {
      const pad = '  '.repeat(Number(li.style.getPropertyValue('--d')));
      const row = li.querySelector('.li-row:not(.link)');
      const label = row.querySelector('.li-label');
      const own = `${pad}${row.querySelector('.li-text').value}${label && label.value ? ` (${label.value})` : ''}`;
      const links = [...li.querySelectorAll('.li-row.link')].map((l) => `${pad}  ~ ${l.querySelector('.li-link').textContent.replace('also to', '').trim()}`);
      return [own, ...links];
    }),
  );
const field = (page, text) => page.locator(`textarea[aria-label^="Item ${text},"]`);
const boxes = (page) => page.locator('.chart-svg [data-box]').count();
const arrows = (page) => page.locator('.chart-svg polyline.hit').count();
/** The chart as it is saved (a moment after the last change). */
const stored = async (page) => {
  await page.waitForTimeout(450);
  return page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
};
const dialog = (page) => page.getByRole('dialog', { name: 'New chart' });
const openChooser = async (page) => {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: /New chart/ }).click();
  await dialog(page).waitFor();
};
const card = (page, name) => dialog(page).getByRole('button', { name: new RegExp(`^${name}`) });
const pick = async (page, name) => {
  await openChooser(page);
  await card(page, name).click();
  await dialog(page).waitFor({ state: 'detached' });
};
/** The field with the cursor: its text, and whether all of it is selected. */
const focused = (page) =>
  page.evaluate(() => {
    const t = document.activeElement;
    return t && 'selectionStart' in t ? { text: t.value, all: t.selectionStart === 0 && t.selectionEnd === t.value.length && t.value.length > 0 } : null;
  });

const NAMES = ['Blank', 'From notes', 'From a picture', 'Open a file', 'Paste Mermaid code', 'Flow chart', 'Split and rejoin', 'Two pathways that meet', 'Causes and effects', 'Feedback loop', 'Decision path', 'Drug on a pathway', 'Cycle'];

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(URL);
  await startWithSample(page);
  check((await boxes(page)) === 5, 'the sample chart shows 5 boxes');

  /* ---------- the chooser ---------- */
  await openChooser(page);
  same(await dialog(page).locator('.preset .preset-name').allTextContents(), NAMES, 'New chart offers every way in (blank, notes, a picture, a file, Mermaid code), then eight presets');
  check((await dialog(page).locator('.preset .preset-thumb svg').count()) === NAMES.length, 'each has a drawing of its shape');
  const uses = await dialog(page).locator('.preset .preset-use').allTextContents();
  check(uses.length === NAMES.length && uses.every((u) => u.trim().length > 10), 'and a line on what it is for');
  check(await card(page, 'Blank').evaluate((el) => el === document.activeElement), 'the blank chart has the focus, so Enter starts one');
  const fits = await dialog(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= window.innerWidth && [...el.querySelectorAll('.preset')].every((c) => c.getBoundingClientRect().width >= 120);
  });
  check(fits, 'the chooser fits on the screen');
  await page.screenshot({ path: path.join(OUT, 'presets-chooser.png') });
  await page.keyboard.press('Escape');
  await dialog(page).waitFor({ state: 'detached' });
  check((await boxes(page)) === 5, 'Escape closes it and leaves the chart as it was');
  await openChooser(page);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await dialog(page).waitFor({ state: 'detached' });
  check((await boxes(page)) === 5, 'so does Close');

  /* ---------- split and rejoin ---------- */
  await pick(page, 'Split and rejoin');
  same(
    await list(page),
    [
      'Start',
      '  Path A',
      '    Step A1',
      '      Result A',
      '        Common end',
      '    Step A2',
      '      ~ Result A',
      '  Path B',
      '    Step B1',
      '      Result B',
      '        ~ Common end',
      '    Step B2',
      '      ~ Result B',
    ],
    'Split and rejoin: the list of the preset',
  );
  check((await boxes(page)) === 10 && (await arrows(page)) === 12, 'drawn with 10 boxes and 12 arrows');
  check((await page.getByLabel('Chart name (used as the file name)').inputValue()) === 'Untitled flowchart', 'the chart has no name yet');
  const centres = await page.evaluate(() => {
    const cx = (id) => {
      const r = document.querySelector(`.chart-svg [data-box="${id}"]`).getBoundingClientRect();
      return Math.round(r.left + r.width / 2);
    };
    return { top: cx('n1'), left: cx('n2'), right: cx('n3'), end: cx('n10') };
  });
  check(Math.abs(centres.top - centres.end) <= 1 && Math.abs(centres.left + centres.right - 2 * centres.top) <= 2, 'the branches mirror each other about the midline, and meet under the start');
  same(await focused(page), { text: 'Start', all: true }, 'the first box has the cursor, its sample text selected');
  await page.keyboard.type('Shock');
  check((await list(page))[0] === 'Shock', 'typing replaces the sample text');
  await field(page, 'Path A').click();
  await page.waitForTimeout(80);
  same(await focused(page), { text: 'Path A', all: true }, 'tapping another box selects its sample text too');
  await page.keyboard.type('Low volume');
  check((await list(page))[1] === '  Low volume', 'and typing replaces it');
  await field(page, 'Shock').click();
  await page.waitForTimeout(80);
  check((await focused(page)).all === false, 'a box that was typed over is not selected again');
  await page.screenshot({ path: path.join(OUT, 'presets-split.png') });

  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check((await list(page))[1] === '  Low volume', 'the chart is kept over a reload');
  await field(page, 'Path B').click();
  await page.waitForTimeout(80);
  same(await focused(page), { text: 'Path B', all: true }, 'and its untouched sample text is still selected on a tap');

  /* ---------- undo ---------- */
  await pick(page, 'Cycle');
  check((await boxes(page)) === 4 && (await arrows(page)) === 4, 'Cycle: 4 boxes, and the arrow back to the first');
  await page.locator('.chart-svg').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Undo' }).click();
  check((await boxes(page)) === 10 && (await list(page))[1] === '  Low volume', 'Undo brings the chart from before back');

  /* ---------- the other presets ---------- */
  await pick(page, 'Flow chart');
  same(await list(page), ['Start', '  Next step', '    Branch A', '      Result A', '    Branch B', '      Result B'], 'Flow chart: the list of the preset');

  await pick(page, 'Two pathways that meet');
  check((await boxes(page)) === 8 && (await arrows(page)) === 8, 'Two pathways that meet: 8 boxes, 8 arrows');
  let c = await stored(page);
  same(c.arrows.map((a) => !!a.up).filter(Boolean).length, 4, 'four of its arrows point up, to the shared boxes and the steps below them');
  const ys = await page.evaluate(() => ['n1', 'n4', 'n8'].map((id) => Math.round(document.querySelector(`.chart-svg [data-box="${id}"]`).getBoundingClientRect().top)));
  check(ys[0] < ys[1] && ys[1] < ys[2], 'the shared boxes are between the two starts');
  await page.screenshot({ path: path.join(OUT, 'presets-meeting.png') });

  await pick(page, 'Causes and effects');
  check((await boxes(page)) === 7 && (await arrows(page)) === 6, 'Causes and effects: 7 boxes, 6 arrows');

  await pick(page, 'Feedback loop');
  same(
    await list(page),
    ['Hypothalamus', '  Pituitary (Releasing hormone)', '    Target gland (Tropic hormone)', '      Hormone', '        ~ Hypothalamus', '        ~ Pituitary'],
    'Feedback loop: the list of the preset',
  );
  c = await stored(page);
  same(c.arrows.filter((a) => a.up).map((a) => a.kind), ['negative', 'negative'], 'the arrows back up inhibit');

  await pick(page, 'Decision path');
  same(
    await list(page),
    ['First question?', '  Second question? (Yes)', '    Result A (Yes)', '    Result B (No)', '  Result C (No)'],
    'Decision path: the list of the preset',
  );

  await pick(page, 'Drug on a pathway');
  c = await stored(page);
  same(c.arrows.filter((a) => a.side).map((a) => [a.side, a.kind, !!a.up]), [['right', 'negative', true]], 'Drug on a pathway: the drug is on the right of its step, and inhibits it');
  const row = await page.evaluate(() => ['n2', 'n5'].map((id) => Math.round(document.querySelector(`.chart-svg [data-box="${id}"]`).getBoundingClientRect().top)));
  check(row[0] === row[1], 'drawn in one row with it');

  /* ---------- blank ---------- */
  await openChooser(page);
  await page.keyboard.press('Enter');
  await dialog(page).waitFor({ state: 'detached' });
  same(await list(page), [''], 'Blank: one empty item');
  check(await page.getByLabel('Notes for the AI to read').isVisible(), 'with the notes open');

  /* ---------- small screens ---------- */
  for (const [name, width, height] of [
    ['iPad upright', 820, 1180],
    ['a narrow window', 375, 820],
  ]) {
    await page.setViewportSize({ width, height });
    await openChooser(page);
    const ok = await dialog(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cards = [...el.querySelectorAll('.preset')].map((c) => c.getBoundingClientRect());
      return r.left >= 0 && r.right <= window.innerWidth && document.documentElement.scrollWidth <= window.innerWidth && cards.every((c) => c.left >= r.left && c.right <= r.right && c.height >= 44);
    });
    check(ok, `${name}: the chooser and its cards fit across`);
    await page.screenshot({ path: path.join(OUT, `presets-${width}.png`) });
    await card(page, 'Cycle').scrollIntoViewIfNeeded();
    await card(page, 'Cycle').click();
    await dialog(page).waitFor({ state: 'detached' });
    check((await boxes(page)) === 4, `${name}: the last preset can be reached and chosen`);
  }

  check(errors.length === 0, errors.length ? `console errors: ${errors.join(' | ')}` : 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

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
const WRITE_TAB = { 'chartdesign.tab': 'write' };

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
};
const same = (got, want, msg) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  check(ok, ok ? msg : `${msg}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};

const texts = (page) => page.evaluate(() => [...document.querySelectorAll('.write .wl-text')].map((t) => t.value));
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
const code = (page) => page.getByRole('dialog', { name: 'Mermaid code' });
/** At least 44 px high and wide, for a finger. */
const big = async (loc) => {
  const b = await loc.boundingBox();
  return !!b && b.height >= 44 && b.width >= 44;
};
const undo = async (page) => {
  await page.locator('.chart-svg').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Undo' }).click();
};
/** The sample chart with a term and a text kept as typed, saved, on the Write tab; then the app loaded again. */
const withSample = (page, entries = {}) =>
  startWithSample(page, { ...WRITE_TAB, ...entries }, { ...SAMPLE, terms: { Insulin: { meaning: 'The hormone that lowers blood glucose' } }, keepCase: ['pH'] });

const WAYS = ['Blank', 'From notes', 'From a picture', 'From the clipboard', 'Open a file', 'Paste Mermaid code'];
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
  check((await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true', 'on the Write tab');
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
  // A chart with no box text, but terms and a name of its own, is a chart all the same.
  await startWithSample(page, WRITE_TAB, { ...SAMPLE, rows: [{ id: 'r1', boxes: [{ id: 'n1', text: '', style: {} }] }], arrows: [], terms: { Insulin: { meaning: 'A hormone' } } });
  check((await start(page).count()) === 0, 'a saved chart with terms but no box text opens as it was, without the Start screen');
  const kept = await stored(page);
  check(kept.terms && kept.terms.Insulin && kept.name === SAMPLE.name, 'its terms and name are still there');

  /* ---------- the ⋯ menu ---------- */
  await page.getByRole('button', { name: 'More' }).click();
  const items = (await page.getByRole('menuitem').allTextContents()).map((t) => t.trim());
  check(items[0].startsWith('New chart…'), 'the ⋯ menu starts with New chart…');
  check(!items.some((t) => t.startsWith('Open a file')), 'and no longer has Open a file…: the Start screen does');
  check(items.some((t) => t.startsWith('Check the writing')) && items.some((t) => t.startsWith('AI settings')), 'it keeps Check the writing and AI settings');
  check(items.length === 3, `and has just those three: New chart…, Check the writing, AI settings (${items.length})`);
  await page.keyboard.press('Escape');

  /* ---------- from the ⋯ menu ---------- */
  await withSample(page);
  await openStart(page);
  check((await start(page).getByRole('button', { name: 'Close' }).count()) === 1, 'opened from the menu, it has a Close button');
  check(await big(start(page).getByRole('button', { name: 'Close' })), 'at least 44 px for a finger');
  await start(page).getByRole('button', { name: 'Close' }).click();
  await closed(page);
  check((await boxes(page)) === 5, 'which leaves the chart as it was');

  // A preset, chosen while the Style tab is open.
  await page.getByRole('tab', { name: 'Style' }).click();
  await openStart(page);
  await tile(page, 'Cycle').click();
  await closed(page);
  check((await boxes(page)) === 4, 'a preset starts a chart of its shape');
  check((await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true', 'and opens it on Write');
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
  const paste = code(page).getByLabel('Mermaid code to open');
  check(await code(page).isVisible() && (await paste.isVisible()), 'Paste Mermaid code opens the Mermaid code at the field to paste it in');
  check(await paste.evaluate((el) => el === document.activeElement), 'with the cursor in it');
  await paste.fill('graph TD\n  A[Cold] --> B[Shivering]');
  for (const name of ['Copy', 'Close', 'Open this code'])
    check(await big(code(page).getByRole('button', { name, exact: true })), `the Mermaid code’s ${name} is at least 44 px for a finger`);
  await code(page).getByRole('button', { name: 'Open this code' }).click();
  await page.waitForTimeout(300);
  check((await boxes(page)) === 2, 'the code opens as the chart');
  check((await code(page).count()) === 0, 'and the Mermaid code closes, to show it');
  await undo(page);
  check((await boxes(page)) === 5, 'Undo brings the chart before back');

  /* ---------- Mermaid code, under Save ---------- */
  await page.getByRole('button', { name: 'Save' }).click();
  const saves = (await page.locator('.menu-list .menu-label').allTextContents()).map((t) => t.trim());
  check(saves.includes('Mermaid code…') && saves.includes('Mermaid code (.mmd)'), 'Save has Mermaid code…, and still the .mmd download');
  await page.getByRole('menuitem', { name: /^Mermaid code…/ }).click();
  await code(page).waitFor();
  const field = code(page).getByLabel('Mermaid code for this chart');
  const first = await field.inputValue();
  check(first.includes('High blood glucose') && first.includes('Hepatic glucose output'), 'it shows the chart’s code, with its boxes');
  check((await page.locator('.write').isVisible()) && (await page.locator('.write .wl-text').first().isEditable()), 'the list stays in view and can be edited while it is open');
  await field.click();
  await field.fill(first.replace('Hepatic glucose output', 'Liver glucose output'));
  await page.waitForTimeout(100);
  check((await texts(page)).includes('Liver glucose output'), 'a box changed in the code changes in the list');
  c = await stored(page);
  check(c.rows.flatMap((r) => r.boxes).some((b) => b.text === 'Liver glucose output'), 'and in the chart');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n%% a line of my own');
  check((await field.inputValue()).endsWith('%% a line of my own'), 'the code being typed is kept as it is typed');
  await field.fill('hello');
  await page.waitForTimeout(100);
  check((await code(page).locator('.error').count()) === 1, 'code that cannot be read says why');
  check((await texts(page)).includes('Liver glucose output') && (await boxes(page)) === 5, 'and changes nothing');
  await field.fill(first.replace('Hepatic glucose output', 'Liver glucose output'));
  await page.waitForTimeout(100);
  check((await code(page).locator('.error').count()) === 0, 'once it reads again, the error goes');
  // An edit in the list while the code is open.
  await page.locator('textarea[aria-label^="Item Blood glucose falls,"]').fill('Blood glucose drops');
  await page.waitForTimeout(100);
  check((await field.inputValue()).includes('Blood glucose drops'), 'a box changed in the list changes in the code');
  await page.locator('.chart-svg').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(100);
  check((await texts(page)).includes('Hepatic glucose output'), 'Undo takes back the edit made in the code in one step');
  check((await field.inputValue()).includes('Hepatic glucose output'), 'and the code shows it');
  await field.click();
  await page.keyboard.press('Escape');
  check((await code(page).count()) === 0, 'Escape closes the Mermaid code');
  await page.screenshot({ path: path.join(OUT, 'start-code.png') });

  // A %% cd: line that is not complete is refused: the chart keeps its name and settings, and the code typed stays, with why.
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('menuitem', { name: /^Mermaid code…/ }).click();
  await code(page).waitFor();
  const whole = await field.inputValue();
  const was = await stored(page);
  const broken = whole.replace(/^(%% cd:chart .*)\}$/m, '$1');
  check(broken !== whole, '(the code has a %% cd:chart line to break)');
  await field.click();
  await field.fill(broken);
  await page.waitForTimeout(100);
  check(((await code(page).locator('.error').textContent()) ?? '').includes('%% cd:'), 'a %% cd: line that is not complete is refused, and it says so');
  const now = await stored(page);
  check(now.name === was.name && JSON.stringify(now.settings) === JSON.stringify(was.settings), 'the chart keeps its name and settings');
  await code(page).locator('.hint').first().click();
  await page.waitForTimeout(100);
  check((await field.inputValue()) === broken && (await code(page).locator('.error').count()) === 1, 'leaving the code keeps what was typed, and why it was not read');
  const back = code(page).getByRole('button', { name: 'Show the chart’s code' });
  check(await big(back), 'Show the chart’s code is at least 44 px for a finger');
  await back.click();
  await page.waitForTimeout(100);
  const shown = await field.inputValue();
  check(shown === whole && (await code(page).locator('.error').count()) === 0, `Show the chart’s code puts the chart’s code back${shown === whole ? '' : `\n${shown.slice(0, 300)}\n---\n${whole.slice(0, 300)}`}`);
  await code(page).getByRole('button', { name: 'Close' }).click();

  // The Mermaid view of earlier versions, left open, is now Write.
  await withSample(page, { 'chartdesign.tab': 'mermaid' });
  check(
    (await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true' && (await page.locator('.write').isVisible()),
    'a saved Mermaid tab opens on Write',
  );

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
    const ways = await start(page).evaluate((el) => [...el.querySelectorAll('.preset')].slice(0, 6).every((x) => x.getBoundingClientRect().bottom <= window.innerHeight));
    check(ways, `${name}: the six ways in show without scrolling`);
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

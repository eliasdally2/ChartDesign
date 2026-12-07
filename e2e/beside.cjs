/**
 * End-to-end test of the flow chart beside an arrow: drives the real app in Chromium.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/beside.cjs            # APP_URL and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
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

/** The list as lines: two spaces a level, then the text. */
const list = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.list .li')].map((li) => `${'  '.repeat(Number(li.style.getPropertyValue('--d')))}${li.querySelector('.li-text').value}`),
  );
const field = (page, text) => page.locator(`textarea[aria-label^="Item ${text},"]`);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
/** The flow chart beside an arrow, as saved (the app saves a moment after a change). */
const sideChartOf = async (page) => {
  await page.waitForTimeout(700);
  return (await stored(page)).arrows.find((a) => a.sideChart)?.sideChart;
};
const ownBoxes = (page) => page.locator('.chart-svg g[data-part]');
const focusedText = (page) => page.evaluate(() => document.activeElement?.value);

/** Opens a chart as one that was saved: its rows of [id, text], and its arrows as [from, to]. */
const open = async (page, rows, arrows) => {
  await page.waitForTimeout(450);
  await page.evaluate(
    ({ rows, arrows }) => {
      const key = 'chartdesign:chart:v1';
      const base = JSON.parse(localStorage.getItem(key));
      const chart = {
        version: 1,
        name: 'Histamine and itch',
        settings: base.settings,
        rows: rows.map((r, i) => ({ id: `r${i + 1}`, boxes: r.map(([id, text]) => ({ id, text, style: {} })) })),
        arrows: arrows.map(([from, to, label], i) => ({ id: `e${i + 1}`, from, to, kind: 'default', label: label ?? '' })),
      };
      const write = () => localStorage.setItem(key, JSON.stringify(chart));
      window.addEventListener('pagehide', write);
      document.addEventListener('visibilitychange', write);
      write();
    },
    { rows, arrows },
  );
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  // The AI is asked nothing here; a request sent is held, unanswered.
  await page.route('https://api.openai.com/**', () => {});

  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  await open(
    page,
    [[['n1', 'Histamine']], [['n2', 'H1 receptor']], [['n3', 'Itch']]],
    [
      ['n1', 'n2', 'binds'],
      ['n2', 'n3', 'sensory nerves'],
    ],
  );
  same(await list(page), ['Histamine', '  H1 receptor', '    Itch'], 'a chart of three boxes');

  /* ---- making one ---- */
  await page.locator('.li', { has: field(page, 'H1 receptor') }).locator('.li-row:not(.link) .li-arrow').click();
  const card = page.locator('.arrow-card');
  await card.getByRole('button', { name: /Flow chart beside this arrow/ }).click();
  await page.locator('.beside-top').waitFor();
  check(await page.locator('.beside-title').innerText().then((t) => t.includes('Histamine → H1 receptor')), 'the arrow card makes a flow chart beside the arrow, and the list switches to it');
  same(await list(page), [''], 'it starts as one empty item');
  check((await focusedText(page)) === '', 'with the cursor in it');
  await page.keyboard.type('Antihistamine');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sedation');
  await page.keyboard.press('Tab');
  same(await list(page), ['Antihistamine', '  Sedation'], 'it is typed like the main list');
  await page.waitForTimeout(150);
  check((await page.locator('.chart-svg [data-box]').count()) === 3, 'the main chart keeps its three boxes');
  same(await ownBoxes(page).evaluateAll((gs) => gs.map((g) => g.textContent)), ['Antihistamine', 'Sedation'], 'and the new boxes are drawn beside the arrow');
  check((await page.locator('.chart-svg rect[stroke-dasharray]').count()) === 1, 'in a dashed frame');
  check((await page.locator('.chart-svg .sel-box').count()) >= 1, 'which is marked while it is being changed');
  const sc = await sideChartOf(page);
  check(sc && sc.rows.length === 2 && sc.arrows.length === 1, 'it is kept with its arrow, with its own arrow between its boxes');

  /* ---- arrows into the main chart ---- */
  const into = page.locator('.into-main');
  await into.getByLabel('From its box').selectOption({ label: 'Sedation' });
  await into.getByLabel('Type of the new arrow').selectOption({ label: '⊕ Stimulates' });
  await into.getByLabel('What it points at in the main chart').selectOption({ label: 'Itch' });
  await into.getByRole('button', { name: 'Add arrow' }).click();
  await into.getByLabel('From its box').selectOption({ label: 'Antihistamine' });
  await into.getByLabel('Type of the new arrow').selectOption({ label: '⊖ Inhibits' });
  await into.getByLabel('What it points at in the main chart').selectOption({ label: 'H1 receptor → Itch (sensory nerves)' });
  await into.getByRole('button', { name: 'Add arrow' }).click();
  same(
    await into.locator('.into-text').evaluateAll((ts) => ts.map((t) => t.textContent.replace(/\s+/g, ' ').trim())),
    ['Sedation to Itch', 'Antihistamine to the arrow H1 receptor → Itch (sensory nerves)'],
    'its boxes point into a box and into an arrow of the main chart',
  );
  const links = (await sideChartOf(page)).links;
  same(links.map((l) => [l.kind, !!l.toArrow]), [['positive', false], ['negative', true]], 'with their types');
  await page.waitForTimeout(150);
  check((await page.locator('.chart-svg line[stroke="#1a7f37"]').count()) > 0 && (await page.locator('.chart-svg line[stroke="#d1242f"]').count()) > 0, 'both are drawn, green and red');
  await page.screenshot({ path: path.join(OUT, 'beside.png') });
  await into.getByLabel('Type of the arrow from “Sedation”').selectOption({ label: '→ Points at' });
  check((await sideChartOf(page)).links[0].kind === 'default', 'an arrow’s type can be changed');

  /* ---- between the two lists ---- */
  await page.locator('.beside-head').getByRole('button', { name: 'Main chart' }).click();
  same(await list(page), ['Histamine', '  H1 receptor', '    Itch'], '“Main chart” goes back to the main list');
  await ownBoxes(page).filter({ hasText: 'Sedation' }).click();
  await page.locator('.beside-top').waitFor();
  // The tapped box is picked a moment after the list opens.
  await page.locator('.li.sel').waitFor({ timeout: 2000 }).catch(() => {});
  check((await page.locator('.li.sel').count()) === 1 && (await page.locator('.li.sel .li-text').inputValue()) === 'Sedation', 'a box of it tapped on the chart opens it, at that box');
  await page.locator('.chart-svg [data-box="n3"]').click();
  check((await page.locator('.beside-top').count()) === 0 && (await page.locator('.li.sel .li-text').inputValue()) === 'Itch', 'a box of the main chart tapped goes back to the main list, at that box');

  /* ---- taking it away, and back ---- */
  await page.locator('.li', { has: field(page, 'H1 receptor') }).locator('.li-row:not(.link) .li-arrow').click();
  await card.getByRole('button', { name: /Flow chart beside it \(2 boxes\)/ }).waitFor();
  await card.getByRole('button', { name: 'Remove the flow chart beside this arrow' }).click();
  await page.waitForTimeout(150);
  check((await ownBoxes(page).count()) === 0 && !(await sideChartOf(page)), 'Remove takes it away');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(150);
  check((await ownBoxes(page).count()) === 2 && (await sideChartOf(page)).links.length === 2, 'Undo brings it back, with its arrows');

  /* ---- in the file ---- */
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('menuitem', { name: /Mermaid code \(\.mmd\)/ }).click();
  const file = await (await download).path();
  const code = fs.readFileSync(file, 'utf8');
  check(code.includes('%% cd:beside '), 'the Mermaid file keeps it');
  const kept = path.join(OUT, 'beside.mmd');
  fs.copyFileSync(file, kept);
  await page.locator('input[type=file]:not([accept="image/*"])').setInputFiles(kept);
  await page.waitForTimeout(300);
  check((await ownBoxes(page).count()) === 2 && (await sideChartOf(page)).links.length === 2, 'and it opens again, with its arrows into the chart');

  /* ---- on an iPad held upright ---- */
  await page.setViewportSize({ width: 820, height: 1180 });
  await ownBoxes(page).filter({ hasText: 'Antihistamine' }).click();
  await page.locator('.beside-top').waitFor();
  const fits = await page.evaluate(() => {
    const el = document.querySelector('.list-scroll');
    return el.scrollWidth <= el.clientWidth + 1;
  });
  check(fits, 'its editor fits an iPad held upright, with nothing running off the side');
  await page.screenshot({ path: path.join(OUT, 'beside-ipad.png') });

  /* ---- Prepare, while it is open ---- */
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: /AI settings/ }).click();
  const settings = page.getByRole('dialog', { name: 'AI settings' });
  await page.getByLabel('OpenAI API key').fill('sk-proj-e2e-test-key-0000');
  await page.getByRole('button', { name: 'Save key' }).click();
  if (await settings.count()) await settings.getByRole('button', { name: 'Close' }).click();
  await ownBoxes(page).filter({ hasText: 'Antihistamine' }).click();
  await page.locator('.beside-top').waitFor();
  await page.getByRole('button', { name: 'Prepare' }).click();
  await page.getByRole('button', { name: 'Preparing…' }).waitFor();
  check((await page.locator('.beside-top').count()) === 0, 'Prepare goes back to the main list, which it makes again');
  same(await list(page), ['Histamine', '  H1 receptor', '    Itch'], 'the main list');
  await page.getByRole('button', { name: 'Stop' }).first().click();

  check(errors.length === 0, errors.length ? `console errors: ${errors.join(' | ')}` : 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

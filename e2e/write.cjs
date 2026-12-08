/**
 * End-to-end test of the Write tab, the chart written as a multi-level list,
 * on an iPad-sized touch screen. Chromium stands in for Safari here.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/write.cjs            # APP_URL and OUT_DIR can be overridden
 *
 * Needs Playwright with a Chromium browser available to `require('playwright')`.
 */
const { chromium } = require('playwright');
const { SAMPLE, startWithSample } = require('./sample.cjs');
const fs = require('node:fs');
const path = require('node:path');

const URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT = process.env.OUT_DIR || path.join(__dirname, '..', 'test-results');
fs.mkdirSync(OUT, { recursive: true });
const SAFARI_IPAD_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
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

/** The list as lines: two spaces a level, the arrow's sign, the text. */
const lines = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.write .wl')].map(
      (l) => `${'  '.repeat(Number(l.dataset.depth))}${l.querySelector('.wl-sign')?.textContent ?? ''}${l.querySelector('textarea').value}`,
    ),
  );
/** The "→ also to" lines under each line, as their text. */
const alsoTo = (page) => page.evaluate(() => [...document.querySelectorAll('.write .wl-also')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
const field = (page, text) => page.locator(`.write textarea[aria-label^="Item ${text},"]`);
const line = (page, text) => page.locator('.write .wl', { has: page.locator(`textarea[aria-label^="Item ${text},"]`) });
/** The id of the line whose field has the focus. */
const focusedLine = (page) => page.evaluate(() => document.activeElement?.closest('.wl')?.dataset.id ?? null);
const lineId = (page, text) => line(page, text).getAttribute('data-id');
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
const chartTexts = (page) => page.$$eval('.chart-svg [data-box]', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean));
const menu = async (page, name) => {
  await page.getByRole('button', { name: 'More' }).tap();
  await page.getByRole('menuitem', { name: new RegExp(name) }).tap();
};
/** A new, empty chart: New chart offers the presets, with the blank one first. */
const newChart = async (page) => {
  await menu(page, 'New chart');
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).tap();
};
/** Pastes text into the field that has the focus, as Notes or Word would. */
const paste = (page, text) =>
  page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
/** Whether the chart's selection outline is round the box with this id. */
const outlined = (page, id) =>
  page.evaluate((id) => {
    const sel = document.querySelector('.chart-svg .sel-box');
    const box = document.querySelector(`.chart-svg [data-box="${id}"]`);
    if (!sel || !box) return false;
    const [s, b] = [sel.getBBox(), box.getBBox()];
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    return x > s.x && x < s.x + s.width && y > s.y && y < s.y + s.height;
  }, id);

/** A, with B and C under it, D under B, and an arrow C → D labelled Feeds. */
const ABCD = {
  ...SAMPLE,
  name: 'Four boxes',
  rows: [
    { id: 'r1', boxes: [{ id: 'a', text: 'A', style: {} }] },
    { id: 'r2', boxes: [{ id: 'b', text: 'B', style: {} }, { id: 'c', text: 'C', style: {} }] },
    { id: 'r3', boxes: [{ id: 'd', text: 'D', style: {} }] },
  ],
  arrows: [
    { id: 'e1', from: 'a', to: 'b', kind: 'default', label: '' },
    { id: 'e2', from: 'a', to: 'c', kind: 'default', label: '' },
    { id: 'e3', from: 'b', to: 'd', kind: 'default', label: '' },
    { id: 'e4', from: 'c', to: 'd', kind: 'default', label: 'Feeds' },
  ],
};

const TIPS = [
  'Type a box and press Enter for the next one.',
  '→ puts an item under the one above it, with an arrow from it; ← takes it back out (Tab and Shift+Tab on a keyboard).',
  '⌄ opens an item’s arrows, label, look and place.',
  'While typing: start with + or - for stimulates or inhibits, (label) for a label, and A → B for a box under a box. ' +
    'A name already in the chart gets an arrow to that box.',
];

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: false,
    userAgent: SAFARI_IPAD_UA,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(URL);
  await startWithSample(page, WRITE_TAB);
  same(
    await page.getByRole('tab').evaluateAll((tabs) => tabs.map((t) => t.textContent.trim())),
    ['Write', 'Terms', 'Style', 'List'],
    'the tabs are Write, Terms, Style and List',
  );
  check((await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true', 'a saved Write tab opens on Write');

  /* ---- a new chart, typed ---- */
  await newChart(page);
  check(await page.locator('.write').isVisible(), 'a new chart from Write stays on Write');
  same(await lines(page), [''], 'a new chart is one empty line');
  check((await focusedLine(page)) !== null, 'with the cursor in it');
  same(await page.locator('.write-tips li').allTextContents(), TIPS, 'and the first-time tips under it');
  await page.keyboard.type('Blood glucose rises');
  await page.keyboard.press('Enter');
  same(await lines(page), ['Blood glucose rises', ''], 'Enter makes the next line at the same level');
  const second = await focusedLine(page);
  await page.getByRole('button', { name: 'One level in' }).tap();
  same(await lines(page), ['Blood glucose rises', '  ↓'], '→ puts it under the line above, with a plain arrow');
  check((await focusedLine(page)) === second, 'after → the cursor is still in that line');
  check((await page.getByRole('button', { name: 'One level in' }).count()) === 1, '← → show on one line only');
  await page.keyboard.type('Insulin release');
  await page.keyboard.press('Enter');
  await page.keyboard.type('+ Muscle uptake');
  await page.keyboard.press('Enter');
  same(await lines(page), ['Blood glucose rises', '  ↓Insulin release', '  ⊕Muscle uptake', '  ↓'], '“+ text” is an arrow that stimulates: ⊕');
  await page.waitForTimeout(300);
  same((await chartTexts(page)).sort(), ['Blood glucose rises', 'Insulin release', 'Muscle uptake'], 'the chart shows the three boxes');
  check((await page.locator('.write .wl-sign').first().getAttribute('aria-label')) === 'Arrow down', 'a sign says in words what it is');

  /* ---- Enter, Backspace, Tab and Alt+arrows ---- */
  await page.keyboard.press('Enter');
  same(await lines(page), ['Blood glucose rises', '  ↓Insulin release', '  ⊕Muscle uptake', ''], 'Enter on an empty sub-item: a level out');
  check((await page.locator('.toast').count()) === 0, 'with no notice: that is how a sub-list ends');
  await page.keyboard.press('Backspace');
  same(await lines(page), ['Blood glucose rises', '  ↓Insulin release', '  ⊕Muscle uptake'], 'Backspace in an empty line removes it');
  check((await focusedLine(page)) === (await lineId(page, 'Muscle uptake')), 'and the cursor goes to the line before');
  await page.keyboard.press('Shift+Tab');
  same(await lines(page), ['Blood glucose rises', '  ↓Insulin release', 'Muscle uptake'], 'Shift+Tab takes it out a level');
  await page.keyboard.press('Tab');
  same(await lines(page), ['Blood glucose rises', '  ↓Insulin release', '  ↓Muscle uptake'], 'Tab puts it back in');
  await page.keyboard.press('Alt+ArrowUp');
  same(await lines(page), ['Blood glucose rises', '  ↓Muscle uptake', '  ↓Insulin release'], 'Alt+↑ puts it before Insulin release');
  check((await focusedLine(page)) === (await lineId(page, 'Muscle uptake')), 'with the cursor still in it');

  /* ---- pasted lines and typed arrows ---- */
  const beforePaste = await lines(page);
  await paste(page, 'Glucagon\n\tLiver');
  same(
    await lines(page),
    ['Blood glucose rises', '  ↓Muscle uptake', '  ↓Glucagon', '    ↓Liver', '  ↓Insulin release'],
    'pasted lines keep their levels: Glucagon at level 2, Liver at level 3',
  );
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A2 → B2');
  await page.keyboard.press('Enter');
  const typed = await lines(page);
  const at = typed.indexOf('    ↓A2');
  check(at > 0 && typed[at + 1] === '      ↓B2', `“A2 → B2” makes B2 under A2 (${typed.join(' | ')})`);
  // The new line, the typing in it, its Enter and the paste are one Undo each.
  for (let k = 0; k < 4; k++) await page.locator('.topbar').getByRole('button', { name: 'Undo' }).tap();
  same(await lines(page), beforePaste, 'the top bar’s Undo takes them back, to the lines before the paste');

  /* ---- one look per level, buttons for fingers ---- */
  await field(page, 'Muscle uptake').tap();
  const look = (text) =>
    field(page, text).evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.fontSize, s.fontWeight];
    });
  same(await look('Blood glucose rises'), ['17px', '700'], 'level-1 text is 17 px bold');
  same(await look('Muscle uptake'), ['16px', '500'], 'level-2 text is 16 px medium');
  same(
    await line(page, 'Blood glucose rises').locator('.wl-bullet').evaluate((el) => [el.textContent, getComputedStyle(el).color]),
    ['●', 'rgb(36, 89, 214)'],
    'a level-1 line has a blue ●',
  );
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('.write button')]
      .filter((b) => !b.closest('.ask-box') && b.offsetParent !== null)
      .map((b) => ({ name: b.getAttribute('aria-label') || b.textContent.trim(), r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 44 - 0.5 || r.height < 44 - 0.5)
      .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  same(small, [], 'every button of the lines, and Add an item, is at least 44 × 44');
  check((await page.getByRole('button', { name: 'Move “Muscle uptake”' }).count()) === 1, 'each line has a grip');
  const toggle = page.getByRole('button', { name: 'Arrows and settings of “Muscle uptake”' });
  check((await toggle.getAttribute('aria-expanded')) === 'false', '⌄ starts closed');
  await toggle.tap();
  check((await toggle.getAttribute('aria-expanded')) === 'true', 'and opens when tapped');
  await toggle.tap();
  check((await toggle.getAttribute('aria-expanded')) === 'false', 'and closes again');

  /* ---- chart and list select each other ---- */
  await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
  const insulin = await lineId(page, 'Insulin release');
  await page.locator(`.chart-svg [data-box="${insulin}"]`).tap();
  const selected = await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id));
  same(selected, [insulin], 'a box tapped on the chart selects its line');
  check((await page.getByRole('button', { name: 'One level in' }).count()) === 1, 'which shows ← and →');
  await field(page, 'Blood glucose rises').tap();
  check(await outlined(page, await lineId(page, 'Blood glucose rises')), 'a line tapped selects its box on the chart');
  await page.screenshot({ path: path.join(OUT, 'write.png') });

  /* ---- a move that takes an arrow away: the notice, and Undo in it ---- */
  await startWithSample(page, WRITE_TAB, ABCD);
  same(await lines(page), ['A', '  ↓B', '    ↓D', '  ↓C'], 'a chart of four boxes');
  same(await alsoTo(page), ['→ also to D Feeds'], 'the other arrow out of C is shown under it, with its label');
  await field(page, 'D').tap();
  await page.getByRole('button', { name: 'One level out' }).tap();
  same(await lines(page), ['A', '  ↓B', '  ↓D', '  ↓C'], '← takes D out to level 2');
  await page.waitForTimeout(450);
  let c = await stored(page);
  check(c.rows.findIndex((r) => r.boxes.some((b) => b.id === 'd')) === c.rows.findIndex((r) => r.boxes.some((b) => b.id === 'c')), 'in the row of C');
  const toast = page.locator('.toast');
  same(await toast.locator('.toast-text').textContent(), '1 arrow went: C → D; they are now on the same level.', 'a notice says which arrow went');
  await page.screenshot({ path: path.join(OUT, 'write-notice.png') });
  await toast.getByRole('button', { name: 'Undo' }).tap();
  same(await lines(page), ['A', '  ↓B', '    ↓D', '  ↓C'], 'Undo in the notice gives back the lines');
  same(await alsoTo(page), ['→ also to D Feeds'], 'and the arrow from C to D with its label');
  await page.waitForTimeout(450);
  c = await stored(page);
  const feeds = c.arrows.find((a) => a.from === 'c' && a.to === 'd');
  check(!!feeds && feeds.label === 'Feeds', 'the chart has the arrow and its label again');
  check((await toast.count()) === 0, 'and the notice is gone');
  await field(page, 'D').tap();
  await page.getByRole('button', { name: 'One level out' }).tap();
  check(await toast.isVisible(), 'the notice comes again with the same move');
  await page.keyboard.type('x');
  same(await lines(page), ['A', '  ↓B', '  ↓Dx', '  ↓C'], 'typing goes on in the moved line');
  check((await toast.count()) === 0, 'and takes the notice down: its Undo was for the move only');

  /* ---- collapsing, and Show level ---- */
  await startWithSample(page, WRITE_TAB, ABCD);
  const hide = (text) => page.getByRole('button', { name: `Hide what is under “${text}”` });
  const reveal = (text) => page.getByRole('button', { name: `Show what is under “${text}”` });
  const level = (name) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name });
  check((await hide('A').getAttribute('aria-expanded')) === 'true', 'an item with sub-items has a triangle, open');
  check((await page.getByRole('button', { name: /what is under “C”/ }).count()) === 0, 'and an item without has none');
  const wide = await page.evaluate(() => [...document.querySelectorAll('.wl-fold')].map((e) => e.getBoundingClientRect().width));
  check(wide.every((w) => w >= 44), 'the triangles and their room are 44 wide');
  await hide('A').tap();
  same(await lines(page), ['A'], 'hiding A leaves its line only');
  same(await page.locator('.write .wl-hidden').allTextContents(), ['+3 hidden'], 'and says how many items are under it, at every level');
  check((await reveal('A').getAttribute('aria-expanded')) === 'false', 'its triangle is closed');
  same((await chartTexts(page)).filter((t) => /^[ABCD]$/.test(t)).sort(), ['A', 'B', 'C', 'D'], 'the chart still shows every box');
  await reveal('A').tap();
  same(await lines(page), ['A', '  ↓B', '    ↓D', '  ↓C'], 'opening A shows them again');
  await level('Level 1').tap();
  same(await lines(page), ['A'], 'Level 1 leaves the first level');
  check((await level('Level 1').getAttribute('aria-pressed')) === 'true', 'and is the one pressed');
  await level('All').tap();
  same(await lines(page), ['A', '  ↓B', '    ↓D', '  ↓C'], 'All shows every line');
  await level('Level 2').tap();
  same(await lines(page), ['A', '  ↓B', '  ↓C'], 'Level 2 leaves levels 1 and 2');
  same(await page.locator('.write .wl-hidden').allTextContents(), ['+1 hidden'], 'with B saying what it hides');
  await hide('A').tap();
  check((await level('Level 2').getAttribute('aria-pressed')) === 'false', 'folding by hand takes the button off');
  await level('Level 2').tap();
  await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
  await page.locator('.chart-svg [data-box="d"]').tap({ position: { x: 6, y: 6 } });
  await page.waitForTimeout(300);
  same(await lines(page), ['A', '  ↓B', '    ↓D', '  ↓C'], 'a box tapped on the chart whose line was hidden shows it');
  same(await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['d'], 'and selects it');
  await hide('B').tap();
  same(await lines(page), ['A', '  ↓B', '  ↓C'], 'B hidden again');
  await field(page, 'C').tap();
  await page.getByRole('button', { name: 'One level in' }).tap();
  await page.waitForTimeout(300);
  same(await lines(page), ['A', '  ↓B', '    ↓D', '    ↓C'], '→ under a collapsed item opens it, with the line shown under it');
  check((await hide('B').count()) === 1, 'and its triangle is open');
  await page.getByRole('tab', { name: 'Terms' }).tap();
  await page.getByRole('tab', { name: 'Write' }).tap();
  await hide('B').tap();
  await page.getByRole('tab', { name: 'Terms' }).tap();
  await page.getByRole('tab', { name: 'Write' }).tap();
  same(await lines(page), ['A', '  ↓B'], 'switching to Terms and back keeps what is folded');

  /* ---- a name already in the chart ---- */
  await startWithSample(page, WRITE_TAB, ABCD);
  const boxCount = (await chartTexts(page)).length;
  await field(page, 'C').tap();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'One level in' }).tap();
  await page.keyboard.type('Fee');
  check((await page.locator('.write .term-box').count()) === 0, 'no box of the chart starts with what is typed: no suggestion');
  await page.keyboard.type('ds');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('A');
  const suggest = page.locator('.write .term-box');
  same(await suggest.allTextContents(), ['A in the chart · draws an arrow to it'], 'a box elsewhere in the chart is offered, with its note');
  check((await suggest.first().boundingBox()).height >= 44, 'the suggestion is 44 tall');
  check((await page.evaluate(() => document.activeElement?.tagName)) === 'TEXTAREA', 'the field keeps the focus');
  await suggest.first().tap();
  await page.waitForTimeout(300);
  same(await lines(page), ['A', '  ↓B', '    ↓D', '  ↓C'], 'tapping it removes the line');
  same(await alsoTo(page), ['→ also to D Feeds', '→ also to A'], 'and shows the arrow under the parent');
  same((await chartTexts(page)).length, boxCount, 'no box is added to the chart');
  same(await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['c'], 'the parent line is selected');
  await startWithSample(page, WRITE_TAB, ABCD);
  await field(page, 'B').tap();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('A');
  check((await page.locator('.write .term-box').count()) === 0, 'a line with sub-items is not offered one');

  same(errors, [], 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

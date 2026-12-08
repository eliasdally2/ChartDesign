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
  'Hold ⠿ and drag to move an item with everything under it.',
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
  await toast.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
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

  /* ---- the item's panel: arrows out and in ---- */
  await startWithSample(page, WRITE_TAB);
  const opener = (start) => page.getByRole('button', { name: new RegExp(`^Arrows and settings of “${start}`) });
  /** The line of Pancreatic β-cells release insulin, by its text as its field names it: cut at 30 characters. */
  const INS = 'Pancreatic β-cells release in…';
  const panel = page.locator('.write .ip');
  /** The rows of a part of the open panel ('out' or 'into'), as their "→ box" or "← box". */
  const ends = (part) => panel.locator(`[data-part="${part}"] .ar-end`).evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  const signOf = (text) => line(page, text).locator('.wl-row > .wl-sign').textContent();
  /** An arrow as the chart saved it (a moment after a change). */
  const kindOf = async (id) => {
    await page.waitForTimeout(450);
    return (await stored(page)).arrows.find((a) => a.id === id);
  };
  const textField = () => page.evaluate(() => !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]'));
  await opener('Pancreatic').tap();
  check((await opener('Pancreatic').getAttribute('aria-expanded')) === 'true', '⌄ opens the item’s panel');
  check(
    await line(page, INS).getByRole('group', { name: /^Settings of “Pancreatic β-cells release/ }).isVisible(),
    'a panel named after the item, under its line',
  );
  check(!(await textField()), 'opening it brings up no keyboard: no text field has the focus');
  same(
    await panel.getByRole('heading').allTextContents(),
    ['Arrows out of “Pancreatic β-cells release in…”', 'Arrows into “Pancreatic β-cells release in…”'],
    'it lists the arrows out of the box, then those into it',
  );
  same(await ends('out'), ['→ Glucose uptake into muscle and fat', '→ Hepatic glucose output'], 'out: to its sub-items');
  same(await ends('into'), ['← High blood glucose'], 'into: from the line above');
  check((await panel.getByRole('button', { name: 'Done' }).count()) === 1, 'it has Done');
  await opener('Blood glucose falls').tap();
  check((await opener('Pancreatic').getAttribute('aria-expanded')) === 'false', 'opening another panel closes the first');
  same(await panel.count(), 1, 'one panel is open at a time');
  same(await ends('out'), [], 'Blood glucose falls has no arrow out');
  same(await ends('into'), ['← Glucose uptake into muscle and fat', '← Hepatic glucose output'], 'into it: from the line above first, then from another box');
  await opener('Blood glucose falls').tap();
  check((await panel.count()) === 0 && (await opener('Blood glucose falls').getAttribute('aria-expanded')) === 'false', '⌃ closes it');

  /* ---- an arrow's type ---- */
  await opener('Pancreatic').tap();
  const typeFrom = (name) => panel.getByRole('combobox', { name: `Type of the arrow from “${name}”` });
  same(
    await typeFrom('High blood glucose').locator('option').allTextContents(),
    ['↓ Plain', '⊕ Stimulates', '⊖ Inhibits', '· No arrow'],
    'the type is the iPad’s own picker: Plain, Stimulates, Inhibits, No arrow',
  );
  const red = () => page.locator('.chart-svg [stroke="#d1242f"]').count();
  const redBefore = await red();
  await typeFrom('High blood glucose').selectOption({ label: '⊖ Inhibits' });
  same(await signOf(INS), '⊖', '⊖ Inhibits on the arrow into the box turns its line’s sign to ⊖');
  await page.waitForTimeout(300);
  check((await kindOf('e1')).kind === 'negative' && (await red()) > redBefore, 'and the chart draws the arrow red');
  await typeFrom('High blood glucose').selectOption({ label: '· No arrow' });
  same(await signOf(INS), '·', '· No arrow gives ·');
  check((await panel.getByRole('switch').count()) === 2, 'an arrow not drawn has no Label switch');
  await typeFrom('High blood glucose').selectOption({ label: '↓ Plain' });
  same(await signOf(INS), '↓', '↓ Plain draws it again');

  /* ---- its label ---- */
  const rowFrom = (name) => panel.getByRole('group', { name: `Arrow from “${name}”` });
  const labelSwitch = rowFrom('High blood glucose').getByRole('switch', { name: 'Label' });
  check((await labelSwitch.getAttribute('aria-checked')) === 'false', 'an arrow with no label has its Label switch off');
  await labelSwitch.tap();
  check((await labelSwitch.getAttribute('aria-checked')) === 'true', 'Label turns on');
  same(
    await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
    'Label of the arrow from “High blood glucose”',
    'with its field ready to type in',
  );
  await page.keyboard.type('Raises');
  const lineLabel = line(page, INS).locator('.wl-label');
  same(
    await lineLabel.evaluate((el) => [el.textContent, getComputedStyle(el).fontStyle, getComputedStyle(el).color]),
    ['Raises', 'italic', 'rgb(104, 114, 128)'],
    'the label shows on the line in grey italics',
  );
  await page.waitForTimeout(300);
  check((await page.locator('.chart-svg text', { hasText: 'Raises' }).count()) > 0, 'and on the chart');
  await labelSwitch.tap();
  check((await labelSwitch.getAttribute('aria-checked')) === 'false', 'Label turns off');
  check((await lineLabel.count()) === 0 && (await kindOf('e1')).label === '', 'which takes the label away');
  await page.waitForTimeout(300);
  check((await page.locator('.chart-svg text', { hasText: 'Raises' }).count()) === 0, 'from the chart too');
  await labelSwitch.tap();
  await page.keyboard.type('Rai');
  const chip = panel.locator('.term-chip', { hasText: 'Raises' });
  check((await chip.count()) === 1, 'Raises is offered while typing a label again');
  await chip.tap();
  same((await kindOf('e1')).label, 'Raises', 'and tapping it gives the label');

  /* ---- ⋯: the rarer settings ---- */
  const moreFrom = panel.getByRole('button', { name: 'More for the arrow from “High blood glucose”' });
  check((await moreFrom.getAttribute('aria-expanded')) === 'false', '⋯ starts closed');
  await moreFrom.tap();
  check((await moreFrom.getAttribute('aria-expanded')) === 'true', 'and opens under its row');
  const dashes = () => page.locator('.chart-svg [stroke-dasharray]').count();
  const dashBefore = await dashes();
  await panel.getByRole('radio', { name: 'Dashed line' }).tap();
  await page.waitForTimeout(300);
  check((await kindOf('e1')).line?.dash === 'dashed' && (await dashes()) > dashBefore, '⋯ → Dashed makes the chart’s line dashed');
  const tooSmall = await page.evaluate(() =>
    [...document.querySelectorAll('.write .ip button, .write .ip select, .write .ip input')]
      .filter((b) => b.offsetParent !== null)
      .map((b) => ({ name: b.getAttribute('aria-label') || b.textContent.trim(), r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 44 - 0.5 || r.height < 44 - 0.5)
      .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  same(tooSmall, [], 'every button, picker and field of the panel is at least 44 × 44');
  await page.screenshot({ path: path.join(OUT, 'write-panel.png') });
  await opener('High blood glucose').tap();
  same(await ends('out'), ['→ Pancreatic β-cells release insulin'], 'the arrow is out of High blood glucose');
  await panel.getByRole('button', { name: 'More for the arrow to “Pancreatic β-cells release insulin”' }).tap();
  check((await panel.getByRole('radio', { name: 'Away from “High blood glucose”' }).getAttribute('aria-checked')) === 'true', 'it points away from it');
  await panel.getByRole('radio', { name: 'Toward “High blood glucose”' }).tap();
  same(await signOf(INS), '↑', 'Points → Toward turns the sign to ↑');
  same([await ends('out'), await ends('into')], [[], ['← Pancreatic β-cells release insulin']], 'and lists the arrow as into High blood glucose');

  /* ---- a box on an arrow, and an extra arrow removed ---- */
  await startWithSample(page, WRITE_TAB);
  await opener('Pancreatic').tap();
  await panel.getByRole('button', { name: 'More for the arrow to “Hepatic glucose output”' }).tap();
  await panel.getByRole('button', { name: '+ Put a box on this arrow' }).tap();
  same(
    await lines(page),
    [
      'High blood glucose',
      '  ↓Pancreatic β-cells release insulin',
      '    ⊕Glucose uptake into muscle and fat',
      '    ⊖',
      '      ↓Hepatic glucose output',
      '        ↓Blood glucose falls',
    ],
    '+ Put a box on this arrow adds a line between the two (Blood glucose falls goes a row down, under Hepatic glucose output)',
  );
  const made = await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id));
  check(made.length === 1 && made[0] === (await focusedLine(page)) && !['n2', 'n4'].includes(made[0]), 'the new box is selected, with the cursor in it');
  await startWithSample(page, WRITE_TAB);
  same(await alsoTo(page), ['→ also to Blood glucose falls'], 'Hepatic glucose output has another arrow');
  await opener('Hepatic glucose output').tap();
  const typeTo = panel.getByRole('combobox', { name: 'Type of the arrow to “Blood glucose falls”' });
  same(
    await typeTo.locator('option').allTextContents(),
    ['↓ Plain', '⊕ Stimulates', '⊖ Inhibits', '× Remove'],
    'an arrow to another box has × Remove instead of No arrow',
  );
  await typeTo.selectOption({ label: '× Remove' });
  same(await alsoTo(page), [], '× Remove takes the arrow away, and its → also to line');
  same(await ends('out'), [], 'and its row');
  check((await kindOf('e5')) === undefined, 'the chart has the arrow no more');
  check((await page.locator('.toast').count()) === 0, 'with no notice: Remove says what it does');

  /* ---- the joined line ---- */
  const JOINED = { ...SAMPLE, rows: SAMPLE.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => (b.id === 'n5' ? { ...b, joined: true } : b)) })) };
  await startWithSample(page, WRITE_TAB, JOINED);
  await opener('Blood glucose falls').tap();
  await panel.getByRole('button', { name: 'More for the arrow from “Hepatic glucose output”' }).tap();
  await panel.getByRole('button', { name: 'Label the joined line…' }).tap();
  await panel.getByRole('textbox', { name: 'Joined line label' }).fill('Both lower it');
  await page.waitForTimeout(300);
  check((await page.locator('.chart-svg text', { hasText: 'Both lower it' }).count()) > 0, '⋯ → Label the joined line… labels the line two arrows share');
  await startWithSample(page, WRITE_TAB);

  /* ---- a label tapped on a line ---- */
  await page.getByRole('button', { name: 'Label “GLUT4 translocation”: change it' }).tap();
  check((await opener('Glucose uptake').getAttribute('aria-expanded')) === 'true', 'tapping a line’s label opens its panel');
  same(
    await page.evaluate(() => [document.activeElement?.getAttribute('aria-label'), document.activeElement?.value]),
    ['Label of the arrow from “Pancreatic β-cells release insulin”', 'GLUT4 translocation'],
    'with that label’s field ready to type in',
  );
  await panel.getByRole('button', { name: 'Done' }).tap();
  check((await panel.count()) === 0, 'Done closes the panel');

  /* ---- a note box typed in the panel keeps the panel's line ---- */
  // A, with B → C → F and D → E under it; an arrow points up from F into E.
  const FAR = {
    ...SAMPLE,
    name: 'Far apart',
    rows: [
      { id: 'r1', boxes: [{ id: 'a', text: 'A', style: {} }] },
      { id: 'r2', boxes: [{ id: 'b', text: 'B', style: {} }, { id: 'd', text: 'D', style: {} }] },
      { id: 'r3', boxes: [{ id: 'c', text: 'C', style: {} }, { id: 'e', text: 'E', style: {} }] },
      { id: 'r4', boxes: [{ id: 'f', text: 'F', style: {} }] },
    ],
    arrows: [
      { id: 'e1', from: 'a', to: 'b', kind: 'default', label: '' },
      { id: 'e2', from: 'a', to: 'd', kind: 'default', label: '' },
      { id: 'e3', from: 'b', to: 'c', kind: 'default', label: '' },
      { id: 'e4', from: 'd', to: 'e', kind: 'default', label: '' },
      { id: 'e5', from: 'c', to: 'f', kind: 'default', label: '' },
      { id: 'e6', from: 'e', to: 'f', kind: 'default', label: '', up: true },
    ],
  };
  await startWithSample(page, WRITE_TAB, FAR);
  const level3 = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Level 3' });
  await level3.tap();
  const folded = ['A', '  ↓B', '    ↓C', '  ↓D', '    ↓E'];
  same(await lines(page), folded, 'Level 3 hides F, under C');
  await opener('E').tap();
  same(await ends('into'), ['← D', '← F'], 'E has an arrow into it from F, whose line is hidden');
  await panel.getByRole('button', { name: 'More for the arrow from “F”' }).tap();
  await panel.getByRole('button', { name: 'Note box beside the label' }).tap();
  const noteField = panel.getByRole('textbox', { name: 'Text of the note box beside the label' });
  await noteField.tap();
  await page.keyboard.type('Far note');
  await page.waitForTimeout(500);
  same(await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['e'], 'typing in a note box of that arrow keeps E’s line selected');
  same(await lines(page), folded, 'leaves C folded, with F hidden');
  check((await level3.getAttribute('aria-pressed')) === 'true', 'with Level 3 still pressed');
  same(
    await page.evaluate(() => [document.activeElement?.getAttribute('aria-label'), document.activeElement?.value]),
    ['Text of the note box beside the label', 'Far note'],
    'and the note field keeps the focus',
  );
  check(
    await noteField.evaluate((el) => {
      const [r, s] = [el.getBoundingClientRect(), document.querySelector('.write-scroll').getBoundingClientRect()];
      return r.top >= s.top && r.bottom <= s.bottom;
    }),
    'in view',
  );

  /* ---- the panel: new arrows ---- */
  await startWithSample(page, WRITE_TAB);
  const topUndo = () => page.locator('.topbar').getByRole('button', { name: 'Undo' }).tap();
  const selLines = () => page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id));
  /** Whether the element is wholly inside the list's scrolling part. */
  const inView = (loc) =>
    loc.evaluate((el) => {
      const [r, s] = [el.getBoundingClientRect(), document.querySelector('.write-scroll').getBoundingClientRect()];
      return r.height > 0 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1;
    });
  /** The buttons, pickers and fields of the open panel smaller than 44 × 44. */
  const panelSmall = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.write .ip button, .write .ip select, .write .ip input')]
        .filter((b) => b.offsetParent !== null)
        .map((b) => ({ name: b.getAttribute('aria-label') || b.textContent.trim(), r: b.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 - 0.5 || r.height < 44 - 0.5)
        .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
    );
  await opener('Glucose uptake').tap();
  same(
    await panel
      .locator(':scope > section > button, :scope > section > h3')
      .evaluateAll((els) => els.map((e) => e.textContent.replace(/[▸\s]+$/, '').trim())),
    [
      'Arrows out of “Glucose uptake into muscle an…”',
      '+ Arrow to another box',
      'Arrows into “Glucose uptake into muscle an…”',
      '+ Arrow from another box',
      'Box look',
      'Place, or delete',
    ],
    'the panel’s parts, in order: arrows out, + Arrow to, arrows in, + Arrow from, Box look, Place or delete',
  );
  const addTo = panel.getByRole('button', { name: '+ Arrow to another box' });
  check((await addTo.getAttribute('aria-expanded')) === 'false', '+ Arrow to another box starts closed');
  await addTo.tap();
  const nameField = panel.getByRole('textbox', { name: 'Type the name of a box' });
  check((await addTo.getAttribute('aria-expanded')) === 'true' && (await nameField.isVisible()), 'and opens a field to type the name of a box');
  same(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Type the name of a box', 'ready to type in');
  check((await panel.getByRole('button', { name: 'Pick on the chart' }).count()) === 1, 'with Pick on the chart beside it');
  await page.keyboard.type('glu');
  const choices = panel.locator('.ip-choice');
  same(
    await choices.evaluateAll((els) => els.map((e) => [e.textContent.replace(/\s+/g, ' ').trim(), e.disabled])),
    [
      ['High blood glucose', false],
      ['Hepatic glucose output same level', true],
      ['Blood glucose falls already joined', true],
    ],
    'typing part of a name offers those boxes; one in its own row, or already joined to it, greyed with why',
  );
  check((await choices.first().boundingBox()).height >= 44, 'each choice is 44 tall');
  await choices.first().tap();
  same(await ends('out'), ['→ Blood glucose falls', '→ High blood glucose'], 'choosing one adds a row in Arrows out');
  same(await alsoTo(page), ['→ also to High blood glucose', '→ also to Blood glucose falls'], 'and a → also to line under the item');
  check((await nameField.count()) === 0 && (await addTo.getAttribute('aria-expanded')) === 'false', 'and closes the field');
  await topUndo();
  same([await ends('out'), await alsoTo(page)], [['→ Blood glucose falls'], ['→ also to Blood glucose falls']], 'one Undo takes the new arrow away');

  await panel.getByRole('button', { name: '+ Arrow from another box' }).tap();
  await panel.getByRole('button', { name: 'Pick on the chart' }).tap();
  check(/should come from/.test(await page.locator('.write-banner').textContent()), 'Pick on the chart asks for the box the arrow comes from');
  await page.locator('.chart-svg [data-box="n1"]').tap();
  same(await ends('into'), ['← Pancreatic β-cells release insulin', '← High blood glucose'], 'tapping a box on the chart adds a row in Arrows into');
  check((await page.locator('.write-banner').count()) === 0, 'and the picking ends');
  same(await selLines(), ['n3'], 'with the panel’s line still selected');

  /* ---- the panel: the box's look ---- */
  const lookBtn = panel.getByRole('button', { name: 'Box look' });
  check((await lookBtn.getAttribute('aria-expanded')) === 'false', 'Box look starts closed');
  await lookBtn.tap();
  check((await lookBtn.getAttribute('aria-expanded')) === 'true', 'and opens when tapped');
  await panel.locator('.color-field', { hasText: 'Fill' }).locator('input').fill('#fde68a');
  await page.waitForTimeout(300);
  check((await page.locator('.chart-svg [data-box="n3"] [fill="#fde68a"]').count()) > 0, 'a fill colour picked there fills the box on the chart');

  /* ---- the panel: its place ---- */
  const placeBtn = panel.getByRole('button', { name: 'Place, or delete' });
  check((await placeBtn.getAttribute('aria-expanded')) === 'false', 'Place, or delete starts closed');
  await placeBtn.tap();
  check((await placeBtn.getAttribute('aria-expanded')) === 'true', 'and opens when tapped');
  same(await panelSmall(), [], 'every button, picker and field of Box look and Place is at least 44 × 44');
  await page.screenshot({ path: path.join(OUT, 'write-panel-place.png') });
  const PAN = 'Pancreatic β-cells release in…';
  const places = () =>
    panel
      .getByRole('radiogroup', { name: 'Place' })
      .getByRole('radio')
      .evaluateAll((els) => els.map((e) => [e.textContent.replace(/\s+/g, ' ').trim(), e.getAttribute('aria-checked'), e.disabled]));
  same(
    await places(),
    [
      [`Under “${PAN}”`, 'true', false],
      [`Left of “${PAN}”`, 'false', false],
      [`Right of “${PAN}”`, 'false', false],
    ],
    'Place: under its parent, or left or right of it',
  );
  await panel.getByRole('radio', { name: /^Left of/ }).tap();
  same(
    await lines(page),
    [
      'High blood glucose',
      '  ↓Pancreatic β-cells release insulin',
      '    ←Glucose uptake into muscle and fat',
      '      ↓Blood glucose falls',
      '    ⊖Hepatic glucose output',
    ],
    'Left of puts it beside its parent: its sign is ←',
  );
  check((await panel.getByRole('radio', { name: /^Left of/ }).getAttribute('aria-checked')) === 'true', 'Left of is now the one checked');
  await page.waitForTimeout(450);
  same((await stored(page)).rows[1].boxes.map((b) => b.id), ['n3', 'n2'], 'on the chart the two boxes are in one row');
  same(
    await page.locator('.toast .toast-text').textContent(),
    '1 arrow went: Hepatic glucose output → Blood glucose falls; they are now on the same level.',
    'the arrow that had to go is told, with Undo',
  );
  await opener('Hepatic').tap();
  await panel.getByRole('button', { name: 'Place, or delete' }).tap();
  const leftOf = panel.getByRole('radio', { name: /^Left of/ });
  check(await leftOf.isDisabled(), 'another item cannot go left of a box that has one on its left');
  same(await leftOf.getAttribute('title'), `“${PAN}” has a box on its left already`, 'and says why');
  await opener('Glucose uptake').tap();
  await panel.getByRole('button', { name: 'Place, or delete' }).tap();
  await panel.getByRole('radio', { name: /^Under/ }).tap();
  same(
    await lines(page),
    [
      'High blood glucose',
      '  ↓Pancreatic β-cells release insulin',
      '    ⊕Glucose uptake into muscle and fat',
      '      ↓Blood glucose falls',
      '    ⊖Hepatic glucose output',
    ],
    'Under brings it back under its parent',
  );
  check((await panel.getByRole('radiogroup', { name: 'Place' }).count()) === 1, 'the panel stays open, at Place');
  await opener('High blood glucose').tap();
  await panel.getByRole('button', { name: 'Place, or delete' }).tap();
  check((await panel.getByRole('radiogroup', { name: 'Place' }).count()) === 0, 'a level-1 item has no Place');

  /* ---- the panel: deleting ---- */
  /** A, with B and E under it, and C and D under B. */
  const TWO = {
    ...SAMPLE,
    name: 'Two under B',
    rows: [
      { id: 'r1', boxes: [{ id: 'a', text: 'A', style: {} }] },
      { id: 'r2', boxes: [{ id: 'b', text: 'B', style: {} }, { id: 'e', text: 'E', style: {} }] },
      { id: 'r3', boxes: [{ id: 'c', text: 'C', style: {} }, { id: 'd', text: 'D', style: {} }] },
    ],
    arrows: [
      { id: 'e1', from: 'a', to: 'b', kind: 'default', label: '' },
      { id: 'e2', from: 'a', to: 'e', kind: 'default', label: '' },
      { id: 'e3', from: 'b', to: 'c', kind: 'default', label: '' },
      { id: 'e4', from: 'b', to: 'd', kind: 'default', label: '' },
    ],
  };
  await startWithSample(page, WRITE_TAB, TWO);
  const all = ['A', '  ↓B', '    ↓C', '    ↓D', '  ↓E'];
  same(await lines(page), all, 'a chart where B has two sub-items');
  const openDelete = async (text) => {
    await opener(text).tap();
    await panel.getByRole('button', { name: 'Place, or delete' }).tap();
    await panel.getByRole('button', { name: `Delete “${text}”` }).tap();
  };
  await openDelete('E');
  same(await lines(page), ['A', '  ↓B', '    ↓C', '    ↓D'], 'Delete on an item with no sub-items deletes it at once');
  same(await selLines(), ['d'], 'and selects the line before it');
  check((await panel.count()) === 0, 'its panel goes with it');
  await topUndo();
  same(await lines(page), all, 'Undo brings it back');
  await openDelete('B');
  same(
    await panel.locator('.ip-delete button').allTextContents(),
    ['Delete only this one: its sub-items move up a level', 'Delete it with its 2 sub-items', 'Cancel'],
    'with sub-items it asks first',
  );
  same(await lines(page), all, 'and deletes nothing yet');
  await panel.getByRole('button', { name: 'Cancel' }).tap();
  check((await panel.locator('.ip-delete').count()) === 0 && (await lines(page)).length === 5, 'Cancel leaves it');
  await panel.getByRole('button', { name: 'Delete “B”' }).tap();
  await panel.getByRole('button', { name: 'Delete only this one: its sub-items move up a level' }).tap();
  same(await lines(page), ['A', '  ↓C', '  ↓D', '  ↓E'], 'Delete only this one keeps its sub-items, a level up');
  same(await selLines(), ['a'], 'and selects the line before it');
  check((await toast.count()) === 0, 'with no notice: no arrow had to go');
  await topUndo();
  same(await lines(page), all, 'Undo brings it back');
  await openDelete('B');
  await panel.getByRole('button', { name: 'Delete it with its 2 sub-items' }).tap();
  same(await lines(page), ['A', '  ↓E'], 'Delete it with its 2 sub-items removes all three');
  await topUndo();
  same(await lines(page), all, 'Undo brings them back');

  // With an arrow from E to C as well: C comes up into the row of E, so that arrow has to go.
  await startWithSample(page, WRITE_TAB, { ...TWO, arrows: [...TWO.arrows, { id: 'e5', from: 'e', to: 'c', kind: 'default', label: '' }] });
  same(await alsoTo(page), ['→ also to C'], 'with an arrow from E to C too');
  await openDelete('B');
  await panel.getByRole('button', { name: 'Delete only this one: its sub-items move up a level' }).tap();
  same([await lines(page), await alsoTo(page)], [['A', '  ↓C', '  ↓D', '  ↓E'], []], 'Delete only this one brings C up beside E: the arrow from E to C goes');
  same(await toast.locator('.toast-text').textContent(), '1 arrow went: E → C; they are now on the same level.', 'and a notice says so');
  await toast.getByRole('button', { name: 'Undo' }).tap();
  same([await lines(page), await alsoTo(page)], [all, ['→ also to C']], 'Undo in the notice gives back B and the arrow from E to C');

  // A Delete that is greyed says why, in words: the iPad shows no title.
  await openDelete('A');
  const withAll = panel.getByRole('button', { name: /^Delete it with its 4 sub-items/ });
  check(await withAll.isDisabled(), 'deleting A with everything under it would leave the chart empty: greyed');
  same(await withAll.locator('.ip-why').textContent(), 'That would leave the chart empty', 'and says so in words');
  check(await withAll.locator('.ip-why').isVisible(), 'shown');
  const ONE = { ...SAMPLE, name: 'One box', rows: [{ id: 'r1', boxes: [{ id: 'a', text: 'A', style: {} }] }], arrows: [] };
  await startWithSample(page, WRITE_TAB, ONE);
  await opener('A').tap();
  await panel.getByRole('button', { name: 'Place, or delete' }).tap();
  const delOnly = panel.getByRole('button', { name: /^Delete “A”/ });
  check(await delOnly.isDisabled(), 'the chart’s only box cannot be deleted');
  same(await delOnly.locator('.ip-why').textContent(), 'It is the only box in the chart', 'and says so in words');
  check(await delOnly.locator('.ip-why').isVisible(), 'shown');

  /* ---- All settings on the chart's toolbar ---- */
  await startWithSample(page, WRITE_TAB);
  await opener('High blood glucose').tap();
  // Away from the toolbar of the box just selected, which can cover others.
  await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
  await page.locator('.chart-svg [data-box="n4"]').tap();
  await page.locator('.sel-bar').getByRole('button', { name: 'All settings', exact: true }).tap();
  await page.waitForTimeout(400);
  check((await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true', 'All settings on the chart’s toolbar stays on Write');
  check((await opener('Hepatic').getAttribute('aria-expanded')) === 'true', 'and opens that box’s panel');
  check((await panel.getByRole('button', { name: 'Box look' }).getAttribute('aria-expanded')) === 'true', 'at Box look');
  check(await inView(panel.locator('.look')), 'in view');

  same(errors, [], 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

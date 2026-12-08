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
  // The List is gone: a List tab saved by an earlier version opens Write.
  await startWithSample(page, { 'chartdesign.tab': 'list' });
  check(
    (await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true' && (await page.locator('.write').isVisible()),
    'a stored List tab opens Write',
  );
  await startWithSample(page, WRITE_TAB);
  same(
    await page.getByRole('tab').evaluateAll((tabs) => tabs.map((t) => t.textContent.trim())),
    ['Write', 'Terms', 'Style'],
    'the tabs are Write, Terms and Style',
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
  // Muscle uptake has Insulin release under it: ↓ leaves it from the end of its text only.
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowDown');
  check((await focusedLine(page)) === (await lineId(page, 'Insulin release')), '↓ at the end of a field goes to the line below');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  check((await focusedLine(page)) === (await lineId(page, 'Muscle uptake')), '↑ at the start of a field goes to the line above');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  check((await focusedLine(page)) === (await lineId(page, 'Muscle uptake')), '↓ in the middle of the text stays in the field');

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
  await page.waitForTimeout(450);
  const termsBefore = (await stored(page)).textList;
  await field(page, 'D').tap();
  await page.getByRole('button', { name: 'One level out' }).tap();
  same(await lines(page), ['A', '  ↓B', '  ↓D', '  ↓C'], '← takes D out to level 2');
  await page.waitForTimeout(450);
  let c = await stored(page);
  check(c.rows.findIndex((r) => r.boxes.some((b) => b.id === 'd')) === c.rows.findIndex((r) => r.boxes.some((b) => b.id === 'c')), 'in the row of C');
  check((c.textList ?? '').includes('Feeds'), 'the label of the arrow that went stays as a term');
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
  same(c.textList, termsBefore, 'and its terms are as before the move');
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
  await field(page, 'C').evaluate((el) => {
    el.typedIn = true;
  });
  await page.getByRole('button', { name: 'One level in' }).tap();
  await page.waitForTimeout(300);
  same(await lines(page), ['A', '  ↓B', '    ↓D', '    ↓C'], '→ under a collapsed item opens it, with the line shown under it');
  check((await hide('B').count()) === 1, 'and its triangle is open');
  check(
    await page.evaluate(() => document.activeElement?.typedIn === true),
    'the field typed in keeps the focus: the same field, never taken off the page (the iPad keeps its keyboard)',
  );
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
  const drawnBefore = await page.locator('.chart-svg polyline.hit').count();
  /** The lines without their signs: where each box is. */
  const shape = () => page.evaluate(() => [...document.querySelectorAll('.write .wl')].map((l) => `${'  '.repeat(Number(l.dataset.depth))}${l.querySelector('textarea').value}`));
  const shapeBefore = await shape();
  await typeFrom('High blood glucose').selectOption({ label: '⊖ Inhibits' });
  same(await signOf(INS), '⊖', '⊖ Inhibits on the arrow into the box turns its line’s sign to ⊖');
  await page.waitForTimeout(300);
  check((await kindOf('e1')).kind === 'negative' && (await red()) > redBefore, 'and the chart draws the arrow red');
  await typeFrom('High blood glucose').selectOption({ label: '· No arrow' });
  same(await signOf(INS), '·', '· No arrow gives ·');
  await page.waitForTimeout(300);
  check((await page.locator('.chart-svg polyline.hit').count()) === drawnBefore - 1, 'and the chart draws no line');
  same(await shape(), shapeBefore, 'the box keeps its place');
  check((await panel.getByRole('switch').count()) === 2, 'an arrow not drawn has no Label switch');
  await typeFrom('High blood glucose').selectOption({ label: '↓ Plain' });
  same(await signOf(INS), '↓', '↓ Plain draws it again');
  await page.waitForTimeout(300);
  check((await page.locator('.chart-svg polyline.hit').count()) === drawnBefore, 'on the chart too');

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
  await panel.getByRole('radio', { name: 'Blue' }).tap();
  await panel.getByRole('button', { name: 'Thick' }).tap();
  const e1 = await kindOf('e1');
  same([e1.color, e1.line], ['#1f6feb', { dash: 'dashed', width: 2.6 }], 'colour, dashes and thickness are the arrow’s own');
  check((await page.locator('.chart-svg [stroke="#1f6feb"]').count()) > 0, 'the chart draws the arrow in blue');
  check(
    (await line(page, INS).locator('.wl-row > .wl-sign').evaluate((el) => getComputedStyle(el).color)) === 'rgb(31, 111, 235)',
    'and the line’s sign takes its colour',
  );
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
  // On a touch screen a field is 16 px or more, so iOS does not zoom in on it as it takes the focus.
  same(
    await page.evaluate(() => {
      const size = (el) => parseFloat(getComputedStyle(el).fontSize);
      return {
        touch: matchMedia('(pointer: coarse)').matches,
        label: size(document.activeElement) >= 16,
        level3: size(document.querySelector('.write textarea[aria-label^="Item Glucose uptake"]')) >= 16,
        level1: size(document.querySelector('.write textarea[aria-label^="Item High blood glucose"]')),
      };
    }),
    { touch: true, label: true, level3: true, level1: 17 },
    'on a touch screen the label’s field and a level-3 line’s are 16 px or more; level 1 keeps 17',
  );
  // Points turns the arrow round: its row goes from Arrows into to Arrows out, drawn anew there.
  await panel.getByRole('button', { name: 'More for the arrow from “Pancreatic β-cells release insulin”' }).tap();
  await page.evaluate(() => document.activeElement?.blur());
  await panel.getByRole('radio', { name: /^Away from/ }).tap();
  check(
    (await ends('out')).includes('→ Pancreatic β-cells release insulin'),
    'Points → Away from moves the labelled arrow to Arrows out',
  );
  check(
    !/^Label of the arrow/.test((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) ?? ''),
    'and its Label field does not take the focus again: it did once, when the label was tapped',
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
  check(await page.getByRole('button', { name: 'No arrow can come from “Hepatic glucose output”' }).isDisabled(), 'a box on the same level cannot be picked in the list');
  await page.locator('.chart-svg [data-box="n4"]').tap();
  same(
    [await page.locator('.toast .toast-text').textContent(), await page.locator('.write-banner').count()],
    ['Those two boxes are on the same level, so no arrow can run between them.', 1],
    'nor tapped on the chart: it is refused, with a note, and the picking goes on',
  );
  await page.keyboard.press('Escape');
  check((await page.locator('.write-banner').count()) === 0, 'Escape stops drawing the arrow');
  const pickFrom = async () => {
    await panel.getByRole('button', { name: '+ Arrow from another box' }).tap();
    await panel.getByRole('button', { name: 'Pick on the chart' }).tap();
  };
  await pickFrom();
  await page.locator('.write-banner').getByRole('button', { name: 'Cancel' }).tap();
  check((await page.locator('.write-banner').count()) === 0, 'and so does Cancel in its banner');
  await pickFrom();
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
  check(await panel.getByRole('radio', { name: /^Right of/ }).isEnabled(), 'but it can go on its right, where there is room');
  // The arrow of the box now beside its parent.
  const hits = () => page.locator('.chart-svg polyline.hit').count();
  const sideArrow = async () => (await kindOf('e2')) ?? {};
  const GLU = 'Glucose uptake into muscle an…';
  await opener('Glucose uptake').tap();
  same(
    await ends('into'),
    ['← Pancreatic β-cells release insulin', '← High blood glucose'],
    'a box beside another has its arrow from it in its panel, with its other arrows',
  );
  await panel.getByRole('button', { name: 'More for the arrow from “Pancreatic β-cells release insulin”' }).tap();
  check(
    (await panel.getByRole('button', { name: /Note box/ }).count()) === 0 && (await panel.getByRole('button', { name: /Flow chart beside/ }).count()) === 0,
    'its ⋯ offers no note boxes and no flow chart beside: there is no room for them between the two',
  );
  const sideType = panel.getByRole('combobox', { name: 'Type of the arrow from “Pancreatic β-cells release insulin”' });
  const hitsBefore = await hits();
  await sideType.selectOption({ label: '· No arrow' });
  check((await sideArrow()).hidden === true && (await hits()) === hitsBefore - 1, '· No arrow draws no line');
  same((await stored(page)).rows[1].boxes.map((b) => b.id), ['n3', 'n2'], 'and the box stays beside it');
  await sideType.selectOption({ label: '⊕ Stimulates' });
  const back = await sideArrow();
  same(
    [back.side, !!back.hidden, back.kind, await signOf(GLU), await line(page, GLU).locator('.wl-row > .wl-sign').evaluate((el) => getComputedStyle(el).color)],
    ['left', false, 'positive', '←', 'rgb(26, 127, 55)'],
    '⊕ Stimulates brings back a green arrow to it',
  );
  await panel.getByRole('radio', { name: /^Away from/ }).tap();
  check((await sideArrow()).up === true && (await signOf(GLU)) === '→', 'Away from turns the arrow round: it points from the box to its parent, →');
  await panel.getByRole('radio', { name: /^Toward/ }).tap();
  check(!(await sideArrow()).up && (await signOf(GLU)) === '←', 'and Toward back');
  await panel.getByRole('button', { name: 'Done' }).tap();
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

  /* ---- while the other end of an arrow is picked, Write's own selections are not the pick ---- */
  await startWithSample(page, WRITE_TAB);
  await page.waitForTimeout(450);
  const arrowsAtStart = (await stored(page)).arrows.map((a) => a.id);
  const banner = page.locator('.write-banner');
  const pickTo = async (text) => {
    await opener(text).tap();
    await panel.getByRole('button', { name: '+ Arrow to another box' }).tap();
    await panel.getByRole('button', { name: 'Pick on the chart' }).tap();
  };
  await pickTo('Pancreatic');
  check((await banner.count()) === 1, 'picking where an arrow from a level-2 item goes');
  await level('Level 1').tap();
  same(await lines(page), ['High blood glucose'], 'Show: Level 1 meanwhile hides its line, and selects the line above');
  await page.waitForTimeout(450);
  same((await stored(page)).arrows.map((a) => a.id), arrowsAtStart, 'that line is not taken as the pick: no arrow is drawn to it');
  check((await banner.count()) === 1, 'and the picking goes on');
  if (await banner.count()) await banner.getByRole('button', { name: 'Cancel' }).tap();
  await startWithSample(page, WRITE_TAB);
  await pickTo('Blood glucose falls');
  await panel.getByRole('button', { name: 'Place, or delete' }).tap();
  await panel.getByRole('button', { name: 'Delete “Blood glucose falls”' }).tap();
  await page.waitForTimeout(450);
  c = await stored(page);
  check(!c.rows.some((r) => r.boxes.some((b) => b.id === 'n5')), 'Delete in the panel left open while picking deletes the item');
  same(
    c.arrows.map((a) => a.id),
    arrowsAtStart.filter((id) => id !== 'e4' && id !== 'e5'),
    'and the line selected after it is not taken as the pick: no arrow is added',
  );
  check((await banner.count()) === 0, 'the picking ends with the item it was from');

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

  /* ---- All settings on a note box, and a joined line tapped on the chart: their look at the top of Write ---- */
  const lookPanel = page.locator('.write .look-panel');
  /** The buttons, pickers and fields of the look at the top of Write smaller than 44 × 44. */
  const lookSmall = () =>
    lookPanel.evaluate((el) =>
      [...el.querySelectorAll('button, select, input')]
        .filter((b) => b.offsetParent !== null)
        .map((b) => ({ name: b.getAttribute('aria-label') || b.textContent.trim(), r: b.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 - 0.5 || r.height < 44 - 0.5)
        .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
    );
  const NOTED = { ...SAMPLE, sideBoxes: [{ id: 's1', text: 'Drug X', style: {}, arrowId: 'e2', kind: 'default' }] };
  await startWithSample(page, WRITE_TAB, NOTED);
  await page.locator('.chart-svg [data-box="s1"]').tap();
  await page.locator('.sel-bar').getByRole('button', { name: 'All settings', exact: true }).tap();
  await page.waitForTimeout(300);
  const noteLook = (await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true' && (await lookPanel.isVisible());
  check(noteLook, 'All settings on a note box stays on Write, and opens the note box’s look at the top of it');
  if (noteLook) {
    same(await lookPanel.locator('.look-head b').textContent(), 'Look of the note box', 'named for the note box');
    same(await lookSmall(), [], 'every button, picker and field of it is at least 44 × 44');
    await page.screenshot({ path: path.join(OUT, 'write-note-look.png') });
    await lookPanel.locator('.color-field', { hasText: 'Fill' }).locator('input').fill('#fde68a');
    await page.waitForTimeout(300);
    check(
      (await page.locator('.chart-svg [data-box="s1"] [fill="#fde68a"]').count()) > 0,
      'a fill colour picked there fills the note box on the chart',
    );
    await lookPanel.getByRole('button', { name: 'Done' }).tap();
    check((await lookPanel.count()) === 0, 'Done closes it');
    // A box of the list: All settings opens its panel, not this look.
    await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
    await page.locator('.chart-svg [data-box="n4"]').tap();
    await page.locator('.sel-bar').getByRole('button', { name: 'All settings', exact: true }).tap();
    await page.waitForTimeout(300);
    check(
      (await lookPanel.count()) === 0 && (await opener('Hepatic').getAttribute('aria-expanded')) === 'true',
      'an item’s All settings still opens its own panel',
    );
    // From another tab: Write opens, with the look asked for.
    const allSettingsOn = async (id) => {
      await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
      await page.locator(`.chart-svg [data-box="${id}"]`).tap();
      await page.locator('.sel-bar').getByRole('button', { name: 'All settings', exact: true }).tap();
      await page.waitForTimeout(300);
    };
    const onWrite = async () => (await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true';
    await page.getByRole('tab', { name: 'Style' }).tap();
    await allSettingsOn('s1');
    check((await onWrite()) && (await lookPanel.isVisible()), 'from the Style tab, All settings on a note box opens Write with its look');
    await page.getByRole('tab', { name: 'Terms' }).tap();
    await page.getByRole('tab', { name: 'Write' }).tap();
    check((await lookPanel.count()) === 0, 'which does not open again on coming back to Write');
    await page.getByRole('tab', { name: 'Terms' }).tap();
    await allSettingsOn('n4');
    check(
      (await onWrite()) &&
        (await opener('Hepatic').getAttribute('aria-expanded')) === 'true' &&
        (await panel.getByRole('button', { name: 'Box look' }).getAttribute('aria-expanded')) === 'true',
      'from the Terms tab, All settings on an item opens Write with its panel at Box look',
    );
  }

  await startWithSample(page, WRITE_TAB, JOINED);
  const joinAt = await page.evaluate(() => {
    const pl = document.querySelector('.chart-svg polyline.hit-join[data-join="n5"]');
    if (!pl) return null;
    const ps = [...pl.points];
    let [best, len] = [[ps[0], ps[0]], -1];
    for (let i = 1; i < ps.length; i++) {
      const l = Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y);
      if (l > len) [len, best] = [l, [ps[i - 1], ps[i]]];
    }
    const p = new DOMPoint((best[0].x + best[1].x) / 2, (best[0].y + best[1].y) / 2).matrixTransform(pl.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  check(!!joinAt, '(the chart has a joined line into Blood glucose falls)');
  if (joinAt) await page.touchscreen.tap(joinAt.x, joinAt.y);
  await page.waitForTimeout(300);
  const joinLook = await lookPanel.isVisible();
  check(joinLook, 'a joined line tapped on the chart opens its label and type at the top of Write');
  if (joinLook) {
    same(await lookPanel.locator('.look-head b').textContent(), 'Joined line', 'named Joined line');
    same(await lookSmall(), [], 'every button and field of it is at least 44 × 44');
    await lookPanel.getByRole('textbox', { name: 'Joined line label' }).fill('Both lower it');
    await page.waitForTimeout(300);
    check(
      (await page.locator('.chart-svg text', { hasText: 'Both lower it' }).count()) > 0,
      'a label typed there labels the joined line on the chart',
    );
    await lookPanel.getByRole('button', { name: 'Done' }).tap();
    check((await lookPanel.count()) === 0, 'Done closes it');
  }

  /* ---- a label typed in brackets, and → with what is under it ---- */
  await startWithSample(page, WRITE_TAB, ABCD);
  await field(page, 'C').tap();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('+ (Via SNS) E');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  same(
    [await lines(page), await line(page, 'E').locator('.wl-label').textContent()],
    [['A', '  ↓B', '    ↓D', '  ↓C', '  ⊕E'], 'Via SNS'],
    '“+ (label) text” sets the arrow’s type and label',
  );
  await field(page, 'B').tap();
  await page.getByRole('button', { name: 'One level out' }).tap();
  same(await lines(page), ['A', '  ↓C', '  ⊕E', 'B', '  ↓D'], '← takes B out with D under it');
  await page.getByRole('button', { name: 'One level in' }).tap();
  same(await lines(page), ['A', '  ↓C', '  ⊕E', '  ↓B', '    ↓D'], '→ takes it back in with what is under it');

  /* ---- text that was not typed is not read again ---- */
  const chain = (texts) => ({
    ...SAMPLE,
    name: 'A chain',
    rows: texts.map((text, i) => ({ id: `r${i + 1}`, boxes: [{ id: `n${i + 1}`, text, style: {} }] })),
    arrows: texts.slice(1).map((_, i) => ({ id: `e${i + 1}`, from: `n${i + 1}`, to: `n${i + 2}`, kind: 'default', label: '' })),
  });
  await startWithSample(page, WRITE_TAB, chain(['Thyroid', 'T4 → T3 conversion', '(1) Check airway']));
  const drug = ['Thyroid', '  ↓T4 → T3 conversion', '    ↓(1) Check airway'];
  same(await lines(page), drug, 'a chart whose texts hold an arrow and brackets');
  await field(page, 'T4 → T3 conversion').tap();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  let l = await lines(page);
  check(l.length === 4 && drug.every((x) => l.includes(x)), `Enter in a text that was not typed leaves it whole (${l.join(' | ')})`);
  await topUndo();
  await field(page, '(1) Check airway').tap();
  await page.getByRole('button', { name: 'Add an item' }).tap();
  l = await lines(page);
  check(l.length === 4 && drug.every((x) => l.includes(x)), `so does leaving it for Add an item (${l.join(' | ')})`);
  await topUndo();
  await field(page, '(1) Check airway').tap();
  await page.keyboard.press('End');
  await page.keyboard.type(' -> Open it');
  await page.keyboard.press('Enter');
  l = await lines(page);
  check(l.includes('      ↓Open it') && !l.some((x) => x.includes('->')), `what is typed is still read (${l.join(' | ')})`);

  /* ---- a held key ---- */
  await startWithSample(page, WRITE_TAB, chain(['Alpha', 'Beta']));
  await field(page, 'Beta').tap();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('xy');
  for (let k = 0; k < 6; k++) await page.keyboard.down('Backspace');
  await page.keyboard.up('Backspace');
  same(await lines(page), ['Alpha', '  ↓Beta', '  ↓'], 'Backspace held down empties the item and stops there');
  await page.keyboard.press('Backspace');
  same(await lines(page), ['Alpha', '  ↓Beta'], 'pressed again, it takes the empty item away');
  check((await focusedLine(page)) === 'n2', 'and the cursor goes to the item above');

  /* ---- keys on a button ---- */
  await opener('Beta').tap();
  await panel.getByRole('button', { name: 'Box look' }).tap();
  const larger = panel.getByRole('button', { name: 'Larger text', exact: true });
  await larger.tap();
  const size = async () => {
    await page.waitForTimeout(450);
    return (await stored(page)).rows[1].boxes[0].style.fontSize;
  };
  const sizeBefore = await size();
  await larger.focus();
  await page.keyboard.press('Backspace');
  same(await lines(page), ['Alpha', '  ↓Beta'], 'Backspace on a button does not delete the selected item');
  await page.keyboard.press('Enter');
  check((await size()) > sizeBefore, 'and Enter presses the button');

  /* ---- arrows into one box, apart or joined ---- */
  const MEET = {
    ...SAMPLE,
    name: 'Two into one',
    rows: [
      { id: 'r1', boxes: [{ id: 'a', text: 'Glucagon', style: {} }, { id: 'b', text: 'Adrenaline', style: {} }] },
      { id: 'r2', boxes: [{ id: 'c', text: 'Glycogenolysis', style: {} }] },
    ],
    arrows: [
      { id: 'e1', from: 'a', to: 'c', kind: 'default', label: '' },
      { id: 'e2', from: 'b', to: 'c', kind: 'default', label: '' },
    ],
  };
  await startWithSample(page, WRITE_TAB, MEET);
  /** Where each arrow ends, left to right, and the middle of the box they point at. */
  const tips = () =>
    page.evaluate(() => {
      const ends = [...document.querySelectorAll('.chart-svg polyline.hit')].map((p) => p.getAttribute('points').trim().split(' ').at(-1).split(',').map(Number));
      const box = document.querySelector('.chart-svg [data-box="c"] rect').getBBox();
      return { xs: ends.map(([x]) => x).sort((p, q) => p - q), ys: ends.map(([, y]) => y), mid: box.x + box.width / 2, joined: !!document.querySelector('[data-join="c"]') };
    });
  let e = await tips();
  check(!e.joined && Math.abs(e.xs[1] - e.xs[0] - 24) < 0.01 && e.ys[0] === e.ys[1], `two arrows into one box come in on their own, 24px apart (${e.xs.join(', ')})`);
  check(Math.abs((e.xs[0] + e.xs[1]) / 2 - e.mid) < 0.01, 'evenly either side of the middle of the box');
  await opener('Glycogenolysis').tap();
  await panel.getByRole('button', { name: 'Box look' }).tap();
  check(await panel.getByText('2 arrows in').isVisible(), 'its Box look sees the two arrows pointing at it');
  check((await panel.getByRole('button', { name: 'Apart' }).getAttribute('aria-pressed')) === 'true', 'and shows them apart');
  await panel.getByRole('slider', { name: 'Gap between the arrows into the box' }).fill('40');
  await page.waitForTimeout(200);
  e = await tips();
  check(Math.abs(e.xs[1] - e.xs[0] - 40) < 0.01 && Math.abs((e.xs[0] + e.xs[1]) / 2 - e.mid) < 0.01, `the Gap slider sets how far apart (${e.xs.join(', ')})`);
  check(await panel.getByText('40px').isVisible(), 'and shows the gap');
  await page.waitForTimeout(450);
  check((await stored(page)).rows[1].boxes[0].apart === 40, 'the chart keeps it');
  await panel.getByRole('button', { name: 'Joined' }).tap();
  await page.waitForTimeout(200);
  e = await tips();
  check(e.joined && e.xs[0] === e.xs[1], 'Joined runs them together into one line');
  check((await panel.getByRole('slider').count()) === 0, 'with no gap to set');
  await panel.getByRole('button', { name: 'Apart' }).tap();
  await page.waitForTimeout(200);
  e = await tips();
  check(!e.joined && Math.abs(e.xs[1] - e.xs[0] - 40) < 0.01, `Apart brings them back at the gap they had (${e.xs.join(', ')})`);
  await opener('Glucagon').tap();
  await panel.getByRole('button', { name: 'Box look' }).tap();
  check((await panel.getByText(/arrows in/).count()) === 0, 'a box no two arrows point at has no such choice');

  /* ---- a preset's sample text ---- */
  await panel.getByRole('button', { name: 'Done' }).tap();
  await menu(page, 'New chart');
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Feedback loop/ }).tap();
  /** The field with the cursor: its text, and whether all of it is selected. */
  const focusedField = () =>
    page.evaluate(() => {
      const t = document.activeElement;
      return t && 'selectionStart' in t ? { text: t.value, all: t.selectionStart === 0 && t.selectionEnd === t.value.length && t.value.length > 0 } : null;
    });
  same(await focusedField(), { text: 'Hypothalamus', all: true }, 'a preset opens with the cursor in its first box, the sample text selected to type over');
  await field(page, 'Pituitary').tap();
  await page.waitForTimeout(80);
  same(await focusedField(), { text: 'Pituitary', all: true }, 'a tap on another box selects its sample text too');

  /* ---- a deep list at 820 wide ---- */
  await startWithSample(page, WRITE_TAB, chain(Array.from({ length: 9 }, (_, i) => `Level ${i + 1} of the chain`)));
  await opener('Level 9 of the chain').tap();
  await panel.getByRole('button', { name: 'More for the arrow from “Level 8 of the chain”' }).tap();
  await panel.getByRole('button', { name: 'Box look' }).tap();
  await panel.getByRole('button', { name: 'Place, or delete' }).tap();
  const fit = await page.evaluate(() => {
    const scroller = document.querySelector('.write-scroll');
    const pane = scroller.getBoundingClientRect();
    const inside = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left >= pane.left - 1 && r.right <= pane.right + 1;
    };
    const ip = document.querySelector('.write .ip');
    const out = [...ip.querySelectorAll('button, input, select')]
      .filter((c) => c.offsetParent !== null && !inside(c))
      .map((c) => c.getAttribute('aria-label') || c.textContent.trim());
    return {
      pane: Math.round(pane.width),
      card: Math.round(ip.getBoundingClientRect().width),
      text: Math.round(document.querySelectorAll('.write .wl')[8].querySelector('.wl-text').getBoundingClientRect().width),
      out,
      sideways: scroller.scrollWidth > scroller.clientWidth + 1,
    };
  });
  await page.screenshot({ path: path.join(OUT, 'write-deep-820.png') });
  check(
    fit.out.length === 0 && !fit.sideways,
    `at 820 wide, the panel of a level 9 item is all within reach (pane ${fit.pane}, panel ${fit.card}; cut off: ${fit.out.join(', ') || 'none'})`,
  );
  check(fit.card >= Math.min(300, fit.pane - 40), `and the panel has room (${fit.card} of ${fit.pane})`);
  check(fit.text >= 150, `the item itself keeps a text field to type in (${fit.text} wide)`);

  same(errors, [], 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

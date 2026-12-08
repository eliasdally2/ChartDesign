/**
 * End-to-end test of the list editor: drives the real app in Chromium.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/list.cjs            # APP_URL and OUT_DIR can be overridden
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
/** The `n` lines of the list after the line `line`. */
const under = async (page, line, n) => {
  const l = await list(page);
  const i = l.indexOf(line);
  return i < 0 ? [`no line “${line}”`] : l.slice(i + 1, i + 1 + n);
};
const field = (page, text) => page.locator(`textarea[aria-label^="Item ${text},"]`);
const tool = (page, name) => page.locator('.list-bar .tool', { hasText: new RegExp(`^${name}$`) });
/** A choice of the Add menu ("Below", "Under", "To the left", "To the right"), opening the menu if need be. */
const addChoice = async (page, name) => {
  if (!(await page.locator('.add-list').isVisible())) await tool(page, 'Add').click();
  return page.locator('.add-list').getByRole('menuitem', { name: new RegExp(`^${name}`) });
};
const add = async (page, name) => (await addChoice(page, name)).click();
const boxes = (page) => page.locator('.chart-svg [data-box]').count();
const arrows = (page) => page.locator('.chart-svg polyline.hit').count();
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
const menu = async (page, name) => {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: new RegExp(name) }).click();
};
/** A new, empty chart: New chart offers the presets, with the blank one first. */
const newChart = async (page) => {
  await menu(page, 'New chart');
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).click();
};

/** Opens a chart as one that was saved: its rows of [id, text], and its arrows as [from, to]. */
const open = async (page, rows, arrows) => {
  await page.waitForTimeout(450);
  await page.evaluate(
    ({ rows, arrows }) => {
      const key = 'chartdesign:chart:v1';
      const base = JSON.parse(localStorage.getItem(key));
      const chart = {
        version: 1,
        name: base.name,
        settings: base.settings,
        rows: rows.map((r, i) => ({ id: `r${i + 1}`, boxes: r.map(([id, text]) => ({ id, text, style: {} })) })),
        arrows: arrows.map(([from, to], i) => ({ id: `e${i + 1}`, from, to, kind: 'default', label: '' })),
      };
      // The app saves once more as the page goes: this is written after that.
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
const focusedText = (page) => page.evaluate(() => document.activeElement?.value);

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
  same(
    await list(page),
    [
      'High blood glucose',
      '  Pancreatic β-cells release insulin',
      '    Glucose uptake into muscle and fat (GLUT4 translocation)',
      '      Blood glucose falls',
      '    Hepatic glucose output (Gluconeogenesis)',
      '      ~ Blood glucose falls',
    ],
    'the sample chart reads as a list, with the second arrow into a box as a link',
  );

  /* ---- a new chart, typed ---- */
  await newChart(page);
  same(await list(page), [''], 'a new chart is one empty item');
  check(await page.locator('.li-text').first().evaluate((el) => el === document.activeElement), 'and the cursor is in it');
  check(await page.locator('.list-tips').isVisible(), 'with a few tips under it');
  await page.keyboard.type('Stress');
  await page.keyboard.press('Enter');
  await page.keyboard.type('CRH');
  same(await list(page), ['Stress', 'CRH'], 'Enter adds an item at the same level');
  check((await arrows(page)) === 0, 'two top items have no arrow');
  await page.keyboard.press('Tab');
  same(await list(page), ['Stress', '  CRH'], 'Tab puts the item under the one above');
  check((await arrows(page)) === 1, 'and draws an arrow to it');
  check(await field(page, 'CRH').evaluate((el) => el === document.activeElement), 'the cursor stays in the item');

  /* ---- smart typing ---- */
  await page.keyboard.press('Enter');
  await page.keyboard.type('+ (Via SNS) Adrenaline');
  await page.keyboard.press('Enter');
  same(await list(page), ['Stress', '  CRH', '  Adrenaline (Via SNS)', '  '], '“+ (label) text” sets the arrow’s type and label');
  check(await page.locator('.li-row.tint', { has: field(page, 'Adrenaline') }).count() === 1, 'the item takes the arrow’s colour');
  await page.keyboard.press('Enter');
  same(await list(page), ['Stress', '  CRH', '  Adrenaline (Via SNS)', ''], 'Enter on an empty item takes it a level up');
  await page.keyboard.type('Renin -> Angiotensin');
  await page.keyboard.press('Enter');
  same(await list(page), ['Stress', '  CRH', '  Adrenaline (Via SNS)', 'Renin', '  Angiotensin', '  '], '“A -> B” makes a box under a box');
  await page.keyboard.press('Backspace');
  same(await list(page), ['Stress', '  CRH', '  Adrenaline (Via SNS)', 'Renin', '  Angiotensin'], 'Backspace removes an empty item');
  check(await field(page, 'Angiotensin').evaluate((el) => el === document.activeElement), 'and the cursor goes to the item before');

  /* ---- label beside the item ---- */
  await page.locator('.li-row', { has: field(page, 'CRH') }).locator('.li-label').fill('releases');
  check((await page.locator('.chart-svg text', { hasText: 'releases' }).count()) > 0, 'a label typed beside an item shows on the chart');

  /* ---- the arrow's settings ---- */
  const crhRow = page.locator('.li-row', { has: field(page, 'CRH') });
  await crhRow.locator('.li-arrow').click();
  const card = page.locator('.arrow-card');
  check(await card.isVisible(), 'the round button opens the arrow’s settings');
  await card.getByRole('radio', { name: 'Inhibits' }).click();
  await page.waitForTimeout(450);
  let a = (await stored(page)).arrows.find((x) => x.label === 'Releases');
  check(a.kind === 'negative', 'Inhibits sets the type');
  check(await crhRow.evaluate((el) => el.classList.contains('tint') && el.style.getPropertyValue('--c') === '#d1242f'), 'and the item turns red');
  await card.getByRole('radio', { name: 'Blue' }).click();
  await card.getByRole('radio', { name: 'Dashed line' }).click();
  await card.getByRole('button', { name: 'Thick' }).click();
  await page.waitForTimeout(450);
  a = (await stored(page)).arrows.find((x) => x.label === 'Releases');
  same([a.color, a.line], ['#1f6feb', { dash: 'dashed', width: 2.6 }], 'colour, dashes and thickness are the arrow’s own');
  check(await crhRow.evaluate((el) => el.classList.contains('dashed') && el.classList.contains('thick') && el.style.getPropertyValue('--c') === '#1f6feb'), 'and the item shows them');
  check(await page.locator('.chart-svg [stroke="#1f6feb"]').count() > 0, 'the chart draws the arrow in blue');
  await card.getByRole('radio', { name: 'Up' }).click();
  await page.waitForTimeout(450);
  check((await stored(page)).arrows.find((x) => x.label === 'Releases').up === true, 'Up turns the arrow round');
  const before = await arrows(page);
  await card.getByRole('radio', { name: 'No arrow' }).click();
  check((await arrows(page)) === before - 1, 'No arrow draws no line');
  same(await list(page), ['Stress', '  CRH', '  Adrenaline (Via SNS)', 'Renin', '  Angiotensin'], 'and the box keeps its place');
  await card.getByRole('radio', { name: 'Down' }).click();
  check((await arrows(page)) === before, 'Down draws it again');
  await card.getByRole('button', { name: 'Done' }).click();
  check((await card.count()) === 0, 'Done closes the settings');

  /* ---- the bar ---- */
  await field(page, 'Renin').click();
  await tool(page, 'Move in').click();
  same(await list(page), ['Stress', '  CRH (Releases)', '  Adrenaline (Via SNS)', '  Renin', '    Angiotensin'], 'Move in takes the item and what is under it');
  check(await field(page, 'Renin').evaluate((el) => el === document.activeElement), 'typing can go on after a tap on the bar');
  await tool(page, 'Up').click();
  same(await list(page), ['Stress', '  CRH (Releases)', '  Renin', '    Angiotensin', '  Adrenaline (Via SNS)'], 'Up moves it before the item above at its level');
  await tool(page, 'Move out').click();
  same(await list(page), ['Stress', '  CRH (Releases)', '  Adrenaline (Via SNS)', 'Renin', '  Angiotensin'], 'Move out puts it after the box it was under');
  await add(page, 'Under');
  await page.keyboard.type('Aldosterone');
  same(await list(page), ['Stress', '  CRH (Releases)', '  Adrenaline (Via SNS)', 'Renin', '  Angiotensin', '  Aldosterone'], 'Under adds an item with an arrow from the selected one');

  /* ---- another arrow from a box ---- */
  await field(page, 'Aldosterone').click();
  await tool(page, 'Link').click();
  check(await page.locator('.list-banner').isVisible(), 'Link asks for the box the arrow goes to');
  check(await page.getByRole('button', { name: 'No arrow can go to “Angiotensin”' }).isDisabled(), 'a box on the same level cannot be picked');
  await page.getByRole('button', { name: 'Arrow to “Stress”' }).click();
  same(await under(page, '  Aldosterone', 1), ['    ~ Stress'], 'the new arrow is listed under the box it starts at');
  check(await page.locator('.arrow-card').isVisible(), 'and its settings open');
  await page.locator('.li-row.link .li-label').fill('feedback');
  check((await page.locator('.chart-svg text', { hasText: 'feedback' }).count()) > 0, 'a link has a label of its own');
  await tool(page, 'Link').click();
  await page.locator('.chart-svg [data-box]', { hasText: 'Angiotensin' }).click();
  check(await page.locator('.toast').isVisible(), 'a box on the same level tapped on the chart is refused, with a note');
  await page.keyboard.press('Escape');
  check((await page.locator('.list-banner').count()) === 0, 'Escape stops drawing the arrow');
  await tool(page, 'Link').click();
  await page.locator('.chart-svg [data-box]', { hasText: 'Renin' }).click();
  same(await under(page, '  Aldosterone', 2), ['    ~ Stress', '    ~ Renin'], 'a box tapped on the chart is where the arrow goes');
  await page.locator('.arrow-card').getByRole('button', { name: /Remove this arrow/ }).click();
  same(await under(page, '  Aldosterone', 2), ['    ~ Stress', '  Angiotensin'], 'a link can be removed again');

  /* ---- chart and list select each other ---- */
  // A tap away first: the toolbar of the box selected in the list may cover the box above it.
  await page.locator('.canvas-scroll').click({ position: { x: 8, y: 8 } });
  await page.locator('.chart-svg [data-box]').nth(1).click();
  const picked = await page.locator('.li.sel .li-row:not(.link) .li-text').inputValue();
  check(!!picked, `a box tapped on the chart is selected in the list (${picked})`);
  // On the line itself: the middle of its longest stretch (a line with a bend has the middle of its outline off it).
  const onLine = await page.locator('.chart-svg polyline.hit').first().evaluate((el) => {
    const pts = el.getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number));
    let best = [pts[0], pts[1]];
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > Math.hypot(best[1][0] - best[0][0], best[1][1] - best[0][1])) best = [pts[i - 1], pts[i]];
    const m = el.getScreenCTM();
    const x = (best[0][0] + best[1][0]) / 2;
    const y = (best[0][1] + best[1][1]) / 2;
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  });
  await page.mouse.click(onLine.x, onLine.y);
  check(await page.locator('.arrow-card').isVisible(), 'an arrow tapped on the chart opens its settings in the list');

  /* ---- the look of a box ---- */
  await field(page, 'Stress').click();
  await tool(page, 'Look').click();
  await page.locator('.look-panel').getByRole('button', { name: 'Bold' }).click();
  await page.waitForTimeout(450);
  check((await stored(page)).rows[0].boxes[0].style.bold === true, 'Look changes the selected box');
  await page.locator('.look-panel').getByRole('button', { name: 'Done' }).click();

  /* ---- delete and undo ---- */
  await field(page, 'Renin').click();
  await tool(page, 'Delete').click();
  check(!(await list(page)).includes('Renin'), 'Delete removes the item');
  check((await list(page)).includes('Angiotensin'), 'and what was under it moves up a level');
  await page.getByRole('button', { name: 'Undo' }).click();
  check((await list(page)).includes('Renin') && (await list(page)).includes('  Angiotensin'), 'Undo brings it back');

  /* ---- pasted lines ---- */
  await newChart(page);
  await page.locator('.li-text').first().evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Hypothalamus\n  - Pituitary\n    - Adrenal cortex\n  - Feedback');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  same(await list(page), ['Hypothalamus', '  Pituitary', '    Adrenal cortex', '  Feedback'], 'pasted indented lines become items');
  check((await arrows(page)) === 3, 'with their arrows');

  /* ---- a box beside a box ---- */
  const place = async (text) => {
    const c = await stored(page);
    const box = c.rows.flatMap((r) => r.boxes).find((b) => b.text === text);
    const r = await page.locator(`.chart-svg [data-box="${box.id}"]`).boundingBox();
    return { id: box.id, row: c.rows.findIndex((row) => row.boxes.includes(box)), x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const sideways = async () => (await stored(page)).arrows.find((a) => a.side);
  await field(page, 'Pituitary').click();
  await add(page, 'To the right');
  await page.keyboard.type('Posterior lobe');
  same(await list(page), ['Hypothalamus', '  Pituitary', '    Posterior lobe', '    Adrenal cortex', '  Feedback'], 'Right adds a box, listed under the one it is beside');
  await page.waitForTimeout(450);
  let host = await place('Pituitary');
  let beside = await place('Posterior lobe');
  check(beside.row === host.row && Math.abs(beside.y - host.y) < 1 && beside.x > host.x, 'on the chart it is in the same row, on the right');
  check((await arrows(page)) === 4, 'with an arrow between the two');
  same([(await sideways()).from, (await sideways()).to, (await sideways()).side], [host.id, beside.id, 'right'], 'saved as a sideways arrow from the box it is beside');
  check(await (await addChoice(page, 'To the left')).isDisabled(), 'no box can go between the two');
  check(await (await addChoice(page, 'To the right')).isEnabled(), 'but the line can go on to the right');
  await page.keyboard.press('Escape');
  check(!(await page.locator('.add-list').isVisible()), 'Escape closes the Add menu');
  await field(page, 'Pituitary').click();
  check((await (await addChoice(page, 'To the right')).isDisabled()) && (await (await addChoice(page, 'To the left')).isEnabled()), 'the box it is beside has its left side free, its right taken');
  await page.keyboard.press('Escape');

  await field(page, 'Posterior lobe').click();
  await page.locator('.li.sel .li-row:not(.link) .li-label').fill('stores ADH');
  await page.waitForTimeout(450);
  check((await sideways()).label === 'Stores ADH', 'its arrow takes a label, with a capital');
  check(await page.locator('.chart-svg').getByText('stores ADH').isVisible(), 'which the chart shows');
  await page.locator('.li.sel .li-row:not(.link) .li-arrow').click();
  const sideCard = page.locator('.arrow-card');
  check((await sideCard.locator('.ac-head b').textContent()) === 'Arrow from “Pituitary” to “Posterior lobe”', 'its settings say which two boxes it joins');
  check((await sideCard.locator('.ac-row.notes').count()) === 0, 'and offer no note boxes');
  await sideCard.getByRole('radio', { name: 'Left' }).click();
  await page.waitForTimeout(450);
  check((await sideways()).up === true, 'Left turns the arrow round');
  await sideCard.getByRole('radio', { name: 'No arrow' }).click();
  await page.waitForTimeout(450);
  host = await place('Pituitary');
  beside = await place('Posterior lobe');
  check((await sideways()).hidden === true && (await arrows(page)) === 3, 'No arrow draws no line');
  check(Math.abs(beside.y - host.y) < 1 && beside.x > host.x, 'and the box stays where it is');
  await sideCard.getByRole('radio', { name: 'Right' }).click();
  await sideCard.getByRole('radio', { name: 'Stimulates' }).click();
  await page.waitForTimeout(450);
  same([(await sideways()).up, (await sideways()).hidden, (await sideways()).kind], [undefined, undefined, 'positive'], 'Right and Stimulates bring back a green arrow to it');
  await sideCard.getByRole('button', { name: 'Done' }).click();

  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  same(await list(page), ['Hypothalamus', '  Pituitary', '    Posterior lobe (Stores ADH)', '    Adrenal cortex', '  Feedback'], 'it is still there after a reload');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('menuitem', { name: /^Mermaid code…/ }).click();
  check((await page.getByLabel('Mermaid code for this chart').inputValue()).includes('"side":"right"'), 'and is written to the Mermaid file');
  await page.getByRole('dialog', { name: 'Mermaid code' }).getByRole('button', { name: 'Close' }).click();

  await field(page, 'Posterior lobe').click();
  await tool(page, 'Move out').click();
  same(await list(page), ['Hypothalamus', '  Pituitary', '    Adrenal cortex', '  Posterior lobe (Stores ADH)', '  Feedback'], 'Move out makes it an ordinary item again');
  await page.waitForTimeout(450);
  check(!(await sideways()), 'with an ordinary arrow');
  await page.getByRole('button', { name: 'Undo' }).click();
  await field(page, 'Posterior lobe').click();
  await tool(page, 'Delete').click();
  same(await list(page), ['Hypothalamus', '  Pituitary', '    Adrenal cortex', '  Feedback'], 'Delete removes it');

  /* ---- tabs and the menu ---- */
  await page.getByRole('tab', { name: 'Terms' }).click();
  check(await page.locator('.terms-panel').isVisible(), 'the Terms tab opens');
  await page.getByRole('tab', { name: 'Style' }).click();
  check(await page.locator('.style-panel').isVisible(), 'the Style tab opens');
  for (const [name, sel] of [['Check the writing', '.writing-panel']]) {
    await menu(page, name);
    check(await page.locator(sel).isVisible(), `${name} opens from the menu`);
  }
  await page.locator('.view-head').getByRole('button', { name: 'List' }).click();
  check(await page.locator('.list').isVisible(), 'and the way back leads to the list');

  await page.screenshot({ path: path.join(OUT, 'list.png') });

  /* ---- text that was not typed is not read again ---- */
  const drug = [[['n1', 'Thyroid']], [['n2', 'T4 → T3 conversion']], [['n3', '(1) Check airway']]];
  const chain = (rows) => rows.slice(1).map((_, i) => [`n${i + 1}`, `n${i + 2}`]);
  await open(page, drug, chain(drug));
  same(await list(page), ['Thyroid', '  T4 → T3 conversion', '    (1) Check airway'], 'a chart whose texts hold an arrow and brackets');
  await field(page, 'T4 → T3 conversion').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  let l = await list(page);
  check(l.length === 4 && l.includes('  T4 → T3 conversion') && l.includes('    (1) Check airway'), `Enter in a text that was not typed leaves it whole (${l.join(' | ')})`);
  await page.getByRole('button', { name: 'Undo' }).click();
  await field(page, '(1) Check airway').click();
  await add(page, 'Under');
  l = await list(page);
  check(l.length === 4 && l.includes('    (1) Check airway') && l.includes('  T4 → T3 conversion'), `so does Add under (${l.join(' | ')})`);
  await page.getByRole('button', { name: 'Undo' }).click();
  await field(page, '(1) Check airway').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' -> Open it');
  await page.keyboard.press('Enter');
  l = await list(page);
  check(l.includes('      Open it') && !l.some((x) => x.includes('->')), `what is typed is still read (${l.join(' | ')})`);

  /* ---- a held key ---- */
  const two = [[['n1', 'Alpha']], [['n2', 'Beta']]];
  await open(page, two, chain(two));
  await field(page, 'Beta').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('xy');
  for (let k = 0; k < 6; k++) await page.keyboard.down('Backspace');
  await page.keyboard.up('Backspace');
  same(await list(page), ['Alpha', '  Beta', '  '], 'Backspace held down empties the item and stops there');
  await page.keyboard.press('Backspace');
  same(await list(page), ['Alpha', '  Beta'], 'pressed again, it takes the empty item away');
  check((await focusedText(page)) === 'Beta', 'and the cursor goes to the item above');

  /* ---- keys on a button ---- */
  await tool(page, 'Look').click();
  const larger = page.getByRole('button', { name: 'Larger text', exact: true });
  await larger.click();
  const size = async () => {
    await page.waitForTimeout(450);
    return (await stored(page)).rows[1]?.boxes[0].style.fontSize;
  };
  const sizeBefore = await size();
  await page.keyboard.press('Backspace');
  same(await list(page), ['Alpha', '  Beta'], 'Backspace on a button does not delete the selected item');
  await larger.focus();
  await page.keyboard.press('Enter');
  check((await size()) > sizeBefore, 'and Enter presses the button');
  await tool(page, 'Look').click();

  /* ---- arrows into one box, apart or joined ---- */
  await open(page, [[['a', 'Glucagon'], ['b', 'Adrenaline']], [['c', 'Glycogenolysis']]], [['a', 'c'], ['b', 'c']]);
  /** Where each arrow ends, left to right, and the middle of the box they point at. */
  const ends = () =>
    page.evaluate(() => {
      const tips = [...document.querySelectorAll('.chart-svg polyline.hit')].map((p) => p.getAttribute('points').trim().split(' ').at(-1).split(',').map(Number));
      const box = document.querySelector('.chart-svg [data-box="c"] rect').getBBox();
      return { xs: tips.map(([x]) => x).sort((p, q) => p - q), ys: tips.map(([, y]) => y), mid: box.x + box.width / 2, joined: !!document.querySelector('[data-join="c"]') };
    });
  let e = await ends();
  check(!e.joined && Math.abs(e.xs[1] - e.xs[0] - 24) < 0.01 && e.ys[0] === e.ys[1], `two arrows into one box come in on their own, 24px apart (${e.xs.join(', ')})`);
  check(Math.abs((e.xs[0] + e.xs[1]) / 2 - e.mid) < 0.01, 'evenly either side of the middle of the box');
  await field(page, 'Glycogenolysis').click();
  await tool(page, 'Look').click();
  const panel = page.locator('.look-panel');
  check(await panel.getByText('2 arrows in').isVisible(), 'its settings see the two arrows pointing at it');
  check((await panel.getByRole('button', { name: 'Apart' }).getAttribute('aria-pressed')) === 'true', 'and show them apart');
  await panel.getByRole('slider', { name: 'Gap between the arrows into the box' }).fill('40');
  await page.waitForTimeout(200);
  e = await ends();
  check(Math.abs(e.xs[1] - e.xs[0] - 40) < 0.01 && Math.abs((e.xs[0] + e.xs[1]) / 2 - e.mid) < 0.01, `the Gap slider sets how far apart (${e.xs.join(', ')})`);
  check(await panel.getByText('40px').isVisible(), 'and shows the gap');
  await page.waitForTimeout(450);
  check((await stored(page)).rows[1].boxes[0].apart === 40, 'the chart keeps it');
  await panel.getByRole('button', { name: 'Joined' }).click();
  await page.waitForTimeout(200);
  e = await ends();
  check(e.joined && e.xs[0] === e.xs[1], 'Joined runs them together into one line');
  check((await panel.getByRole('slider').count()) === 0, 'with no gap to set');
  await panel.getByRole('button', { name: 'Apart' }).click();
  await page.waitForTimeout(200);
  e = await ends();
  check(!e.joined && Math.abs(e.xs[1] - e.xs[0] - 40) < 0.01, `Apart brings them back at the gap they had (${e.xs.join(', ')})`);
  await panel.getByRole('button', { name: 'Done' }).click();
  await field(page, 'Glucagon').click();
  await tool(page, 'Look').click();
  check((await panel.getByText(/arrows in/).count()) === 0, 'a box no two arrows point at has no such choice');
  await tool(page, 'Look').click();

  /* ---- a deep list in a narrow pane ---- */
  await page.setViewportSize({ width: 820, height: 1180 });
  const deep = Array.from({ length: 9 }, (_, i) => [[`n${i + 1}`, `Level ${i + 1} of the chain`]]);
  await open(page, deep, chain(deep));
  await page.locator('.list .li').nth(8).locator('.li-arrow').click();
  await page.locator('.arrow-card').waitFor();
  await page.locator('.arrow-card').scrollIntoViewIfNeeded();
  const fit = await page.evaluate(() => {
    const scroller = document.querySelector('.list-scroll');
    const pane = scroller.getBoundingClientRect();
    const inside = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left >= pane.left - 1 && r.right <= pane.right + 1;
    };
    const card = document.querySelector('.arrow-card');
    const out = [...card.querySelectorAll('button, input')].filter((c) => !inside(c)).map((c) => c.getAttribute('aria-label') || c.textContent.trim());
    return {
      pane: Math.round(pane.width),
      card: Math.round(card.getBoundingClientRect().width),
      text: Math.round(document.querySelectorAll('.list .li')[8].querySelector('.li-text').getBoundingClientRect().width),
      out,
      sideways: scroller.scrollWidth > scroller.clientWidth + 1,
    };
  });
  await page.screenshot({ path: path.join(OUT, 'list-deep-820.png') });
  check(fit.out.length === 0 && !fit.sideways, `at 820 wide, the arrow settings of a level 9 item are all within reach (pane ${fit.pane}, card ${fit.card}; cut off: ${fit.out.join(', ') || 'none'})`);
  check(fit.card >= Math.min(300, fit.pane - 40), `and the card has room (${fit.card} of ${fit.pane})`);
  check(fit.text >= 150, `the item itself keeps a text field to type in (${fit.text} wide)`);

  same(errors, [], 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Typing in Write's list on an iPad: → and ← by touch, arrows typed
 * in an item, capital letters and "Don't capitalize this", deleted texts kept
 * as terms, Terms names written through as they are typed, and an edit
 * carried from one panel to another.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/typing.cjs            # APP_URL and OUT_DIR can be overridden
 */
const { chromium } = require('playwright');
const { startWithSample } = require('./sample.cjs');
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

/** Write's list as lines: two spaces a level, then the item's text. */
const list = (page) => page.evaluate(() => [...document.querySelectorAll('.write .wl')].map((l) => '  '.repeat(Number(l.dataset.depth)) + l.querySelector('.wl-text').value));
const svgText = (page) => page.locator('.chart-svg').textContent();
const item = (page, text) => page.locator(`.write textarea.wl-text[aria-label^="Item ${text},"]`);
const levelOf = async (page, text) => {
  const label = (await item(page, text).getAttribute('aria-label')) ?? '';
  return Number(/level (\d+)/.exec(label)?.[1]);
};
const stored = async (page) => {
  await page.waitForTimeout(450);
  return page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')));
};
/** The chart's arrows as "from → to", by box text, with ⊖ for an inhibiting one. */
const arrowsOf = (c) => {
  const t = new Map(c.rows.flatMap((r) => r.boxes).map((b) => [b.id, b.text]));
  return c.arrows.map((a) => {
    const [from, to] = a.up ? [a.to, a.from] : [a.from, a.to];
    return `${t.get(from)} ${a.kind === 'negative' ? '⊖' : '→'} ${t.get(to)}`;
  });
};
const focusedText = (page) => page.evaluate(() => [document.activeElement?.value, document.activeElement?.selectionStart]);
const tab = (page, name) => page.getByRole('tab', { name: new RegExp(`^${name}`) });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, userAgent: SAFARI_IPAD_UA, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(URL);
    await startWithSample(page, WRITE_TAB);

    // A new, empty chart.
    await page.getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitem', { name: /New chart/ }).tap();
    await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).tap();
    await page.waitForTimeout(200);

    /* 1. → and ← by touch. */
    await page.locator('.write .wl-text').first().tap();
    await page.keyboard.type('Stress');
    await page.keyboard.press('Enter');
    await page.keyboard.type('CRH');
    const moveIn = page.locator('.write .wl.sel .wl-level[aria-label="One level in"]');
    const moveOut = page.locator('.write .wl.sel .wl-level[aria-label="One level out"]');
    check((await moveIn.count()) === 1 && (await moveOut.count()) === 1, '1. the item being typed in has → and ← (one level in, one level out)');
    const mb = await moveIn.boundingBox();
    check(!!mb && mb.width >= 44 && mb.height >= 44, `1. → is big enough for a finger (${mb && Math.round(mb.width)}×${mb && Math.round(mb.height)})`);
    await moveIn.tap();
    await page.waitForTimeout(100);
    check((await levelOf(page, 'CRH')) === 2, '1. → puts CRH at level 2');
    check(arrowsOf(await stored(page)).includes('Stress → CRH'), '1. and the chart has an arrow Stress → CRH');
    check((await focusedText(page))[0] === 'CRH', '1. the field keeps the focus (and the iPad its keyboard)');
    await moveOut.tap();
    await page.waitForTimeout(100);
    check((await levelOf(page, 'CRH')) === 1, '1. ← takes it back to level 1');

    /* 2. Arrow words typed in an item. */
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('insulin → inhibits → glucose output');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const l2 = await list(page);
    check(l2.includes('Insulin') && l2.includes('  Glucose output'), `2. two items, the second under the first (${JSON.stringify(l2)})`);
    check(arrowsOf(await stored(page)).includes('Insulin ⊖ Glucose output'), '2. with an inhibiting arrow');
    const t2 = await svgText(page);
    check(t2.includes('Insulin') && t2.includes('Glucose output'), '2. both start with a capital on the chart');

    /* 3. Capitals, and "Don't capitalize this". */
    await page.keyboard.type('insulinresistance');
    await page.evaluate(() => document.activeElement.setSelectionRange(7, 7));
    await page.keyboard.type(' ');
    await page.waitForTimeout(100);
    const [v3, caret3] = await focusedText(page);
    check(v3 === 'Insulin resistance' && caret3 === 8, `3. the field reads "Insulin resistance", the caret after the space (${v3}, ${caret3})`);
    await page.getByRole('button', { name: "Don't capitalize this" }).tap();
    await page.waitForTimeout(100);
    check((await list(page)).some((l) => l.trim() === 'insulin resistance'), '3. the list keeps "insulin resistance" as typed');
    check((await svgText(page)).includes('insulin resistance'), '3. so does the chart');
    await tab(page, 'Terms').tap();
    const terms3 = await page.locator('input.term-text').evaluateAll((els) => els.map((e) => e.value));
    check(terms3.includes('insulin resistance'), '3. and the Terms tab');

    /* 4. A deleted item stays as a term. */
    await tab(page, 'Write').tap();
    await page.getByRole('button', { name: 'Arrows and settings of “CRH”' }).tap();
    await page.locator('.write .ip').getByRole('button', { name: 'Place, or delete' }).tap();
    await page.locator('.write .ip').getByRole('button', { name: 'Delete “CRH”' }).tap();
    await page.waitForTimeout(100);
    check(!(await list(page)).includes('CRH'), '4. CRH is gone from the list');
    await tab(page, 'Terms').tap();
    const unused = await page.locator('.term-row:not(.used) input.term-text').evaluateAll((els) => els.map((e) => e.value));
    check(unused.includes('CRH'), `4. Terms lists CRH as not used (${JSON.stringify(unused)})`);
    await tab(page, 'Write').tap();
    await page.getByRole('button', { name: 'Add an item' }).tap();
    await page.keyboard.type('cr');
    await page.waitForTimeout(100);
    check(await page.locator('.term-suggest .term-chip', { hasText: /^CRH$/ }).isVisible(), '4. typing "cr" in a new item offers CRH');

    /* 5. A Terms name shows everywhere as it is typed. */
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await tab(page, 'Terms').tap();
    const stress = page.locator('input.term-text').first();
    check((await stress.inputValue()) === 'Stress', '5. the first term is Stress');
    await stress.tap();
    await page.keyboard.press('End');
    let follows = true;
    for (const [k, want] of [
      ['f', 'Stressf'],
      ['u', 'Stressfu'],
      ['l', 'Stressful'],
    ]) {
      await page.keyboard.type(k);
      await page.waitForTimeout(80);
      const svg = await svgText(page);
      const box = (await stored(page)).rows.flatMap((r) => r.boxes).map((b) => b.text);
      if (!svg.includes(want) || !box.includes(want)) follows = false;
    }
    check(follows, '5. after each of three keystrokes the chart and the list show the new name');
    await page.keyboard.press('Enter');
    await tab(page, 'Write').tap();
    check((await list(page))[0] === 'Stressful', '5. the list reads Stressful');

    /* 6. A saved Lines tab opens the List. */
    await page.evaluate(() => localStorage.setItem('chartdesign.tab', 'lines'));
    await page.reload();
    await page.waitForSelector('.chart-svg [data-box]');
    check((await tab(page, 'List').getAttribute('aria-selected')) === 'true' && (await page.locator('.list').isVisible()), '6. a saved Lines tab opens the List');
    await tab(page, 'Write').tap();

    /* 7. The keyboard: Tab and Shift+Tab, and Enter then Tab. */
    await item(page, 'Insulin').click();
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    check((await levelOf(page, 'Insulin')) === 2, '7. Tab moves an item in');
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(100);
    check((await levelOf(page, 'Insulin')) === 1, '7. Shift+Tab moves it out');
    await item(page, 'Stressful').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Cortisol');
    await page.waitForTimeout(100);
    const l7 = await list(page);
    check(l7[0] === 'Stressful' && l7[1] === '  Cortisol', `7. Enter then Tab puts the new item under the item above (${JSON.stringify(l7.slice(0, 3))})`);

    /* 8. An edit started in the list and finished on the chart. */
    await page.keyboard.press('Enter');
    await page.keyboard.type('Gluc');
    await page.waitForTimeout(1300);
    const gluc = await stored(page);
    const glucId = gluc.rows.flatMap((r) => r.boxes).find((b) => b.text === 'Gluc').id;
    // Typing in the list selected it, so one tap on the chart opens it.
    await page.locator(`.chart-svg [data-box="${glucId}"]`).tap();
    await page.waitForSelector('.inline-editor');
    await page.keyboard.press('End');
    await page.keyboard.type('ose');
    await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
    await page.waitForTimeout(400);
    check((await list(page)).some((l) => l.trim() === 'Glucose') && (await svgText(page)).includes('Glucose'), '8. the list and the chart both read Glucose');
    await page.getByRole('button', { name: 'Undo' }).tap();
    await page.waitForTimeout(150);
    const l8 = await list(page);
    const boxes8 = (await stored(page)).rows.flatMap((r) => r.boxes).map((b) => b.text);
    check(l8.some((l) => l.trim() === 'Gluc') && boxes8.includes('Gluc') && !boxes8.includes('Glucose'), `8. one Undo takes back what was typed on the chart (${JSON.stringify(l8)})`);

    /* 9. A category given in the Style tab fills the box at once. */
    await tab(page, 'Style').tap();
    await page.getByLabel('New category name').tap();
    await page.keyboard.type('Hormones');
    await page.keyboard.press('Enter');
    await page.locator('.cat-box', { hasText: 'Cortisol' }).locator('input').tap();
    const c9 = await stored(page);
    const color = c9.categories[0].color.toLowerCase();
    const filled = await page.evaluate((color) => [...document.querySelectorAll('.chart-svg rect')].some((r) => (r.getAttribute('fill') || '').toLowerCase() === color), color);
    check(filled, `9. the chart fills the box with the category's colour (${color})`);

    /* 10. Capital letters: Title Case by default, sentence case by a setting. */
    const boxes10 = async () => (await stored(page)).rows.flatMap((r) => r.boxes).map((b) => b.text);
    const leave = async () => {
      await page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
      await page.waitForTimeout(300);
    };
    const hasLine = async (text) => (await list(page)).some((l) => l.trim() === text);
    await startWithSample(page, { 'chartdesign.case': '', ...WRITE_TAB });
    await page.getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitem', { name: /New chart/ }).tap();
    await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).tap();
    await page.waitForTimeout(200);
    await page.locator('.write .wl-text').first().tap();
    await page.keyboard.type('uptake into muscle and fat');
    await leave();
    check(
      (await hasLine('Uptake into Muscle and Fat')) && (await boxes10()).includes('Uptake into Muscle and Fat') && (await svgText(page)).includes('Muscle'),
      `10. leaving the item shows "Uptake into Muscle and Fat" in the list and on the chart (${JSON.stringify(await list(page))})`,
    );
    await tab(page, 'Style').tap();
    const titleBtn = page.getByRole('button', { name: 'Title Case' });
    const sentenceBtn = page.getByRole('button', { name: 'Sentence case' });
    check(
      (await page.locator('.style-panel .row-title', { hasText: 'Capital letters' }).isVisible()) &&
        (await titleBtn.getAttribute('aria-pressed')) === 'true' &&
        (await sentenceBtn.getAttribute('aria-pressed')) === 'false',
      '10. the Style tab shows Capital letters, with Title Case on',
    );
    const tb = await titleBtn.boundingBox();
    const sb = await sentenceBtn.boundingBox();
    check(
      !!tb && !!sb && Math.min(tb.width, tb.height, sb.width, sb.height) >= 44,
      `10. both buttons are big enough for a finger (${tb && Math.round(tb.height)}, ${sb && Math.round(sb.height)})`,
    );
    await sentenceBtn.tap();
    await page.waitForTimeout(150);
    check((await boxes10()).includes('Uptake into muscle and fat'), `10. Sentence case shows "Uptake into muscle and fat" (${JSON.stringify(await boxes10())})`);
    await page.getByRole('button', { name: 'Undo' }).tap();
    await page.waitForTimeout(150);
    check((await boxes10()).includes('Uptake into Muscle and Fat'), '10. one Undo shows "Uptake into Muscle and Fat" again');

    await page.reload();
    await page.waitForSelector('.chart-svg [data-box]');
    await tab(page, 'Style').tap();
    check((await sentenceBtn.getAttribute('aria-pressed')) === 'true', '10. after a reload the choice is still Sentence case');
    await page.getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitem', { name: /New chart/ }).tap();
    await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Flow chart/ }).tap();
    await page.waitForTimeout(200);
    check((await boxes10()).includes('Next step'), `10. a preset opened from the Start screen comes up in sentence case (${JSON.stringify(await boxes10())})`);

    await tab(page, 'Style').tap();
    await titleBtn.tap();
    await page.waitForTimeout(150);
    check((await boxes10()).includes('Next Step'), '10. Title Case gives the preset "Next Step"');
    await tab(page, 'Write').tap();
    await page.getByRole('button', { name: 'Add an item' }).tap();
    await page.keyboard.type('uptake Into muscle');
    await page.waitForTimeout(150);
    await page.getByRole('button', { name: "Don't capitalize this" }).tap();
    await page.waitForTimeout(150);
    await leave();
    check((await hasLine('uptake Into muscle')) && (await boxes10()).includes('uptake Into muscle'), `10. "Don't capitalize this" keeps "uptake Into muscle" (${JSON.stringify(await list(page))})`);
    await tab(page, 'Style').tap();
    await sentenceBtn.tap();
    await page.waitForTimeout(150);
    const kept10 = (await boxes10()).includes('uptake Into muscle');
    await titleBtn.tap();
    await page.waitForTimeout(150);
    check(kept10 && (await boxes10()).includes('uptake Into muscle'), '10. and it stays so after switching style, both ways');

    await sentenceBtn.tap();
    await tab(page, 'Write').tap();
    await page.getByRole('button', { name: 'Add an item' }).tap();
    await page.keyboard.type('Insulin Receptor');
    await leave();
    check(await hasLine('Insulin receptor'), `10. in sentence case, "Insulin Receptor" reads "Insulin receptor" once left (${JSON.stringify(await list(page))})`);

    await startWithSample(page, { 'chartdesign.case': '', ...WRITE_TAB });
    const c10 = await stored(page);
    check(
      c10.name === 'Insulin Response' && c10.rows[0].boxes[0].text === 'High Blood Glucose',
      `10. a chart saved in sentence case opens in Title Case (${c10.name}, ${c10.rows[0].boxes[0].text})`,
    );

    await page.screenshot({ path: path.join(OUT, 'typing.png') });
    check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  } catch (e) {
    console.log('FAIL', e.message);
    failures++;
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();

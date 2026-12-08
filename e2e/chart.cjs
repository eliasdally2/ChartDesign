/**
 * Editing on the chart on an iPad: the + buttons round a selected box, a box
 * on an arrow, typing on the chart (arrows to boxes already there), an
 * arrow's label typed over it, the chart following the list's selection, and
 * no dragging anywhere.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/chart.cjs             # APP_URL and OUT_DIR can be overridden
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
const W = 1180;
const H = 820;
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
const boxesOf = (c) => c.rows.flatMap((r) => r.boxes);
const idOf = (c, text) => boxesOf(c).find((b) => b.text === text)?.id;
/** The chart's arrows as "from → to", by box text; a box beside another as "from ⇢ to (side)". */
const arrowsOf = (c) => {
  const t = new Map(boxesOf(c).map((b) => [b.id, b.text]));
  return c.arrows.map((a) => {
    if (a.side) return `${t.get(a.from)} ⇢ ${t.get(a.to)} (${a.side})`;
    const [from, to] = a.up ? [a.to, a.from] : [a.from, a.to];
    return `${t.get(from)} → ${t.get(to)}`;
  });
};
const boxOnChart = (page, id) => page.locator(`.chart-svg [data-box="${id}"]`);
/** Taps the middle of the longest stretch of an arrow's line. */
const tapArrow = async (page, id) => {
  const pt = await page.evaluate((id) => {
    const pl = document.querySelector(`.chart-svg polyline.hit[data-arrow="${id}"]`);
    if (!pl) return null;
    const ps = [...pl.points];
    let best = [ps[0], ps[0]];
    let len = -1;
    for (let i = 1; i < ps.length; i++) {
      const l = Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y);
      if (l > len) [len, best] = [l, [ps[i - 1], ps[i]]];
    }
    const p = new DOMPoint((best[0].x + best[1].x) / 2, (best[0].y + best[1].y) / 2).matrixTransform(pl.getScreenCTM());
    return { x: p.x, y: p.y };
  }, id);
  if (!pt) throw new Error(`no arrow ${id} on the chart`);
  await page.touchscreen.tap(pt.x, pt.y);
};
const tapAway = (page) => page.locator('.canvas-scroll').tap({ position: { x: 8, y: 8 } });
const inWindow = (b) => !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= W && b.y + b.height <= H;
const PLUS = { below: 'Add a box below', left: 'Add a box on the left', right: 'Add a box on the right', above: 'Add a box above' };
const plus = (page, where) => page.getByRole('button', { name: PLUS[where], exact: true });
/** Types into the editor that a + just opened on the chart, then taps away. */
const typeOnChart = async (page, text) => {
  await page.waitForSelector('.inline-editor');
  await page.keyboard.type(text);
  await tapAway(page);
  await page.waitForTimeout(400);
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, userAgent: SAFARI_IPAD_UA, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(URL);
    await startWithSample(page, WRITE_TAB);

    // A new chart: Stress, and Hypothalamus under it.
    await page.getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitem', { name: /New chart/ }).tap();
    await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).tap();
    await page.waitForTimeout(200);
    await page.locator('.write .wl-text').first().tap();
    await page.keyboard.type('Stress');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Hypothalamus');
    await tapAway(page);
    let c = await stored(page);
    const hypo = idOf(c, 'Hypothalamus');

    /* 1. The + buttons round a selected box. */
    await boxOnChart(page, hypo).tap();
    for (const where of ['below', 'left', 'right', 'above']) {
      const b = await plus(page, where).boundingBox();
      check(!!b && b.width >= 44 && b.height >= 44 && inWindow(b), `1. + ${where} shows, 44 px or more, inside the window (${b && `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}×${Math.round(b.height)}`})`);
    }
    const box1 = await boxOnChart(page, hypo).boundingBox();
    const overText = await page.evaluate(
      ({ x, y, width, height }) =>
        [...document.querySelectorAll('.plus-btn')].some((el) => {
          const r = el.getBoundingClientRect();
          return r.left < x + width && r.right > x && r.top < y + height && r.bottom > y;
        }),
      box1,
    );
    check(!overText, '1. no + is over the box');
    await page.screenshot({ path: path.join(OUT, 'chart-plus.png') });

    /* 2. + below: a box with an arrow, its editor open; what is typed gets its capital. */
    await plus(page, 'below').tap();
    await typeOnChart(page, 'cortisol');
    c = await stored(page);
    check(arrowsOf(c).includes('Hypothalamus → Cortisol'), `2. + below made Cortisol under Hypothalamus (${JSON.stringify(arrowsOf(c))})`);
    check((await svgText(page)).includes('Cortisol'), '2. the chart reads Cortisol');
    let l = await list(page);
    check(l.includes('    Cortisol'), `2. so does the list, a level under Hypothalamus (${JSON.stringify(l)})`);

    /* 3. + right and + left: boxes beside it, with sideways arrows. */
    await boxOnChart(page, hypo).tap();
    await plus(page, 'right').tap();
    await typeOnChart(page, 'Amygdala');
    await boxOnChart(page, hypo).tap();
    await plus(page, 'left').tap();
    await typeOnChart(page, 'Cortex');
    c = await stored(page);
    check(arrowsOf(c).includes('Hypothalamus ⇢ Amygdala (right)') && arrowsOf(c).includes('Hypothalamus ⇢ Cortex (left)'), `3. + right and + left made boxes beside it (${JSON.stringify(arrowsOf(c))})`);

    /* 4. + above: a box between it and the box it hangs from. */
    await boxOnChart(page, hypo).tap();
    await plus(page, 'above').tap();
    await typeOnChart(page, 'Brain');
    c = await stored(page);
    check(arrowsOf(c).includes('Stress → Brain') && arrowsOf(c).includes('Brain → Hypothalamus'), `4. + above put Brain between Stress and Hypothalamus (${JSON.stringify(arrowsOf(c))})`);
    check((await levelOf(page, 'Brain')) === 2 && (await levelOf(page, 'Hypothalamus')) === 3, '4. the list shows Brain at level 2, Hypothalamus at level 3');

    /* 5. + on an arrow: a box on it; a label typed in brackets goes on its arrow. */
    const brainArrow = c.arrows.find((a) => a.from === idOf(c, 'Brain') && a.to === hypo);
    await tapArrow(page, brainArrow.id);
    const step = page.getByRole('button', { name: 'Add a box on this arrow' });
    const sb = await step.boundingBox();
    check(!!sb && sb.width >= 44 && sb.height >= 44 && inWindow(sb), '5. a selected arrow has a + on it, 44 px or more');
    await page.screenshot({ path: path.join(OUT, 'chart-step.png') });
    await step.tap();
    await typeOnChart(page, '(via portal) CRH');
    c = await stored(page);
    check(arrowsOf(c).includes('Brain → CRH') && arrowsOf(c).includes('CRH → Hypothalamus'), `5. CRH is on the arrow (${JSON.stringify(arrowsOf(c))})`);
    const toCrh = c.arrows.find((a) => a.to === idOf(c, 'CRH'));
    check(toCrh.label === 'Via portal', `5. its arrow has the label typed (${toCrh.label})`);

    /* 6. A tap on the label of a selected arrow types over it. */
    await tapArrow(page, toCrh.id);
    await page.locator(`.chart-svg [data-label="${toCrh.id}"]`).tap();
    const le = page.locator('.label-editor');
    await page.screenshot({ path: path.join(OUT, 'chart-label.png') });
    check((await le.isVisible()) && (await le.inputValue()) === 'Via portal', '6. the label opens for typing on the chart');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('portal veins');
    await page.keyboard.press('Enter');
    c = await stored(page);
    check(c.arrows.find((a) => a.id === toCrh.id).label === 'Portal veins' && (await le.count()) === 0, '6. Enter keeps "Portal veins" and closes it');
    check((await svgText(page)).includes('Portal veins'), '6. the chart shows the new label');

    /* 7. A second tap on a selected box opens it; typing a name already there links to it. */
    const boxesBefore = boxesOf(c).length;
    const crh = idOf(c, 'CRH');
    await tapAway(page);
    await boxOnChart(page, crh).tap();
    await page.waitForTimeout(600);
    check((await page.locator('.inline-editor').count()) === 0, '7. one tap only selects');
    await boxOnChart(page, crh).tap();
    await page.waitForSelector('.inline-editor');
    await page.keyboard.press('End');
    await page.keyboard.type(' → cortisol');
    await tapAway(page);
    await page.waitForTimeout(400);
    c = await stored(page);
    check(boxesOf(c).length === boxesBefore && arrowsOf(c).includes('CRH → Cortisol'), `7. "CRH → cortisol" draws an arrow to the Cortisol already there (${JSON.stringify(arrowsOf(c))})`);
    check(boxesOf(c).find((b) => b.id === crh).text === 'CRH', '7. and CRH keeps its name');

    /* 8. Selecting in the list brings the box into view on the chart. */
    const scroller = page.locator('.canvas-scroll');
    const cort = idOf(c, 'Cortisol');
    const inView = async () => {
      const s = await scroller.boundingBox();
      const b = await boxOnChart(page, cort).boundingBox();
      return b.y >= s.y && b.y + b.height <= s.y + s.height && b.x >= s.x && b.x + b.width <= s.x + s.width;
    };
    for (let i = 0; i < 8; i++) {
      await page.getByRole('button', { name: 'Zoom in' }).tap();
      await scroller.evaluate((el) => el.scrollTo(0, 0));
      await page.waitForTimeout(80);
      if (!(await inView())) break;
    }
    check(!(await inView()), '8. zoomed in, Cortisol is out of view');
    await item(page, 'Cortisol').tap();
    await page.waitForTimeout(900);
    check(await inView(), '8. tapping Cortisol in the list scrolls the chart to it');
    await page.getByRole('button', { name: 'Fit to width' }).tap();
    await page.waitForTimeout(200);

    /* 9. No dragging: nothing is draggable, and a box stays put under a drag. */
    check((await page.locator('[draggable="true"]').count()) === 0, '9. nothing on the page is draggable');
    const before9 = JSON.stringify((await stored(page)).rows);
    const b9 = await boxOnChart(page, cort).boundingBox();
    await page.mouse.move(b9.x + b9.width / 2, b9.y + b9.height / 2);
    await page.mouse.down();
    await page.mouse.move(b9.x + b9.width / 2 + 140, b9.y + b9.height / 2 + 90, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const a9 = await boxOnChart(page, cort).boundingBox();
    check(JSON.stringify((await stored(page)).rows) === before9 && Math.abs(a9.x - b9.x) < 1 && Math.abs(a9.y - b9.y) < 1, '9. a drag moves no box');

    /* 10. A tap on empty chart space clears the selection. */
    await boxOnChart(page, cort).tap();
    check((await page.locator('.plus-btn').count()) > 0, '10. a selected box has its + buttons');
    await tapAway(page);
    await page.waitForTimeout(150);
    check((await page.locator('.plus-btn').count()) === 0 && (await page.locator('.sel-box').count()) === 0 && (await page.locator('.sel-bar').count()) === 0, '10. a tap on empty space clears the selection; the + buttons and the toolbar go');

    /* 11. The toolbar by a selected box: big buttons, inside the window, over neither the box nor its + buttons. */
    const bar = page.locator('.sel-bar');
    const barTool = (name) => bar.getByRole('button', { name, exact: true });
    const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    for (const text of ['Cortisol', 'Stress']) {
      const id = idOf(c, text);
      await boxOnChart(page, id).tap();
      const bb = await bar.boundingBox();
      const boxRect = await boxOnChart(page, id).boundingBox();
      const sizes = await bar.getByRole('button').evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height]));
      check(!!bb && inWindow(bb) && sizes.length >= 8 && sizes.every(([w, h]) => w >= 44 && h >= 44), `11. ${text}: the toolbar shows inside the window, ${sizes.length} buttons of 44 px or more`);
      const pluses = await page.locator('.plus-btn').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
      check(!overlaps(bb, boxRect) && pluses.every((r) => !overlaps(bb, r)), `11. ${text}: it covers neither the box nor a + button`);
      if (text === 'Stress') check(bb.y >= boxRect.y + boxRect.height, '11. with no room above the top box, the toolbar is below it');
      else check(bb.y + bb.height <= boxRect.y, '11. above a lower box');
    }

    /* 12. The box's arrow type from the toolbar. */
    await boxOnChart(page, cort).tap();
    await barTool('Stimulates').tap();
    c = await stored(page);
    const intoCort = c.arrows.find((a) => a.to === cort && !a.side && a.from === hypo);
    check(intoCort.kind === 'positive' && (await barTool('Stimulates').getAttribute('aria-pressed')) === 'true', '12. ⊕ on the box toolbar makes its arrow stimulate');

    /* 13. The arrow toolbar: ⊖ turns it red on the chart and in the list. */
    // Cortisol's + above and toolbar sit over the arrow into it: a tap on empty space first.
    await tapAway(page);
    await tapArrow(page, intoCort.id);
    await barTool('Inhibits').tap();
    c = await stored(page);
    const red = await page.evaluate(() => [...document.querySelectorAll('.chart-svg line, .chart-svg polyline, .chart-svg path')].some((e) => (e.getAttribute('stroke') || '').toLowerCase() === '#d1242f'));
    check(c.arrows.find((a) => a.id === intoCort.id).kind === 'negative' && red, '13. ⊖ on the arrow toolbar draws the arrow red');
    const sign13 = page.locator('.write .wl-row', { has: page.locator('textarea[aria-label^="Item Cortisol,"]') }).locator('.wl-sign');
    check(
      (await sign13.textContent()) === '⊖' && (await sign13.evaluate((el) => getComputedStyle(el).color)) === 'rgb(209, 36, 47)',
      '13. and the list shows Cortisol with a red ⊖',
    );
    await barTool('Label').tap();
    await page.waitForSelector('.label-editor');
    await page.keyboard.type('via blood');
    await page.keyboard.press('Enter');
    await barTool('Colour').tap();
    await page.getByRole('menuitemradio', { name: 'Blue' }).tap();
    await barTool('Dashed line').tap();
    await barTool('Points up').tap();
    c = await stored(page);
    const a13 = c.arrows.find((a) => a.id === intoCort.id);
    check(a13.label === 'Via blood' && a13.color === '#1f6feb' && a13.line?.dash === 'dashed' && a13.up === true, `13. Label, Colour, Dashed and Up from the toolbar (${JSON.stringify(a13)})`);
    await barTool('Points down').tap();
    const link = c.arrows.find((a) => a.from === crh && a.to === cort);
    await tapAway(page);
    await tapArrow(page, link.id);
    await barTool('Delete').tap();
    c = await stored(page);
    check(!c.arrows.some((a) => a.id === link.id) && (await bar.count()) === 0, '13. Delete removes the arrow, and its toolbar goes');

    /* 14. A category colour from the toolbar shows in the list's settings and the Style tab. */
    await page.getByRole('tab', { name: /^Style/ }).tap();
    await page.getByLabel('New category name').tap();
    await page.keyboard.type('Hormones');
    await page.keyboard.press('Enter');
    await page.getByRole('tab', { name: /^Write/ }).tap();
    await boxOnChart(page, cort).tap();
    await barTool('Category colour').tap();
    await page.getByRole('menuitemradio', { name: 'Hormones' }).tap();
    c = await stored(page);
    check(boxesOf(c).find((b) => b.id === cort).category === c.categories[0].id, '14. the toolbar puts Cortisol in Hormones');
    await barTool('All settings').tap();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, 'chart-more.png') });
    const catSelect = page.locator('.write .ip select[aria-label="Category of the box"]');
    check(
      (await catSelect.isVisible()) && (await catSelect.evaluate((el) => el.selectedOptions[0].textContent)) === 'Hormones',
      '14. All settings opens its look in its panel in the list, with Hormones as its category',
    );
    await page.getByRole('tab', { name: /^Style/ }).tap();
    check(await page.locator('.cat-box', { hasText: 'Cortisol' }).locator('input').isChecked(), '14. and the Style tab has Cortisol ticked in Hormones');
    await page.getByRole('tab', { name: /^Write/ }).tap();

    /* 15. Move out, Move in, Keep as typed and Edit text from the toolbar. */
    await tapAway(page);
    await boxOnChart(page, cort).tap();
    const lv = await levelOf(page, 'Cortisol');
    await barTool('Move out').tap();
    const out15 = await levelOf(page, 'Cortisol');
    await barTool('Move in').tap();
    check(out15 === lv - 1 && (await levelOf(page, 'Cortisol')) === lv, `15. Move out and Move in change its level (${lv} → ${out15} → ${await levelOf(page, 'Cortisol')})`);
    await barTool('Keep as typed').tap();
    c = await stored(page);
    check((await barTool('Keep as typed').getAttribute('aria-pressed')) === 'true' && (c.keepCase ?? []).length === 1, '15. Keep as typed is on, and kept for its text');
    await barTool('Edit text').tap();
    check(await page.locator('.inline-editor').isVisible(), '15. Edit text opens it for typing');
    await page.keyboard.press('Escape');

    /* 16. Delete from the toolbar: the box goes, its text stays as a term. */
    c = await stored(page);
    await tapAway(page);
    await boxOnChart(page, idOf(c, 'Amygdala')).tap();
    await barTool('Delete').tap();
    c = await stored(page);
    check(!idOf(c, 'Amygdala') && !(await list(page)).some((x) => x.trim() === 'Amygdala'), '16. Delete removes Amygdala from the chart and the list');
    await page.getByRole('tab', { name: /^Terms/ }).tap();
    const unused = await page.locator('.term-row:not(.used) input.term-text').evaluateAll((els) => els.map((e) => e.value));
    check(unused.includes('Amygdala'), `16. Terms lists Amygdala as not used (${JSON.stringify(unused)})`);
    await page.getByRole('tab', { name: /^Write/ }).tap();

    await page.screenshot({ path: path.join(OUT, 'chart.png') });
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

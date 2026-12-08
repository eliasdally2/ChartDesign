/**
 * End-to-end test of dragging in the Write tab: an item is moved, with
 * everything under it, by holding its grip (⠿) and dragging, by touch or with
 * the mouse, on an iPad-sized touch screen. Chromium stands in for Safari here.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/write-drag.cjs       # APP_URL and OUT_DIR can be overridden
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

const box = (id, text) => ({ id, text, style: {} });
const arrow = (id, from, to, label = '') => ({ id, from, to, kind: 'default', label });

/** A with B, C, D and F under it, and E under D. */
const SIX = {
  ...SAMPLE,
  name: 'Six boxes',
  rows: [
    { id: 'r1', boxes: [box('a', 'A')] },
    { id: 'r2', boxes: [box('b', 'B'), box('c', 'C'), box('d', 'D'), box('f', 'F')] },
    { id: 'r3', boxes: [box('e', 'E')] },
  ],
  arrows: [arrow('e1', 'a', 'b'), arrow('e2', 'a', 'c'), arrow('e3', 'a', 'd'), arrow('e4', 'a', 'f'), arrow('e5', 'd', 'e')],
};
const SIX_LINES = ['A', '  ↓B', '  ↓C', '  ↓D', '    ↓E', '  ↓F'];

/** A, with B and C under it, D under B, and an arrow C → D labelled Feeds. */
const ABCD = {
  ...SAMPLE,
  name: 'Four boxes',
  rows: [
    { id: 'r1', boxes: [box('a', 'A')] },
    { id: 'r2', boxes: [box('b', 'B'), box('c', 'C')] },
    { id: 'r3', boxes: [box('d', 'D')] },
  ],
  arrows: [arrow('e1', 'a', 'b'), arrow('e2', 'a', 'c'), arrow('e3', 'b', 'd'), arrow('e4', 'c', 'd', 'Feeds')],
};

/** A; B and C under it; D and E under B; F under C, with a second arrow from B to F. */
const MERGE = {
  ...SAMPLE,
  name: 'A merge',
  rows: [
    { id: 'r1', boxes: [box('a', 'A')] },
    { id: 'r2', boxes: [box('b', 'B'), box('c', 'C')] },
    { id: 'r3', boxes: [box('d', 'D'), box('e', 'E'), box('f', 'F')] },
  ],
  arrows: [
    arrow('e1', 'a', 'b'),
    arrow('e2', 'a', 'c'),
    arrow('e3', 'b', 'd'),
    arrow('e4', 'b', 'e'),
    arrow('e5', 'c', 'f'),
    arrow('e6', 'b', 'f'),
  ],
};

/** A with B and C under it, X under B; Z beside A in the top row, with an arrow to X that came before B's. */
const CROSS = {
  ...SAMPLE,
  name: 'A cross-link',
  rows: [
    { id: 'r1', boxes: [box('a', 'A'), box('z', 'Z')] },
    { id: 'r2', boxes: [box('b', 'B'), box('c', 'C')] },
    { id: 'r3', boxes: [box('x', 'X')] },
  ],
  arrows: [arrow('e1', 'a', 'b'), arrow('e2', 'a', 'c'), arrow('e3', 'z', 'x'), arrow('e4', 'b', 'x')],
};

/** Forty items: eight at level 1, each with four under it. */
const FORTY = (() => {
  const tops = [];
  const subs = [];
  const arrows = [];
  for (let t = 1; t <= 8; t++) {
    tops.push(box(`t${t}`, `Top ${t}`));
    for (const k of 'abcd') {
      subs.push(box(`t${t}${k}`, `Item ${t}${k}`));
      arrows.push(arrow(`e${t}${k}`, `t${t}`, `t${t}${k}`));
    }
  }
  return { ...SAMPLE, name: 'Forty boxes', rows: [{ id: 'r1', boxes: tops }, { id: 'r2', boxes: subs }], arrows };
})();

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
  const cdp = await context.newCDPSession(page);

  /** A touch event: `points` are the [x, y] of each finger on the screen, the first finger first. */
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  /** The first finger goes down at `from` and slides to `to`, in steps; `others` are fingers already down that stay. */
  const slide = async (from, to, steps = 12, others = []) => {
    for (let k = 1; k <= steps; k++) {
      const at = [from[0] + ((to[0] - from[0]) * k) / steps, from[1] + ((to[1] - from[1]) * k) / steps];
      await touch('touchMove', [at, ...others]);
    }
  };

  /** The list as lines: two spaces a level, the arrow's sign, the text. */
  const lines = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.write .wl')].map(
        (l) => `${'  '.repeat(Number(l.dataset.depth))}${l.querySelector('.wl-sign')?.textContent ?? ''}${l.querySelector('textarea').value}`,
      ),
    );
  /** Waits up to 2 s for `fn(arg)` in the page to be true; whether it became true. */
  const until = (fn, arg, timeout = 2000) =>
    page
      .waitForFunction(fn, arg, { timeout })
      .then(() => true)
      .catch(() => false);
  /** The lines, once they are `want` (or after 2 s). */
  const linesNow = async (want) => {
    await until(
      (want) =>
        JSON.stringify(
          [...document.querySelectorAll('.write .wl')].map(
            (l) => `${'  '.repeat(Number(l.dataset.depth))}${l.querySelector('.wl-sign')?.textContent ?? ''}${l.querySelector('textarea').value}`,
          ),
        ) === JSON.stringify(want),
      want,
    );
    return lines();
  };
  const line = (text) => page.locator('.write .wl', { has: page.locator(`textarea[aria-label^="Item ${text},"]`) });
  const grip = (text) => page.getByRole('button', { name: `Move “${text}”`, exact: true });
  const center = async (loc) => {
    const r = await loc.boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  /** The y between two lines that follow each other. */
  const between = async (above, below) => {
    const [a, b] = [await line(above).boundingBox(), await line(below).boundingBox()];
    return (a.y + a.height + b.y) / 2;
  };
  /** The text of the first element that `sel` finds (innerText: one line a block), or null when there is none. */
  const text = (sel) => page.evaluate((sel) => document.querySelector(sel)?.innerText ?? null, sel);
  const undo = page.locator('.topbar').getByRole('button', { name: 'Undo' });
  const toast = page.locator('.toast');
  const scrollTop = () => page.locator('.write-scroll').evaluate((el) => el.scrollTop);

  await page.goto(URL);

  /* ---- a touch drag: C down past two lines and a level in ---- */
  await startWithSample(page, WRITE_TAB, SIX);
  same(await lines(), SIX_LINES, 'a chart of six boxes');
  check(await undo.isDisabled(), 'with nothing to undo');
  let from = await center(grip('C'));
  let to = [from[0] + 30, await between('E', 'F')];
  await touch('touchStart', [from]);
  await slide(from, to);
  check(await until(() => !!document.querySelector('.wl-drop')), 'a drag from the grip shows the drop line');
  same(await text('.wl-drop-tag'), 'Level 3 · under “D”', 'its tag says the level and the item it goes under');
  same(await text('.wl-drag-card'), 'C', 'a card with the item’s text follows the finger');
  same(await page.locator('.write .wl.faded').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['c'], 'the item being dragged is faded');
  await page.screenshot({ path: path.join(OUT, 'write-drag.png') });
  await touch('touchEnd', []);
  const moved = ['A', '  ↓B', '  ↓D', '    ↓E', '    ↓C', '  ↓F'];
  same(await linesNow(moved), moved, 'on release C is there, one level more: under D, after E');
  check((await page.locator('.wl-drop, .wl-drag-card').count()) === 0, 'the drop line and the card go');
  same(await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['c'], 'the moved line is selected');
  check(
    await until(() => {
      const [c, e] = ['c', 'e'].map((id) => document.querySelector(`.chart-svg [data-box="${id}"]`)?.getBBox());
      return !!c && !!e && Math.abs(c.y - e.y) < 1;
    }),
    'the chart follows: C is drawn in the row of E',
  );
  check(
    await until(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')).arrows.some((a) => a.from === 'd' && a.to === 'c')),
    'with its arrow now from D',
  );
  await undo.tap();
  same(await linesNow(SIX_LINES), SIX_LINES, 'one Undo restores the lines');
  check(await undo.isDisabled(), 'the drop was one step');

  /* ---- the mouse ---- */
  await startWithSample(page, WRITE_TAB, SIX);
  from = await center(grip('C'));
  to = [from[0] + 30, await between('E', 'F')];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 12 });
  check(await until(() => document.querySelector('.wl-drop-tag')?.textContent === 'Level 3 · under “D”'), 'a mouse drag shows the same drop line');
  await page.mouse.up();
  same(await linesNow(moved), moved, 'and drops C in the same place');
  await undo.tap();
  same(await linesNow(SIX_LINES), SIX_LINES, 'one Undo restores the lines');

  /* ---- what moves nothing ---- */
  await startWithSample(page, WRITE_TAB, SIX);
  await grip('C').tap();
  await page.waitForTimeout(300);
  same(await lines(), SIX_LINES, 'a tap on a grip changes nothing');
  check(await undo.isDisabled(), 'and adds no Undo step');
  check((await page.locator('.wl-drop').count()) === 0, 'and shows no drop line');

  from = await center(grip('C'));
  await touch('touchStart', [from]);
  await slide(from, [from[0], from[1] + 30], 4);
  check(await until(() => !!document.querySelector('.wl-drop')), 'a drag that goes a little way');
  await slide([from[0], from[1] + 30], from, 4);
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  same(await lines(), SIX_LINES, 'and comes back to where it started changes nothing');
  check(await undo.isDisabled(), 'and adds no Undo step');

  // A second finger: D, with E under it, is being dragged.
  from = await center(grip('D'));
  to = [from[0] + 30, await between('A', 'B')];
  await touch('touchStart', [from]);
  await slide(from, to);
  same(await text('.wl-drag-card'), 'D\n+ 1 sub-item', 'the card says how many items come with it');
  same(await page.locator('.write .wl.faded').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['d', 'e'], 'they are faded with it');
  const second = await center(line('F').locator('textarea'));
  await touch('touchStart', [to, second]);
  check(await until(() => !document.querySelector('.wl-drop')), 'a second finger cancels the drag: the drop line goes');
  check((await page.locator('.write .wl.faded').count()) === 0, 'and nothing is faded');
  await touch('touchMove', [[to[0], to[1] + 10], second]);
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  same(await lines(), SIX_LINES, 'the lines are unchanged');
  check(await undo.isDisabled(), 'and there is nothing to undo');

  // Escape on a keyboard.
  from = await center(grip('C'));
  to = [from[0], await between('E', 'F')];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  check(await until(() => !!document.querySelector('.wl-drop')), 'a mouse drag');
  await page.keyboard.press('Escape');
  check(await until(() => !document.querySelector('.wl-drop')), 'is cancelled by Escape');
  await page.mouse.up();
  await page.waitForTimeout(300);
  same(await lines(), SIX_LINES, 'and changes nothing');
  check(await undo.isDisabled(), 'with nothing to undo');

  /* ---- typing in one line while another is dragged ---- */
  await startWithSample(page, WRITE_TAB, SIX);
  const fieldOf = (text) => line(text).locator('textarea');
  await fieldOf('B').tap();
  await fieldOf('B').evaluate((el) => {
    el.typedIn = true;
  });
  from = await center(grip('D'));
  to = [from[0], await between('A', 'B')];
  await touch('touchStart', [from]);
  await slide(from, to);
  await touch('touchEnd', []);
  const upB = ['A', '  ↓D', '    ↓E', '  ↓B', '  ↓C', '  ↓F'];
  same(await linesNow(upB), upB, 'D, dragged while B is typed in, goes before B');
  await page.waitForTimeout(200);
  check(await page.evaluate(() => document.activeElement?.typedIn === true), 'B’s field keeps the focus: the cursor does not go to D');
  same(await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id)), ['b'], 'and B stays the line worked on');
  await page.keyboard.type('x');
  same(await lines(), ['A', '  ↓D', '    ↓E', '  ↓Bx', '  ↓C', '  ↓F'], 'typing goes on in B');
  // Typing in the item dragged, or under it: the cursor goes with it, into its line.
  await startWithSample(page, WRITE_TAB, SIX);
  await fieldOf('E').tap();
  from = await center(grip('D'));
  to = [from[0], await between('A', 'B')];
  await touch('touchStart', [from]);
  await slide(from, to);
  await touch('touchEnd', []);
  same(await linesNow(upB), upB, 'D, dragged while E under it is typed in, goes before B');
  await page.waitForTimeout(200);
  same(await page.evaluate(() => document.activeElement?.closest('.wl')?.dataset.id), 'd', 'and the cursor is in D’s line');

  /* ---- one level in after a collapsed item ---- */
  await startWithSample(page, WRITE_TAB, SIX);
  await page.getByRole('button', { name: 'Hide what is under “D”' }).tap();
  same(await lines(), ['A', '  ↓B', '  ↓C', '  ↓D', '  ↓F'], 'D collapsed');
  from = await center(grip('B'));
  to = [from[0] + 30, await between('D', 'F')];
  await touch('touchStart', [from]);
  await slide(from, to);
  check(await until(() => document.querySelector('.wl-drop-tag')?.textContent === 'Level 3 · under “D”'), 'one level in after D: under D');
  await touch('touchEnd', []);
  const last = ['A', '  ↓C', '  ↓D', '    ↓E', '    ↓B', '  ↓F'];
  same(await linesNow(last), last, 'B becomes D’s last sub-item, after the hidden E');
  check((await page.getByRole('button', { name: 'Hide what is under “D”' }).getAttribute('aria-expanded')) === 'true', 'and D opens');

  /* ---- a drop that takes an arrow away ---- */
  await startWithSample(page, WRITE_TAB, ABCD);
  same(await lines(), ['A', '  ↓B', '    ↓D', '  ↓C'], 'a chart with an arrow from C to D');
  /** The chart's terms, as saved (a moment after a change). */
  const terms = async () => {
    await page.waitForTimeout(450);
    return page.evaluate(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')).textList ?? null);
  };
  const termsBefore = await terms();
  from = await center(grip('D'));
  await touch('touchStart', [from]);
  await slide(from, [from[0] - 30, from[1]]);
  check(await until(() => document.querySelector('.wl-drop-tag')?.textContent === 'Level 2 · under “A”'), 'D dragged a level out');
  await touch('touchEnd', []);
  same(await linesNow(['A', '  ↓B', '  ↓D', '  ↓C']), ['A', '  ↓B', '  ↓D', '  ↓C'], 'D is at level 2, in the row of C');
  check(await until(() => !!document.querySelector('.toast')), 'a notice comes');
  same(await toast.locator('.toast-text').textContent(), '1 arrow went: C → D; they are now on the same level.', 'and says which arrow went');
  check(((await terms()) ?? '').includes('Feeds'), 'its label stays as a term');
  await toast.getByRole('button', { name: 'Undo' }).tap();
  same(await linesNow(['A', '  ↓B', '    ↓D', '  ↓C']), ['A', '  ↓B', '    ↓D', '  ↓C'], 'Undo in the notice gives back the lines');
  check(
    await until(() => JSON.parse(localStorage.getItem('chartdesign:chart:v1')).arrows.some((a) => a.from === 'c' && a.to === 'd' && a.label === 'Feeds')),
    'and the arrow from C to D with its label',
  );
  same(await terms(), termsBefore, 'and the terms are as before the move');

  /* ---- with merging arrows, the drop line and its tag say where the item really lands ---- */
  /**
   * Drags the item `text` by touch to `to`, and drops it: the tag, the line the drop line was drawn under, and then where
   * the item landed: the line before it, its level and the item it is under.
   */
  const dropAt = async (text, to) => {
    const from = await center(grip(text));
    await touch('touchStart', [from]);
    await slide(from, to);
    await until(() => !!document.querySelector('.wl-drop'));
    const tag = await page.locator('.wl-drop-tag').textContent();
    const under = await page.evaluate(() => {
      const r = document.querySelector('.wl-drop').getBoundingClientRect();
      const y = r.top + r.height / 2;
      const above = [...document.querySelectorAll('.write .wl')].filter((l) => l.getBoundingClientRect().bottom <= y + 2);
      return above[above.length - 1]?.querySelector('textarea').value ?? null;
    });
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    const landed = await page.evaluate((text) => {
      const ls = [...document.querySelectorAll('.write .wl')].map((l) => [Number(l.dataset.depth), l.querySelector('textarea').value]);
      const k = ls.findIndex(([, t]) => t === text);
      const parent = ls.slice(0, k).reverse().find(([d]) => d === ls[k][0] - 1);
      return { after: ls[k - 1]?.[1] ?? null, tag: `Level ${ls[k][0] + 1} · ${parent ? `under “${parent[1]}”` : 'top level'}` };
    }, text);
    return { tag, under, landed };
  };
  await startWithSample(page, WRITE_TAB, MERGE);
  same(await lines(), ['A', '  ↓B', '    ↓D', '    ↓E', '  ↓C', '    ↓F'], 'a chart where F has arrows from C and from B');
  let drop = await dropAt('D', [(await center(grip('D')))[0], await between('C', 'F')]);
  same(
    await lines(),
    ['A', '  ↓B', '    ↓E', '  ↓C', '    ↓F', '    ↓D'],
    'D dragged to the first place under C lands after F: its row keeps F with B’s boxes',
  );
  same(drop.tag, drop.landed.tag, `the tag said where it went (${drop.tag})`);
  same(drop.under, drop.landed.after, `and the drop line was drawn under the line it follows (${drop.landed.after})`);
  await startWithSample(page, WRITE_TAB, CROSS);
  same(await lines(), ['A', '  ↓B', '    ↓X', '  ↓C', 'Z'], 'a chart where Z has an arrow to X, under B');
  from = await center(grip('X'));
  drop = await dropAt('X', [from[0] - 30, from[1]]);
  same(await lines(), ['A', '  ↓B', '  ↓C', 'Z', '  ↓X'], 'X dragged a level out goes under Z: its arrow from Z came first');
  same(drop.tag, drop.landed.tag, `the tag said where it went (${drop.tag})`);
  same(drop.under, drop.landed.after, `and the drop line was drawn under the line it follows (${drop.landed.after})`);

  /* ---- a long list ---- */
  await startWithSample(page, WRITE_TAB, FORTY);
  const forty = await lines();
  same(forty.length, 40, 'a chart of forty items');
  same(await scrollTop(), 0, 'its list at the top');
  // A swipe on a line's text, not its grip.
  from = await center(line('Item 3a').locator('textarea'));
  await touch('touchStart', [from]);
  await slide(from, [from[0], from[1] - 300], 10);
  await touch('touchEnd', []);
  check(await until(() => document.querySelector('.write-scroll').scrollTop > 100), 'a swipe up on a line’s text scrolls the list');
  check((await page.locator('.wl-drop').count()) === 0, 'and starts no drag');
  await page.waitForTimeout(300);
  same(await lines(), forty, 'and moves nothing');
  check(await undo.isDisabled(), 'and changes nothing');

  await startWithSample(page, WRITE_TAB, FORTY);
  const view = await page.locator('.write-scroll').boundingBox();
  const bottom = Math.min(view.y + view.height, 1180);
  /** The last line wholly in sight. */
  const ended = await page.evaluate((bottom) => {
    const ls = [...document.querySelectorAll('.write .wl')];
    return ls.filter((l) => l.getBoundingClientRect().bottom <= bottom).length - 1;
  }, bottom);
  check(ended > 4 && ended < 35, `the list first ends at line ${ended + 1} of 40`);
  from = await center(grip('Item 1a'));
  to = [from[0], bottom - 8];
  await touch('touchStart', [from]);
  await slide(from, to, 16);
  check(await until(() => document.querySelector('.write-scroll').scrollTop > 400, undefined, 5000), 'holding a drag near the bottom edge scrolls the list');
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  const after = await lines();
  const at = after.indexOf('  ↓Item 1a');
  check(after.length === 40 && at > ended, `the drop lands below where the list first ended (line ${at + 1})`);
  await page.screenshot({ path: path.join(OUT, 'write-drag-long.png') });

  same(errors, [], 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

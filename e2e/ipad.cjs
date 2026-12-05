// Touch-screen pass at iPad sizes. Chromium stands in for Safari here, so this
// checks layout and touch handling, not WebKit rendering.
//   APP_URL=http://localhost:4173/ node e2e/ipad.cjs
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');

const APP_URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT_DIR = process.env.OUT_DIR || 'test-results';
const SAFARI_IPAD_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};

async function openAt(browser, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: false,
    userAgent: SAFARI_IPAD_UA,
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP_URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  await page.waitForTimeout(300);
  return { context, page, errors };
}

async function topbarFits(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.topbar');
    const btns = [...bar.querySelectorAll('button')];
    return bar.scrollWidth <= bar.clientWidth + 1 && btns.every((b) => b.getBoundingClientRect().right <= innerWidth + 1);
  });
}

/** Every tab is on screen, none cut off. */
async function tabsFit(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.tabs');
    const tabs = [...bar.querySelectorAll('[role=tab]')];
    const labels = [...bar.querySelectorAll('.tab-label')];
    return (
      tabs.length === 6 &&
      bar.scrollWidth <= bar.clientWidth + 1 &&
      labels.every((l) => l.scrollWidth <= l.clientWidth + 1 && l.getBoundingClientRect().width <= l.parentElement.getBoundingClientRect().width + 1)
    );
  });
}

const inspectorTitle = (page) => page.locator('.insp-title').textContent();

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    // Portrait iPad (10th gen / Air).
    {
      const { context, page, errors } = await openAt(browser, 820, 1180);
      check(await topbarFits(page), 'portrait: top bar fits');
      const panes = await page.evaluate(() =>
        [...document.querySelectorAll('.pane')].map((p) => Math.round(p.getBoundingClientRect().width)),
      );
      check(panes.length === 2 && panes.every((w) => w > 350), `portrait: two halves side by side (${panes})`);
      check(await tabsFit(page), 'portrait: the tabs fit');
      await page.getByRole('tab', { name: 'Build' }).tap();
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-portrait.png') });

      const box = page.locator('.chart-svg [data-box]').nth(1);
      await box.tap();
      check((await inspectorTitle(page)) === 'Box', 'tap selects a box');

      // Double tap edits in place.
      await page.waitForTimeout(600);
      await box.tap();
      await box.tap();
      const editor = page.locator('.inline-editor');
      check(await editor.isVisible(), 'double tap opens the text editor');
      check(await editor.evaluate((el) => el === document.activeElement), 'editor has focus');

      // A term tapped under the editor lands even when Safari has taken the focus away first.
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('Hepat');
      const chip = page.locator('.term-suggest .term-chip', { hasText: 'Hepatic glucose output' });
      check((await chip.count()) === 1, 'the editor offers a term while typing');
      await editor.evaluate((el) => el.blur());
      const landed = await chip.tap({ timeout: 200 }).then(
        () => true,
        () => false,
      );
      check(landed && (await editor.inputValue({ timeout: 1000 }).catch(() => '')) === 'Hepatic glucose output', 'a term tapped just after the editor lost focus still lands');
      check(await editor.evaluate((el) => el === document.activeElement, null, { timeout: 1000 }).catch(() => false), 'the editor has its focus back');
      if (!landed) {
        await box.tap();
        await box.tap();
      }

      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('Tapped text');
      await page.locator('.canvas-scroll').tap({ position: { x: 16, y: 12 } });
      const closed = await editor.waitFor({ state: 'hidden', timeout: 1000 }).then(
        () => true,
        () => false,
      );
      check(closed, 'tapping outside closes the editor');
      check((await page.locator('.chart-svg text', { hasText: 'Tapped text' }).count()) === 1, 'typed text is drawn');
      check((await inspectorTitle(page)) === 'Whole chart', 'tapping the background deselects');

      // Arrows are easy to hit with a finger: tap a few px beside the line.
      const pt = await page.evaluate(() => {
        const hit = document.querySelector('.chart-svg polyline.hit');
        const svg = hit.ownerSVGElement;
        const pts = hit.points;
        const a = pts.getItem(pts.numberOfItems - 2);
        const b = pts.getItem(pts.numberOfItems - 1);
        const m = svg.getScreenCTM();
        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2;
        return { x: m.a * x + m.e + 6, y: m.d * y + m.f };
      });
      await page.touchscreen.tap(pt.x, pt.y);
      check((await inspectorTitle(page)) === 'Arrow', 'tap next to an arrow selects it');

      // Pinch (Safari sends gesture events).
      const before = await page.locator('.zoom-value').innerText();
      await page.evaluate(() => {
        const el = document.querySelector('.canvas-scroll');
        el.dispatchEvent(new Event('gesturestart', { cancelable: true }));
        const g = new Event('gesturechange', { cancelable: true });
        g.scale = 1.5;
        el.dispatchEvent(g);
      });
      await page.waitForTimeout(100);
      const after = await page.locator('.zoom-value').innerText();
      check(parseInt(after) > parseInt(before), `pinch zooms the chart (${before} → ${after})`);

      // Download by touch.
      await page.getByRole('button', { name: 'Download' }).tap();
      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('menuitem', { name: /^Markdown \(\.md\)\s*Exact/ }).tap(),
      ]);
      check(dl.suggestedFilename().endsWith('.md'), 'download works by touch');

      // The menu closes when tapping elsewhere.
      await page.getByRole('button', { name: 'Download' }).tap();
      await page.locator('.canvas-scroll').tap({ position: { x: 16, y: 12 } });
      check((await page.locator('.menu-list').count()) === 0, 'menu closes on an outside tap');

      // Natural language by touch: the tab is reachable, and the insert buttons
      // leave the cursor (and so the keyboard) in the text.
      const nlTab = page.getByRole('tab', { name: 'Lines' });
      await nlTab.scrollIntoViewIfNeeded();
      await nlTab.tap();
      const nl = page.getByLabel('Connections, one per line');
      await nl.tap();
      await page.keyboard.press('Control+End');
      await page.keyboard.type('\nTouch');
      await page.getByRole('button', { name: '→', exact: true }).tap();
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      await page.keyboard.type('Typed');
      check(focused === 'Connections, one per line', 'natural language: insert button keeps the cursor in the text');
      check((await nl.inputValue()).endsWith('Touch → Typed'), 'natural language: typed after the inserted arrow');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-natural-language.png') });

      check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
      await context.close();
    }

    // Landscape iPad.
    {
      const { context, page, errors } = await openAt(browser, 1180, 820);
      check(await topbarFits(page), 'landscape: top bar fits');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-landscape.png') });
      check(errors.length === 0, 'landscape: no page errors');
      await context.close();
    }

    // iPad mini portrait.
    {
      const { context, page } = await openAt(browser, 744, 1133);
      check(await topbarFits(page), 'iPad mini: top bar fits');
      check(await tabsFit(page), 'iPad mini: the tabs fit');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-mini.png') });
      await context.close();
    }

    // Split View: a narrow window stacks the halves.
    {
      const { context, page, errors } = await openAt(browser, 375, 820);
      check(await topbarFits(page), 'narrow: top bar fits');
      const stacked = await page.evaluate(() => {
        const [a, b] = [...document.querySelectorAll('.pane')].map((p) => p.getBoundingClientRect());
        return b.top >= a.bottom - 1 && a.width > 300 && b.width > 300;
      });
      check(stacked, 'narrow: editor above, chart below');
      check(await tabsFit(page), 'narrow: the tabs fit');
      // The start screen by touch, in the small chart half.
      await page.getByRole('button', { name: 'New' }).tap();
      const start = page.getByRole('region', { name: 'Start a chart' });
      const fits = await start.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
      check(fits, 'narrow: the start screen fits across');
      await start.getByRole('button', { name: /Type lines/ }).tap();
      check((await page.getByRole('tab', { name: 'Lines' }).getAttribute('aria-selected')) === 'true', 'narrow: start screen opens Lines');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-narrow.png') });
      check(errors.length === 0, 'narrow: no page errors');
      await context.close();
    }
  } catch (e) {
    failed++;
    console.error(e);
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();

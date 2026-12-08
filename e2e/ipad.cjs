// Touch-screen pass at iPad sizes. Chromium stands in for Safari here, so this
// checks layout and touch handling, not WebKit rendering.
//   APP_URL=http://localhost:4173/ node e2e/ipad.cjs
const { chromium } = require('playwright');
const { startWithSample } = require('./sample.cjs');
const path = require('node:path');
const fs = require('node:fs');

const APP_URL = process.env.APP_URL || 'http://localhost:4173/';
const OUT_DIR = process.env.OUT_DIR || 'test-results';
const SAFARI_IPAD_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const WRITE_TAB = { 'chartdesign.tab': 'write' };

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};
const same = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  check(ok, ok ? what : `${what}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};

async function openAt(browser, width, height, { homeScreen = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: false,
    userAgent: SAFARI_IPAD_UA,
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  // Opened from the Home Screen, Safari runs the page as a web app of its own.
  if (homeScreen) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP_URL);
  await startWithSample(page, WRITE_TAB);
  await page.waitForTimeout(300);
  return { context, page, errors };
}

/** Every button of the top bar is on screen. */
const topbarFits = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.topbar');
    return bar.scrollWidth <= bar.clientWidth + 1 && [...bar.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= innerWidth + 1);
  });

/** The four tabs are on screen, their names in full. */
const tabsFit = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.tabs');
    const tabs = [...bar.querySelectorAll('[role=tab]')];
    const labels = [...bar.querySelectorAll('.tab-label')];
    return tabs.length === 4 && bar.scrollWidth <= bar.clientWidth + 1 && labels.every((l) => l.offsetWidth > 0 && l.scrollWidth <= l.clientWidth + 1);
  });

/**
 * The lines of Write, with the deepest one selected so that its ← and → show:
 * every button of the lines inside the list and big enough for a finger, and
 * (when `named`) every line's text field with room to type in.
 */
const linesFit = async (page, named) => {
  await page.locator('.write .wl[data-depth="3"] .wl-bullet').tap();
  return page.evaluate((named) => {
    const scroll = document.querySelector('.write-scroll');
    const pane = scroll.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('.write .wl button')].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect());
    const levels = document.querySelectorAll('.write .wl.sel .wl-level').length;
    const inside = scroll.scrollWidth <= scroll.clientWidth + 1 && buttons.every((r) => r.left >= pane.left - 1 && r.right <= pane.right + 1);
    const big = buttons.every((r) => r.width >= 44 - 0.5 && r.height >= 44 - 0.5);
    const room = Math.round(Math.min(...[...document.querySelectorAll('.write .wl-text')].map((t) => t.getBoundingClientRect().width)));
    return { ok: levels === 2 && inside && big && (!named || room >= 140), buttons: buttons.length, levels, inside, big, room };
  }, named);
};

const selectedText = (page) => page.locator('.write .wl.sel .wl-text').inputValue();
const focusedLabel = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    // Portrait iPad (10th gen / Air).
    {
      const { context, page, errors } = await openAt(browser, 820, 1180);
      check(await topbarFits(page), 'portrait: top bar fits');
      const panes = await page.evaluate(() => [...document.querySelectorAll('.pane')].map((p) => Math.round(p.getBoundingClientRect().width)));
      check(panes.length === 2 && panes.every((w) => w > 350), `portrait: two halves side by side (${panes})`);
      check(await tabsFit(page), 'portrait: the tabs fit');
      const bar = await linesFit(page, true);
      check(bar.ok, `portrait: the lines fit, every button of them big enough for a finger, every text with room (${JSON.stringify(bar)})`);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'portrait: the page does not scroll sideways');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-portrait.png') });

      // The list by touch: typing stays in the field while the line's buttons are tapped.
      const second = page.locator('.write .wl-text').nth(1);
      await second.tap();
      check((await selectedText(page)) === (await second.inputValue()), 'tap selects an item');
      const add = page.getByRole('button', { name: 'Add an item' });
      const box = await add.boundingBox();
      check(!!box && box.x >= 0 && box.x + box.width <= 410 && box.height >= 44, 'Add an item is inside the editor half, big enough for a finger');
      await page.locator('.write .wl.sel .wl-grip').tap();
      check((await focusedLabel(page)).startsWith('Item '), 'the field being typed in keeps the cursor (and the keyboard) when its grip is tapped');
      await add.tap();
      await page.keyboard.type('Glucagon falls');
      check((await selectedText(page)) === 'Glucagon falls', 'a tap on Add an item adds a box, ready to type in');
      const level = (name) => page.locator('.write .wl.sel').getByRole('button', { name });
      check(await level('One level out').isDisabled(), '← is off where there is no level to go out of');
      await level('One level in').tap();
      check((await focusedLabel(page)).startsWith('Item Glucagon falls, level 2'), '→ puts it a level in, and keeps the cursor in the item');
      await page.getByRole('button', { name: 'Arrows and settings of “Glucagon falls”' }).tap();
      const panel = page.locator('.write .ip');
      check(await panel.isVisible(), '⌄ opens the item’s panel, with its arrows');
      const fits = await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= 411);
      check(fits, 'which fits across the editor half');
      await panel.getByRole('button', { name: 'Place, or delete' }).tap();
      same(
        await panel.getByRole('radiogroup', { name: 'Place' }).getByRole('radio').evaluateAll((els) => els.map((e) => e.textContent.split(' “')[0])),
        ['Under', 'Left of', 'Right of'],
        'with the places for the new box: under the one above, or left or right of it',
      );
      await panel.getByRole('combobox', { name: 'Type of the arrow from “High blood glucose”' }).selectOption({ label: '⊖ Inhibits' });
      const sign = page.locator('.write .wl.sel .wl-row > .wl-sign');
      const red = (await sign.evaluate((el) => getComputedStyle(el).color)) === 'rgb(209, 36, 47)';
      check((await sign.textContent()) === '⊖' && red, 'a type picked by touch shows on the item, a red ⊖');
      await panel.getByRole('button', { name: 'Done' }).tap();
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-list.png') });

      // The chart by touch.
      const chartBox = page.locator('.chart-svg [data-box]').first();
      await chartBox.tap();
      check((await selectedText(page)) === 'High blood glucose', 'a box tapped on the chart is selected in the list');

      // Another tap on the selected box edits it in place (a double tap does too, on a box not yet selected).
      await page.waitForTimeout(600);
      await chartBox.tap();
      const editor = page.locator('.inline-editor');
      check(await editor.isVisible(), 'a tap on the selected box opens the text editor');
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
        await chartBox.tap();
        await chartBox.tap();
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
      check((await page.locator('.write .wl.sel').count()) === 0, 'tapping the background deselects');

      // Arrows are easy to hit with a finger: tap a few px beside the line.
      const pt = await page.evaluate(() => {
        const hit = document.querySelector('.chart-svg polyline.hit');
        const id = hit.dataset.arrow;
        const svg = hit.ownerSVGElement;
        const pts = hit.points;
        const a = pts.getItem(pts.numberOfItems - 2);
        const b = pts.getItem(pts.numberOfItems - 1);
        const m = svg.getScreenCTM();
        return { id, x: m.a * ((a.x + b.x) / 2) + m.e + 6, y: m.d * ((a.y + b.y) / 2) + m.f };
      });
      await page.touchscreen.tap(pt.x, pt.y);
      await page.waitForTimeout(450);
      const tapped = await page.evaluate((id) => JSON.parse(localStorage.getItem('chartdesign:chart:v1')).arrows.find((a) => a.id === id), pt.id);
      const lines = await page.locator('.write .wl.sel').evaluateAll((ls) => ls.map((l) => l.dataset.id));
      check(
        !!tapped && lines.length === 1 && lines[0] === (tapped.up ? tapped.to : tapped.from),
        'a tap next to an arrow selects it: the line it starts from is selected in the list',
      );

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
      check(parseInt(after, 10) > parseInt(before, 10), `pinch zooms the chart (${before} → ${after})`);

      // Saving by touch.
      await page.getByRole('button', { name: 'Save', exact: true }).tap();
      await page.getByRole('menuitem', { name: /^Markdown \(\.md\)\s*Exact/ }).tap();
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: /^Before saving as/ }).getByRole('button', { name: /^Save / }).tap()]);
      check(dl.suggestedFilename().endsWith('.md'), 'Save works by touch');
      await page.getByRole('button', { name: 'Save', exact: true }).tap();
      await page.locator('.canvas-scroll').tap({ position: { x: 16, y: 700 } });
      check((await page.locator('.menu-list').count()) === 0, 'a menu closes on a tap outside it');

      // The other views are a tap away under More, and their back button leads back to the list.
      await page.getByRole('button', { name: 'More' }).tap();
      const more = page.locator('.menu-list');
      const mb = await more.boundingBox();
      check(!!mb && mb.x >= 0 && mb.x + mb.width <= 820, 'the More menu is on screen');
      await more.getByRole('menuitem', { name: /Check the writing/ }).tap();
      check(await page.locator('.writing-panel').isVisible(), 'Check the writing opens by touch');
      // The back button still goes to the List tab (Task 18 sends it to Write).
      await page.locator('.view-head').getByRole('button', { name: 'List' }).tap();
      check((await page.locator('.writing-panel').count()) === 0 && (await page.locator('.list').isVisible()), 'and its back button leads back to the list');
      await page.getByRole('tab', { name: 'Write' }).tap();
      check(await page.locator('.write').isVisible(), 'and the Write tab to Write');
      // The Mermaid code is under Save, in a window that leaves the list in view.
      await page.getByRole('button', { name: 'Save' }).tap();
      await page.getByRole('menuitem', { name: /^Mermaid code…/ }).tap();
      const code = page.getByRole('dialog', { name: 'Mermaid code' });
      const cb = await code.boundingBox();
      check(!!cb && cb.x >= 0 && cb.x + cb.width <= 820 && (await page.locator('.write').isVisible()), 'the Mermaid code opens by touch, on screen, with the list in view');
      await code.getByRole('button', { name: 'Close' }).tap();
      check((await code.count()) === 0, 'and Close puts it away');

      check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
      await context.close();
    }

    // Landscape iPad.
    {
      const { context, page, errors } = await openAt(browser, 1180, 820);
      check(await topbarFits(page), 'landscape: top bar fits');
      check(await tabsFit(page), 'landscape: the tabs fit');
      check((await linesFit(page, true)).ok, 'landscape: the lines fit, every button of them big enough for a finger, every text with room');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-landscape.png') });
      check(errors.length === 0, 'landscape: no page errors');
      await context.close();
    }

    // iPad mini portrait.
    {
      const { context, page } = await openAt(browser, 744, 1133);
      check(await topbarFits(page), 'iPad mini: top bar fits');
      check(await tabsFit(page), 'iPad mini: the tabs fit');
      const bar = await linesFit(page, false);
      check(bar.ok, `iPad mini: the lines fit (${JSON.stringify(bar)})`);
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
      const bar = await linesFit(page, false);
      check(bar.ok, `narrow: the lines fit (${JSON.stringify(bar)})`);
      await page.locator('.write .wl-text').first().tap();
      const add = page.getByRole('button', { name: 'Add an item' });
      const box = await add.boundingBox();
      check(!!box && box.x >= 0 && box.x + box.width <= 375, 'narrow: Add an item is on screen');
      await add.tap();
      check((await page.locator('.write .wl').count()) === 6, 'narrow: a box is added by touch');
      // A new chart by touch: the presets are offered, each card big enough to tap.
      const chooser = page.getByRole('dialog', { name: 'New chart' });
      await page.getByRole('button', { name: 'More' }).tap();
      await page.getByRole('menuitem', { name: /New chart/ }).tap();
      const cards = await chooser.locator('.preset').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height, right: r.right })));
      check(cards.length === 13 && cards.every((c) => c.w >= 120 && c.h >= 44 && c.right <= 375), 'narrow: the ways in and the presets are cards that fit across and can be tapped');
      await chooser.getByRole('button', { name: /^Feedback loop/ }).tap();
      check((await page.locator('.write .wl').count()) === 4, 'narrow: a preset is chosen by touch');
      await page.waitForTimeout(80);
      check(
        await page.evaluate(() => {
          const t = document.activeElement;
          return t.tagName === 'TEXTAREA' && t.value === 'Hypothalamus' && t.selectionStart === 0 && t.selectionEnd === t.value.length;
        }),
        'narrow: its first box has the cursor, the sample text selected',
      );
      // The blank chart: the notes open, big enough to paste into.
      await page.getByRole('button', { name: 'More' }).tap();
      await page.getByRole('menuitem', { name: /New chart/ }).tap();
      await chooser.getByRole('button', { name: /^Blank/ }).tap();
      const notes = page.getByLabel('Notes for the AI to read');
      check(await notes.isVisible(), 'narrow: a new chart opens its notes');
      check(await notes.evaluate((el) => el.getBoundingClientRect().right <= innerWidth && el.offsetWidth > 280), 'narrow: the notes fit across');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-narrow.png') });
      check(errors.length === 0, 'narrow: no page errors');
      await context.close();
    }
    {
      // Full screen from the Home Screen: iPadOS fades the top edge of a web
      // app unless an opaque element covers it, and draws its fade over the
      // first few pixels; the top bar's buttons sit below that.
      const head = await (await fetch(APP_URL)).text();
      check(/name="apple-mobile-web-app-capable" content="yes"/.test(head), 'home screen: the page says it runs as a web app');
      check(/name="apple-mobile-web-app-status-bar-style" content="default"/.test(head), 'and asks for a solid status bar above it');
      check(!/viewport-fit=cover/.test(head), 'and does not lay itself out under the status bar');
      const manifest = /<link rel="manifest" href="([^"]+)"/.exec(head)?.[1];
      const app = manifest ? await (await fetch(new URL(manifest, APP_URL))).json().catch(() => null) : null;
      check(app?.display === 'standalone' && app?.theme_color === '#ffffff', `its manifest opens it full screen, in the top bar's colour (${manifest})`);
      const { context, page, errors } = await openAt(browser, 1180, 820, { homeScreen: true });
      const top = await page.evaluate(() => {
        const edge = document.querySelector('.top-edge');
        const r = edge?.getBoundingClientRect();
        const hit = document.elementFromPoint(innerWidth / 2, 2);
        const buttons = [...document.querySelectorAll('.topbar button, .topbar input')].filter((b) => b.offsetWidth > 0);
        return {
          edge: !!edge && getComputedStyle(edge).position === 'fixed' && r.top === 0 && r.width >= innerWidth && r.height >= 4,
          opaque: !!edge && getComputedStyle(edge).backgroundColor === 'rgb(255, 255, 255)',
          hit: hit === edge,
          firstControl: Math.min(...buttons.map((b) => b.getBoundingClientRect().top)),
          scrolls: document.scrollingElement.scrollHeight > innerHeight || document.body.scrollHeight > innerHeight,
        };
      });
      check(top.edge && top.opaque, 'home screen: an opaque strip covers the top edge');
      check(top.hit, 'and takes taps there, as iPadOS looks for');
      check(top.firstControl >= 16, `the top bar's buttons start below the fade (${Math.round(top.firstControl)}px down)`);
      check(!top.scrolls, 'the page itself never scrolls');
      check(await topbarFits(page), 'home screen: every button of the top bar is on screen');
      await page.screenshot({ path: path.join(OUT_DIR, 'ipad-home-screen.png') });
      check(errors.length === 0, 'home screen: no page errors');
      await context.close();
      // In Safari itself nothing changes.
      const tab = await openAt(browser, 1180, 820);
      const plain = await tab.page.evaluate(() => ({
        edge: [...document.querySelectorAll('.top-edge')].some((e) => e.offsetHeight > 0),
        bar: document.querySelector('.topbar').getBoundingClientRect().height,
      }));
      check(!plain.edge && Math.round(plain.bar) === 52, `in Safari the top bar is as before (${plain.bar}px, strip ${plain.edge ? 'shown' : 'hidden'})`);
      await tab.context.close();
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

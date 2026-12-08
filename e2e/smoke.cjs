/**
 * End-to-end smoke test: drives the real app in Chromium, through everything
 * around the list (which e2e/write.cjs covers) and the Ask AI box (e2e/ask.cjs, e2e/prepare.cjs):
 * editing on the chart, saving and opening files, and the other views.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/smoke.cjs            # APP_URL and OUT_DIR can be overridden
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

/** Write's list as lines: two spaces a level, the text, the label in brackets. */
const list = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.write .wl')].map((l) => {
      const label = l.querySelector('.wl-label');
      return `${'  '.repeat(Number(l.dataset.depth))}${l.querySelector('.wl-text').value}${label ? ` (${label.textContent})` : ''}`;
    }),
  );
const boxes = (page) => page.locator('.chart-svg [data-box]').count();
const arrows = (page) => page.locator('.chart-svg polyline.hit').count();
const drawn = (page, text) => page.locator('.chart-svg text', { hasText: text }).count();
const menu = async (page, name) => {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: new RegExp(name) }).click();
};
/** A new, empty chart: New chart offers the presets, with the blank one first. */
const newChart = async (page) => {
  await menu(page, 'New chart');
  await page.getByRole('dialog', { name: 'New chart' }).getByRole('button', { name: /^Blank/ }).click();
};
/** Back to the list, from one of the views under More or from another tab: Write's tab. */
const toList = async (page) => {
  await page.getByRole('tab', { name: 'Write' }).click();
  await page.waitForSelector('.write');
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  global.__page = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(URL);
  await startWithSample(page, { 'chartdesign.tab': 'write' });
  check((await boxes(page)) === 5 && (await arrows(page)) === 5, 'the sample chart shows 5 boxes and 5 arrows');
  check((await list(page)).length === 5, 'and the list has an item for each box');

  /* ---- the name ---- */
  await page.getByLabel('Chart name (used as the file name)').fill('Insulin and glucose');

  /* ---- typing on the chart ---- */
  const top = page.locator('.chart-svg [data-box]').first();
  await top.dblclick();
  const editor = page.locator('.inline-editor');
  check(await editor.isVisible(), 'a double click on a box opens its text on the chart');
  await editor.fill('Raised blood glucose');
  await page.keyboard.press('Control+Enter');
  check((await drawn(page, 'Raised blood glucose')) === 1, 'the typed text is drawn');
  check((await list(page))[0] === 'Raised blood glucose', 'and the list shows it');

  /* ---- delete on the chart, undo, redo ---- */
  await page.locator('.chart-svg [data-box]').nth(2).click();
  await page.locator('.canvas-scroll').focus().catch(() => {});
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Delete');
  check((await boxes(page)) === 4, 'Delete removes the box selected on the chart');
  await page.keyboard.press('Control+z');
  check((await boxes(page)) === 5, 'Ctrl+Z brings it back');
  await page.getByRole('button', { name: 'Redo' }).click();
  check((await boxes(page)) === 4, 'Redo removes it again');
  await page.getByRole('button', { name: 'Undo' }).click();
  check((await boxes(page)) === 5, 'and Undo undoes that');

  /* ---- the view ---- */
  const zoom = async () => parseInt(await page.locator('.zoom-value').innerText(), 10);
  const z0 = await zoom();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  check((await zoom()) > z0, `Zoom in enlarges the chart (${z0}% → ${await zoom()}%)`);
  await page.getByRole('button', { name: 'Fit to width' }).click();
  check((await zoom()) === z0, 'Fit to width goes back');
  await page.getByRole('button', { name: /Full width/ }).click();
  check(!(await page.locator('.pane.left').isVisible()), 'Full width hides the editor');
  await page.getByRole('button', { name: /Show editor/ }).click();
  check(await page.locator('.pane.left').isVisible(), 'Show editor brings it back');

  /* ---- a box beside a box, so the files hold one ---- */
  // A new item under Glucose uptake, then put on its right in its panel, with a label on its arrow.
  await page.locator('textarea[aria-label^="Item Glucose uptake"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Glycogen is made');
  await page.getByRole('button', { name: 'One level in' }).click();
  await page.getByRole('button', { name: 'Arrows and settings of “Glycogen is made”' }).click();
  const panel = page.locator('.write .ip');
  await panel.getByRole('button', { name: 'Place, or delete' }).click();
  await panel.getByRole('radio', { name: /^Right of “Glucose uptake/ }).click();
  await panel.getByRole('switch', { name: 'Label' }).click();
  await page.keyboard.type('in muscle');
  check((await boxes(page)) === 6 && (await drawn(page, 'in muscle')) === 1, 'a box added to the right is drawn with its label');
  await panel.getByRole('button', { name: 'Done' }).click();
  await page.screenshot({ path: path.join(OUT, 'built-chart.png') });

  /* ---- saving ---- */
  const download = async (label) => {
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // The check at Save opens first: Save in it saves.
    await page.getByRole('menuitem', { name: label }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: /^Before saving as/ }).getByRole('button', { name: /^Save / }).click()]);
    const file = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(file);
    return file;
  };
  const svgFile = await download(/^SVG/);
  check(path.basename(svgFile).startsWith('Insulin'), `the file takes the chart's name (${path.basename(svgFile)})`);
  const svg = fs.readFileSync(svgFile, 'utf8');
  check(svg.startsWith('<svg') && svg.includes('@font-face') && svg.includes('Raised blood glucose') && svg.includes('In muscle'), 'SVG file (the label with its capital)');
  check(svg.length < 40000, `the SVG holds only the letters it needs (${svg.length} bytes)`);
  {
    // The browser must accept the embedded font subset (it rejects broken fonts silently).
    const viewer = await context.newPage();
    await viewer.goto('file://' + svgFile);
    const faces = await viewer.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 300));
      return [...document.fonts].map((f) => `${f.family} ${f.weight} ${f.status}`);
    });
    check(faces.length > 0 && faces.every((f) => f.endsWith('loaded')), `its fonts load: ${faces.join(', ')}`);
    await viewer.screenshot({ path: path.join(OUT, 'exported-svg.png') });
    await viewer.close();
  }
  const png = fs.readFileSync(await download(/^PNG/));
  check(png.slice(1, 4).toString() === 'PNG' && png.length > 5000, `PNG file (${png.length} bytes)`);
  const pdf = fs.readFileSync(await download(/^PDF/));
  check(pdf.slice(0, 5).toString() === '%PDF-' && pdf.length > 5000, `PDF file (${pdf.length} bytes)`);
  const mdFile = await download(/^Markdown \(\.md\)\s*Exact drawing, embedded/);
  const md = fs.readFileSync(mdFile, 'utf8');
  check(md.includes('chartdesign-source:v1:') && md.includes('](data:image/svg+xml;base64,'), 'Markdown file with the drawing as an image');
  check(md.length < 60000, `it stays small (${md.length} bytes)`);
  const kept = path.join(OUT, 'chart-image.md');
  fs.renameSync(mdFile, kept);
  check(fs.readFileSync(await download(/inline SVG/), 'utf8').includes('<svg'), 'Markdown file with inline SVG');
  check(fs.readFileSync(await download(/Mermaid code only/), 'utf8').startsWith('```mermaid'), 'Markdown file with Mermaid code only');
  const mmd = fs.readFileSync(await download(/^Mermaid code \(\.mmd\)/), 'utf8');
  check(mmd.includes('flowchart TD') && mmd.includes('"side":"right"'), 'Mermaid .mmd file, with the box beside a box');

  /* ---- Mermaid code (under Save) ---- */
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('menuitem', { name: /^Mermaid code…/ }).click();
  await page.getByLabel('Show how a plain Mermaid app would draw this code').check();
  await page.waitForSelector('.plain-mermaid svg, .plain-mermaid .error', { timeout: 20000 });
  check((await page.locator('.plain-mermaid .error').count()) === 0, 'Mermaid itself draws the code the app writes');
  await page.screenshot({ path: path.join(OUT, 'mermaid-view.png') });
  await page.getByLabel('Mermaid code to open').fill('graph TD\n  A[Stress] --> B[Hypothalamus]\n  B -->|⊕ CRH| C[Pituitary]\n  B -->|⊖ x| D[Other]');
  await page.getByRole('button', { name: 'Open this code' }).click();
  await page.waitForTimeout(100);
  check((await boxes(page)) === 4, 'Mermaid code written by hand opens');
  await toList(page);
  same(await list(page), ['Stress', '  Hypothalamus', '    Pituitary (CRH)', '    Other (x)'], 'as a list, with its labels');
  same(
    await page.locator('.write .wl-row > .wl-sign').evaluateAll((els) => els.filter((e) => e.textContent !== '↓').map((e) => [e.textContent, getComputedStyle(e).color])),
    [
      ['⊕', 'rgb(26, 127, 55)'],
      ['⊖', 'rgb(209, 36, 47)'],
    ],
    'and its green and red arrows',
  );

  /* ---- opening a saved file ---- */
  await page.locator('input[type=file]:not([accept="image/*"])').setInputFiles(kept);
  await page.waitForTimeout(200);
  check((await boxes(page)) === 6 && (await arrows(page)) === 6, 'the saved .md opens again, every box and arrow in it');
  check((await page.getByLabel('Chart name (used as the file name)').inputValue()) === 'Insulin and glucose', 'with its name');
  same((await list(page)).slice(2, 4), ['    Glucose uptake into muscle and fat (GLUT4 translocation)', '      Glycogen is made (In muscle)'], 'and the box beside a box where it was');

  /* ---- Terms ---- */
  await page.getByRole('tab', { name: 'Terms' }).click();
  const terms = () => page.locator('.term-row .term-text').evaluateAll((ts) => ts.map((t) => t.value));
  check((await terms()).includes('Glycogen is made') && (await terms()).includes('In muscle'), 'Terms lists the words of the boxes and labels');
  const rename = page.getByLabel('Rename the term “Glycogen is made”');
  await rename.fill('Glycogen synthesis');
  // The name shows everywhere as it is typed, the field's label too: Enter leaves it.
  await page.keyboard.press('Enter');
  check((await drawn(page, 'Glycogen synthesis')) === 1 && (await drawn(page, 'Glycogen is made')) === 0, 'renaming a term renames its box');
  await page.getByLabel('What “Glycogen synthesis” stands for').fill('glucose stored as glycogen');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check((await page.getByRole('tab', { name: 'Terms' }).getAttribute('aria-selected')) === 'true', 'the open tab is remembered');
  check((await page.getByLabel('What “Glycogen synthesis” stands for').inputValue()) === 'Glucose stored as glycogen', 'and what a term stands for is kept, with its capital');

  /* ---- Style: categories ---- */
  const fills = () =>
    page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.chart-svg [data-box]')].map((g) => [g.textContent.trim(), g.querySelector('rect').getAttribute('fill')])));
  await page.getByRole('tab', { name: 'Style' }).click();
  const oneBox = (await page.locator('.style-panel .hint', { hasText: 'For one box' }).textContent()) ?? '';
  check(oneBox.includes('Write') && !/\blist\b/i.test(oneBox), 'the Style tab says where one box or arrow is styled: in Write, not the List');
  await page.getByLabel('New category name').fill('Physiology');
  await page.getByRole('button', { name: 'Add category' }).click();
  const phys = page.getByRole('region', { name: 'Category Physiology' });
  await phys.getByRole('checkbox', { name: 'Glycogen synthesis' }).check();
  const f = await fills();
  check(f['Glycogen synthesis'] === '#dbeafe' && f['Raised blood glucose'] === '#ffffff', 'a category colours the boxes ticked for it');
  check((await drawn(page, 'Physiology')) === 1, 'and the chart gets a legend');

  /* ---- a chain typed into one item ---- */
  await newChart(page);
  // Started from the Style tab: to Write, to type it.
  await toList(page);
  await page.locator('.write .wl-text').first().click();
  await page.keyboard.type('teh hypothalmus → (stimulate) pituatary → adrenal cortex → CO2');
  await page.keyboard.press('Enter');
  // The empty item Enter made goes again.
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  check((await boxes(page)) === 4 && (await arrows(page)) === 3, 'a chain typed into one item builds the chart');

  /* ---- Check the writing ---- */
  await menu(page, 'Check the writing');
  const change = (text) => page.locator('.writing-panel .change-row', { hasText: text });
  await change('Spelling: “hypothalamus”?').getByRole('button', { name: 'Accept', exact: true }).click();
  check((await drawn(page, 'teh hypothalamus')) === 1, 'Accept in the writing check fixes one word at a tap');
  await change('Chemical formula').getByRole('button', { name: 'Skip' }).click();
  check((await change('Chemical formula').count()) === 0, 'Skip hides the chemical formula change');
  const acceptAll = page.locator('.writing-panel').getByRole('button', { name: /^Accept all/ });
  check((await acceptAll.count()) === 1, 'Accept all is offered');
  await acceptAll.click();
  const texts = await page.$$eval('.chart-svg [data-box] text', (ts) => ts.map((t) => t.textContent));
  check(texts.includes('The hypothalamus') && texts.includes('Pituitary') && texts.includes('Adrenal cortex') && texts.includes('CO2'), 'Accept all does the rest, leaving what was skipped');
  await toList(page);
  same(await list(page), ['The hypothalamus', '  Pituitary', '    Adrenal cortex', '      CO2'], 'and the list follows');

  /* ---- a new chart ---- */
  await newChart(page);
  same(await list(page), [''], 'New chart starts with one empty item');
  check(await page.getByLabel('Notes for the AI to read').isVisible(), 'and the notes open, for the AI to read');
  check((await page.getByRole('tab', { name: 'Write' }).getAttribute('aria-selected')) === 'true', 'on the Write tab');
  await page.getByRole('button', { name: 'Undo' }).click();
  check((await boxes(page)) === 4, 'Undo brings the old chart back');

  same(errors, [], 'no errors in the console');
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  await global.__page?.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
  process.exit(1);
});

/**
 * End-to-end smoke test: drives the real app in Chromium.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node e2e/smoke.cjs            # APP_URL and OUT_DIR can be overridden
 *
 * Needs Playwright with a Chromium browser available to `require('playwright')`.
 */
const { chromium } = require('playwright');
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

/** Opens a tab kept under More (Writing, Mermaid code). */
async function openMore(page, name) {
  await page.getByRole('tab', { name: /More|Writing|Mermaid code/ }).click();
  await page.getByRole('menuitem', { name: new RegExp(name) }).click();
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  global.__page = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  check((await page.locator('.chart-svg [data-box]').count()) === 5, 'sample chart shows 5 boxes');

  // Start fresh and build a chart from the left panel.
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByRole('region', { name: 'Start a chart' }).getByRole('button', { name: /Box by box/ }).click();
  await page.keyboard.type('Stimulus');
  await page.getByRole('button', { name: 'Add row' }).click();
  await page.keyboard.type('Receptor');
  await page.getByRole('button', { name: 'Add box to row 2' }).click();
  await page.keyboard.type('Second receptor');
  const boxes = () => page.locator('.chart-svg [data-box]').count();
  check((await boxes()) === 3, 'three boxes after adding a row and a sibling');

  // The two row-2 boxes hang from the single row-1 box, mirrored.
  const pos = await page.evaluate(() =>
    [...document.querySelectorAll('.chart-svg [data-box]')].map((g) => {
      const r = g.querySelector('rect');
      return { x: +r.getAttribute('x'), w: +r.getAttribute('width'), y: +r.getAttribute('y') };
    }),
  );
  const cx = pos.map((p) => p.x + p.w / 2);
  check(Math.abs(cx[1] + cx[2] - 2 * cx[0]) < 0.05, 'children mirrored around the parent');
  check(pos[1].w === pos[2].w, 'same width in a row');

  // Change the second arrow to the green preset and label it, from the left panel.
  const secondCard = page.locator('.card').nth(2);
  await secondCard.getByRole('radio', { name: /Green/ }).click();
  await secondCard.getByLabel('Arrow label').fill('activates');
  await page.waitForTimeout(100);
  const labelText = await page.locator('.chart-svg text', { hasText: 'activates' }).count();
  check(labelText === 1, 'label appears in the preview');
  const greenLines = await page.locator('.chart-svg line[stroke="#1a7f37"]').count();
  check(greenLines > 0, 'green arrow drawn');

  // Terms: the chart's words are listed as they are typed; a pasted list adds more, to pick in Build.
  await page.getByRole('tab', { name: 'Terms' }).click();
  const termTexts = () => page.locator('.term-row .term-text').evaluateAll((ts) => ts.map((t) => t.value));
  let terms = await termTexts();
  check(terms.join('|') === 'Stimulus|Receptor|Second receptor|activates', `terms: the chart's words, as typed (${terms.join('|')})`);
  check((await page.locator('.term-row.used').count()) === 4, 'terms: all of them marked as used');
  await page.getByText('Paste a list').click();
  await page.getByLabel('Terms to add, one per line').fill('- Ligand binding\n• Signal relay\n\n1. phosphorylation\nLigand binding\nreceptor');
  await page.getByRole('button', { name: 'Add these terms' }).click();
  terms = await termTexts();
  check(terms.slice(4).join('|') === 'Ligand binding|Signal relay|phosphorylation', `terms: a pasted list adds new terms once, cleaned up (${terms.join('|')})`);
  check((await page.locator('.term-row.used').count()) === 4, 'terms: pasted terms are not used yet');
  await page.getByRole('tab', { name: 'Build' }).click();
  await page.locator('.card').first().getByLabel('Pick the box text from your terms').selectOption({ label: 'Ligand binding' });
  check((await page.locator('.card textarea.box-text').first().inputValue()) === 'Ligand binding', 'terms: box text picked');
  check((await page.locator('.chart-svg text', { hasText: 'Ligand binding' }).count()) === 1, 'terms: picked text drawn');
  await page.locator('.card').nth(1).getByLabel('Pick the label from your terms').selectOption({ label: 'phosphorylation' });
  check((await page.locator('.chart-svg text', { hasText: 'phosphorylation' }).count()) === 1, 'terms: label picked');
  const options = await page.locator('.card').first().getByLabel('Pick the box text from your terms').locator('option').allInnerTexts();
  check(options.includes('✓ Ligand binding') && options.includes('Signal relay'), 'terms: used terms are ticked in the picker');
  // A meaning and other names are kept with the chart; renaming a term renames its box.
  await page.getByRole('tab', { name: 'Terms' }).click();
  check(!(await termTexts()).includes('Stimulus'), 'terms: a word no box uses any more leaves the list');
  await page.getByLabel('What “Receptor” stands for').fill('the protein that binds the signal');
  await page.getByLabel('Other names for “Receptor”').fill('binding site, sensor');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
  await page.getByRole('tab', { name: 'Terms' }).click();
  check(
    (await page.getByLabel('What “Receptor” stands for').inputValue()) === 'the protein that binds the signal' &&
      (await page.getByLabel('Other names for “Receptor”').inputValue()) === 'binding site, sensor',
    'terms: a meaning and other names are still there after a reload',
  );
  const renameField = page.getByLabel('Rename the term “Receptor”');
  await renameField.fill('Receptor protein');
  await renameField.press('Enter');
  check(
    (await page.locator('.chart-svg text', { hasText: 'Receptor protein' }).count()) === 1 &&
      (await page.getByLabel('What “Receptor protein” stands for').inputValue()) === 'the protein that binds the signal',
    'terms: renaming a term renames its box and keeps its meaning',
  );
  await page.getByRole('button', { name: 'Delete the term “Signal relay”' }).click();
  check(!(await termTexts()).includes('Signal relay'), 'terms: an unused term can be deleted');
  check((await page.getByRole('button', { name: /Delete the term “Ligand binding”/ }).count()) === 0, 'terms: a used term has no delete button');
  await page.getByRole('tab', { name: 'Build' }).click();

  // Style a box from the preview.
  await page.locator('.chart-svg [data-box]').first().click();
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.getByRole('button', { name: 'Larger text' }).click();
  const firstText = page.locator('.chart-svg [data-box]').first().locator('text').first();
  check((await firstText.getAttribute('font-weight')) === 'bold', 'bold applied from the preview');
  check((await firstText.getAttribute('font-size')) === '15', 'font size stepped up to 15');

  // Edit text in place.
  await page.locator('.chart-svg [data-box]').nth(1).dblclick();
  await page.locator('.inline-editor').fill('Membrane receptor binding');
  await page.keyboard.press('Escape');
  check(
    (await page.locator('.chart-svg text', { hasText: 'Membrane receptor' }).count()) >= 1,
    'text edited in the preview',
  );
  check(
    (await page.locator('.card textarea.box-text').nth(1).inputValue()) === 'Membrane receptor binding',
    'edit mirrored in the left panel',
  );

  // Select an arrow in the preview and switch it to red.
  const hit = page.locator('.chart-svg polyline.hit').first();
  await hit.dispatchEvent('click');
  await page.locator('.inspector').getByRole('radio', { name: /Red/ }).click();
  check((await page.locator('.chart-svg line[stroke="#d1242f"]').count()) > 0, 'arrow switched to red from the preview');

  // Undo / redo.
  await page.locator('.canvas-scroll').click({ position: { x: 16, y: 12 } });
  await page.keyboard.press('Control+z');
  check((await page.locator('.chart-svg line[stroke="#d1242f"]').count()) === 0, 'undo reverts the red arrow');
  await page.keyboard.press('Control+Shift+z');
  check((await page.locator('.chart-svg line[stroke="#d1242f"]').count()) > 0, 'redo restores it');

  // A red (inhibiting) arrow ends in a flat bar, not an arrowhead.
  const redEnds = await page.evaluate(() => ({
    bars: document.querySelectorAll('.chart-svg line[stroke="#d1242f"][stroke-linecap="butt"]').length,
    heads: document.querySelectorAll('.chart-svg path[fill="#d1242f"]').length,
  }));
  check(redEnds.bars === 1 && redEnds.heads === 0, `a red arrow ends in a flat bar (${JSON.stringify(redEnds)})`);
  // Line styles: a preset, then a dotted, heavy line.
  await hit.dispatchEvent('click');
  const insp = page.locator('.inspector');
  await insp.getByLabel('Arrow style preset').selectOption({ label: '⊖ Weak / indirect inhibition (dashed)' });
  check((await page.locator('.chart-svg line[stroke="#d1242f"][stroke-dasharray]').count()) > 0, 'line style: dashed red preset');
  await insp.getByRole('radio', { name: 'Dotted line' }).click();
  await insp.getByLabel('Line thickness').selectOption({ label: 'Heavy' });
  check(
    (await page.locator('.chart-svg line[stroke="#d1242f"][stroke-linecap="round"][stroke-width="3.6"]').count()) > 0,
    'line style: dotted and heavy',
  );
  check((await insp.getByLabel('Arrow style preset').locator('option:checked').innerText()) === 'Custom', 'line style: shows Custom');
  await insp.getByLabel('Arrow style preset').selectOption({ label: '⊖ Inhibits (red, flat end)' });
  check((await page.locator('.chart-svg line[stroke-dasharray]').count()) === 0, 'line style: back to a plain red arrow');

  // Arrows pointing up, a feedback loop and a label box.
  await page.getByRole('button', { name: 'Add row' }).click();
  await page.keyboard.type('Response');
  const card3 = page.locator('.card').nth(3);
  await card3.getByLabel('Add an arrow from a box in a higher row').selectOption({ label: 'Membrane receptor binding' });
  await card3.getByLabel('Add an arrow pointing up to a box in a higher row').selectOption({ label: 'Ligand binding' });
  check((await page.locator('.chart-svg polyline.hit').count()) === 4, 'loop added from the left panel');
  const loopOutside = await page.evaluate(() => {
    const loop = [...document.querySelectorAll('.chart-svg polyline.hit')].find((p) => p.points.numberOfItems === 6);
    if (!loop) return false;
    const x = loop.points.getItem(2).x;
    const rects = [...document.querySelectorAll('.chart-svg [data-box] rect')];
    return rects.every((r) => x > +r.getAttribute('x') + +r.getAttribute('width') || x < +r.getAttribute('x'));
  });
  check(loopOutside, 'the loop runs around the outside of the chart');
  const loopEditor = card3.locator('.arrow-in').nth(1);
  await loopEditor.getByRole('radio', { name: '↓ From' }).click();
  const downLoop = await page.evaluate(() =>
    [...document.querySelectorAll('.chart-svg polyline.hit')].some((p) => p.points.numberOfItems === 6),
  );
  check(
    downLoop && (await loopEditor.getByRole('radio', { name: '↓ From' }).getAttribute('aria-checked')) === 'true',
    'an arrow across rows can point down too, still around the outside',
  );
  await loopEditor.getByRole('radio', { name: '↑ To' }).click();
  await loopEditor.getByLabel('Arrow label').fill('negative feedback');
  await loopEditor.getByRole('radio', { name: /Red/ }).click();
  await loopEditor.getByRole('button', { name: /Box pointing to the label/ }).click();
  await page.keyboard.type('Feedback note');
  check((await page.locator('.chart-svg text', { hasText: 'Feedback note' }).count()) === 1, 'label box drawn on the chart');
  const sideOk = await page.evaluate(() => {
    const box = [...document.querySelectorAll('.chart-svg [data-box]')].find((g) => g.textContent.includes('Feedback note'));
    const label = [...document.querySelectorAll('.chart-svg text')].find((t) => t.textContent === 'negative feedback');
    const b = box.querySelector('rect').getBBox();
    const l = label.getBBox();
    return b.x > l.x + l.width || b.x + b.width < l.x;
  });
  check(sideOk, 'label box sits beyond its label');
  await page.locator('.card').nth(2).getByRole('radio', { name: '↑ To' }).click();
  const upHeads = await page.evaluate(
    () =>
      [...document.querySelectorAll('.chart-svg path')].filter((p) => {
        const n = (p.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number) ?? [];
        return n.length === 6 && n[3] < n[1] - 1 && n[3] < n[5] - 1;
      }).length,
  );
  check(upHeads === 1, 'an arrow turned round points up');
  await page.locator('.chart-svg [data-box]', { hasText: 'Feedback note' }).click();
  check((await page.locator('.insp-title').textContent()) === 'Label box', 'label box selected on the chart');

  // A chain: a box pointing at the label box, and its level out from the label.
  const insp2 = page.locator('.inspector');
  check((await insp2.getByLabel('Level').textContent()) === '1', 'chain: the label box is at level 1');
  check(await insp2.getByRole('button', { name: 'Move nearer the label' }).isDisabled(), 'chain: level 1 cannot move nearer');
  await insp2.getByRole('button', { name: /Box pointing here/ }).click();
  await page.keyboard.type('Chain note');
  await page.keyboard.press('Escape');
  check((await page.locator('.chart-svg [data-box]', { hasText: 'Chain note' }).count()) === 1, 'chain: a box pointing at the label box');
  const gapOut = () =>
    page.evaluate(() => {
      const rectOf = (t) =>
        [...document.querySelectorAll('.chart-svg [data-box]')].find((g) => g.textContent.includes(t)).querySelector('rect').getBBox();
      const label = [...document.querySelectorAll('.chart-svg text')].find((t) => t.textContent === 'negative feedback').getBBox();
      const lx = label.x + label.width / 2;
      const d = (r) => Math.abs(r.x + r.width / 2 - lx);
      return d(rectOf('Chain note')) - d(rectOf('Feedback note'));
    });
  const gap1 = await gapOut();
  check(gap1 > 0, 'chain: the new box sits further out than the box it points at');
  check((await insp2.getByLabel('Level').textContent()) === '2', 'chain: the new box is at level 2');
  check(
    (await page.locator('.card').nth(3).locator('.label-box').count()) === 2,
    'chain: both label boxes listed in the Build tab',
  );
  await insp2.getByRole('button', { name: 'Move further out from the label' }).click();
  check((await insp2.getByLabel('Level').textContent()) === '3', 'chain: level raised to 3');
  check((await gapOut()) > gap1 + 20, 'chain: a higher level moves the box further out');
  await insp2.getByRole('button', { name: 'Move nearer the label' }).click();
  check(await insp2.getByRole('button', { name: 'Move nearer the label' }).isDisabled(), 'chain: cannot move nearer than the box it points at');
  await insp2.getByRole('button', { name: /Delete/ }).click();
  check((await page.locator('.chart-svg [data-box]', { hasText: 'Chain note' }).count()) === 0, 'chain: box deleted');

  // Two arrows into one box: a label for the joined line, apart from each arrow's own.
  await card3.getByLabel('Add an arrow from a box in a higher row').selectOption({ label: 'Second receptor' });
  check(
    (await card3.getByLabel('Arrow label').first().getAttribute('placeholder')) === 'This arrow only',
    'a joined arrow offers a label of its own',
  );
  await card3.getByLabel('Joined line label').fill('both receptors');
  await card3.locator('.join-in').getByRole('radio', { name: /Green/ }).click();
  check((await page.locator('.chart-svg text', { hasText: 'both receptors' }).count()) === 1, 'joined line label drawn');
  const greenJoinHead = await page.evaluate(() => {
    const box = [...document.querySelectorAll('.chart-svg [data-box]')].find((g) => g.textContent === 'Response');
    const top = +box.querySelector('rect').getAttribute('y');
    return [...document.querySelectorAll('.chart-svg path[fill="#1a7f37"]')].some((p) => {
      const n = (p.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number) ?? [];
      return n.length === 6 && Math.abs(n[3] - top) < 2;
    });
  });
  check(greenJoinHead, 'a green joined line colours its arrowhead');
  await page.locator('.chart-svg polyline.hit-join').first().dispatchEvent('click');
  check((await page.locator('.insp-title').textContent()) === 'Joined line', 'joined line selected on the chart');
  check((await page.locator('.inspector').getByLabel('Joined line label').inputValue()) === 'both receptors', 'inspector shows its label');

  await page.screenshot({ path: path.join(OUT, 'built-chart.png') });

  // Downloads.
  const download = async (label) => {
    await page.getByRole('button', { name: /Download/ }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: label }).click()]);
    const file = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(file);
    return file;
  };
  const svgFile = await download(/^SVG/);
  const svg = fs.readFileSync(svgFile, 'utf8');
  check(svg.startsWith('<svg') && svg.includes('@font-face') && svg.includes('Membrane receptor binding'), 'SVG download');
  check(svg.length < 40000, `SVG is small with only the glyphs it needs (${svg.length} bytes)`);
  {
    // The browser must accept the embedded font subset (it rejects broken fonts silently).
    const viewer = await context.newPage();
    await viewer.goto('file://' + svgFile);
    const faces = await viewer.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 300));
      return [...document.fonts].map((f) => `${f.family} ${f.weight} ${f.status}`);
    });
    check(faces.length > 0 && faces.every((f) => f.endsWith('loaded')), `embedded fonts load: ${faces.join(', ')}`);
    await viewer.screenshot({ path: path.join(OUT, 'exported-svg.png') });
    await viewer.close();
  }

  const pngFile = await download(/^PNG/);
  const png = fs.readFileSync(pngFile);
  check(png.slice(1, 4).toString() === 'PNG' && png.length > 5000, `PNG download (${png.length} bytes)`);

  const pdfFile = await download(/^PDF/);
  const pdf = fs.readFileSync(pdfFile);
  check(pdf.slice(0, 5).toString() === '%PDF-' && pdf.length > 5000, `PDF download (${pdf.length} bytes)`);

  const mdFile = await download(/^Markdown \(\.md\)\s*Exact drawing, embedded/);
  const md = fs.readFileSync(mdFile, 'utf8');
  check(md.includes('chartdesign-source:v1:') && md.includes('](data:image/svg+xml;base64,'), 'Markdown (image) download');
  check(md.length < 60000, `Markdown file stays small (${md.length} bytes)`);
  fs.renameSync(mdFile, path.join(OUT, 'chart-image.md'));

  const mdInline = await download(/inline SVG/);
  check(fs.readFileSync(mdInline, 'utf8').includes('<svg'), 'Markdown (inline SVG) download');
  fs.renameSync(mdInline, path.join(OUT, 'chart-inline.md'));

  const mdMermaid = await download(/Mermaid code only/);
  check(fs.readFileSync(mdMermaid, 'utf8').startsWith('```mermaid'), 'Markdown (Mermaid only) download');
  fs.renameSync(mdMermaid, path.join(OUT, 'chart-mermaid.md'));

  const mmd = await download(/^Mermaid code \(\.mmd\)/);
  check(fs.readFileSync(mmd, 'utf8').includes('flowchart TD'), 'Mermaid .mmd download');

  // Mermaid itself accepts the generated code.
  await openMore(page, 'Mermaid code');
  await page.getByLabel('Show how a plain Mermaid app would draw this code').check();
  await page.waitForSelector('.plain-mermaid svg, .plain-mermaid .error', { timeout: 20000 });
  check((await page.locator('.plain-mermaid .error').count()) === 0, 'Mermaid renders the generated code');
  await page.screenshot({ path: path.join(OUT, 'mermaid-tab.png') });

  // Open a hand-written Mermaid chart.
  await page.getByLabel('Mermaid code to open').fill('graph TD\n  A[Stress] --> B[Hypothalamus]\n  B -->|⊕ CRH| C[Pituitary]\n  B -->|⊖ x| D[Other]');
  await page.getByRole('button', { name: 'Open this code' }).click();
  await page.waitForTimeout(100);
  check((await boxes()) === 4, 'pasted Mermaid code opened');

  // Re-open the exported Markdown file: the chart comes back exactly.
  await page.locator('input[type=file]').setInputFiles(path.join(OUT, 'chart-image.md'));
  await page.waitForTimeout(200);
  check((await boxes()) === 5, 'exported .md reopens, label box included');
  check((await page.locator('.chart-svg polyline.hit').count()) === 5, 'reopened chart keeps its loop');
  check((await page.locator('.chart-svg text', { hasText: 'both receptors' }).count()) === 1, 'reopened chart keeps its joined line label');
  check(
    (await page.locator('.chart-svg text', { hasText: 'Membrane receptor' }).count()) >= 1,
    'reopened chart keeps its text',
  );

  // Natural language: lines build the chart as they are typed, in any order.
  await page.getByRole('button', { name: 'New' }).click();
  // New keeps the terms set up so far, with their meanings.
  await page.getByRole('tab', { name: 'Terms' }).click();
  check(
    (await page.getByLabel('What “Receptor protein” stands for').inputValue()) === 'the protein that binds the signal',
    'terms: New keeps the meanings',
  );
  await page.getByRole('tab', { name: 'Lines' }).click();
  const nlInput = page.getByLabel('Connections, one per line');
  check((await nlInput.inputValue()) === '', 'natural language: a new chart has no lines');
  await nlInput.fill('a -> b\na -> c\nb -> d\nd -> c\na -> e');
  await page.waitForTimeout(100);
  const hits = () => page.locator('.chart-svg polyline.hit').count();
  check((await boxes()) === 5 && (await hits()) === 5, 'natural language: 5 boxes and 5 arrows');
  const rowY = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('.chart-svg [data-box]')].map((g) => [g.textContent.trim(), Math.round(+g.querySelector('rect').getAttribute('y'))]),
      ),
    );
  let y = await rowY();
  check(y.a < y.b && y.b === y.c && y.c === y.e && y.d > y.b, 'natural language: a on top; b, c, e in one row; d below');
  const dirText = async (from, to) => {
    const sel = page.getByLabel(`Direction of the arrow from “${from}” to “${to}”`);
    return sel.locator('option:checked').innerText();
  };
  check((await dirText('d', 'c')).startsWith('↑'), 'natural language: d → c points up to c, already higher');
  // The insert buttons, at the end of the text.
  await nlInput.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\ne');
  await page.getByRole('button', { name: '→', exact: true }).click();
  await page.getByRole('button', { name: '(stimulate)' }).click();
  await page.keyboard.type('f\nf');
  await page.getByRole('button', { name: '→', exact: true }).click();
  await page.getByRole('button', { name: '(inhibit)' }).click();
  await page.keyboard.type('a');
  check((await nlInput.inputValue()).endsWith('e → (stimulate) f\nf → (inhibit) a'), 'natural language: insert buttons');
  await page.waitForTimeout(100);
  check((await page.locator('.chart-svg line[stroke="#1a7f37"]').count()) > 0, 'natural language: (stimulate) draws green');
  check((await page.locator('.chart-svg [stroke="#d1242f"]').count()) > 0, 'natural language: (inhibit) draws red');
  check((await page.locator('.chart-svg circle[stroke="#1a7f37"]').count()) === 1, 'natural language: ⊕ on the green arrow');
  check((await page.locator('.chart-svg circle[stroke="#d1242f"]').count()) === 1, 'natural language: ⊖ on the red arrow');
  // A row set by hand: e in the top row, so a → e points up to it.
  await page.getByLabel('Row of “e”').first().selectOption('0');
  await page.waitForTimeout(100);
  y = await rowY();
  check(y.e < y.a && (await dirText('a', 'e')).startsWith('↑'), 'natural language: row set by hand turns the arrow up');
  check((await page.getByLabel('Row of “e”').first().locator('option:checked').innerText()) === 'Row 1', 'natural language: the row set shows');
  // The Mermaid code follows the lines.
  await openMore(page, 'Mermaid code');
  const mm = await page.getByLabel('Generated Mermaid code').inputValue();
  check(mm.includes('%% cd:nl') && /-->\|"⊖"\|/.test(mm), 'natural language: Mermaid code follows the lines');
  // A change in another tab: the lines follow it at once.
  await page.getByRole('tab', { name: 'Build' }).click();
  await page.locator('.card textarea.box-text').first().fill('E renamed');
  await page.getByRole('tab', { name: 'Lines' }).click();
  check(
    (await page.locator('.nl-banner').count()) === 0 && (await nlInput.inputValue()).includes('E renamed'),
    'natural language: the lines follow a change made in Build',
  );
  // Typing in the lines after it keeps that change.
  await nlInput.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nE renamed → g');
  await page.waitForTimeout(100);
  const boxNamed = (t) => page.locator('.chart-svg [data-box]').filter({ hasText: new RegExp(`^\\s*${t}\\s*$`) }).count();
  check((await boxNamed('E renamed')) === 1 && (await boxNamed('g')) === 1, 'natural language: typing after a Build change keeps it');
  // Two boxes with the same text: Build marks them and joins them on request.
  await page.getByRole('tab', { name: 'Build' }).click();
  const boxesBefore = await boxes();
  const cardTexts = page.locator('.card textarea.box-text');
  await cardTexts.nth((await cardTexts.evaluateAll((ts) => ts.map((t) => t.value))).indexOf('g')).fill('f');
  check((await page.locator('.dup-note').count()) === 2, 'Build marks two boxes with the same text');
  await page.locator('.dup-note').first().getByRole('button', { name: 'Join them' }).click();
  await page.waitForTimeout(100);
  check((await boxes()) === boxesBefore - 1 && (await page.locator('.dup-note').count()) === 0, 'Join them makes them one box');
  await page.getByRole('tab', { name: 'Lines' }).click();
  await page.screenshot({ path: path.join(OUT, 'natural-language.png') });

  // Arrow words typed in the line; new boxes below when set so.
  await nlInput.fill('Hypothalamus → stimulates → Pituitary\nPituitary → leads to Cortisol release');
  await page.waitForTimeout(100);
  check((await boxes()) === 3 && (await hits()) === 2, 'natural language: "→ stimulates →" is one arrow, not a box');
  check((await page.locator('.chart-svg circle[stroke="#1a7f37"]').count()) === 2, 'natural language: both arrows green ⊕');
  check((await page.locator('.chart-svg text', { hasText: 'leads to' }).count()) === 1, 'natural language: "leads to" is the label');
  await page.getByLabel('Where a new box pointing at a placed box goes').selectOption('below');
  y = await rowY();
  check(y.Hypothalamus < y.Pituitary, 'natural language: switching the setting moves nothing drawn');
  await nlInput.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nCortisol → inhibits → Pituitary');
  await page.waitForTimeout(100);
  y = await rowY();
  check(y.Cortisol > y.Pituitary && (await dirText('Cortisol', 'Pituitary')).startsWith('↑'), 'natural language: a box already placed keeps its row');
  await page.keyboard.type('\nStress → Hypothalamus');
  await page.waitForTimeout(100);
  y = await rowY();
  check(y.Stress > y.Hypothalamus && (await dirText('Stress', 'Hypothalamus')).startsWith('↑'), 'natural language: a new box goes below, arrow up');
  // Two boxes joined both ways: the arrow back runs around the outside.
  await page.keyboard.type('\nPituitary → stimulates → Hypothalamus');
  await page.waitForTimeout(100);
  const sixPoint = () =>
    page.evaluate(() => [...document.querySelectorAll('.chart-svg polyline.hit')].filter((p) => p.points.numberOfItems === 6).length);
  check((await hits()) === 5 && (await sixPoint()) === 1, 'two-way: the arrow back up runs around the outside');
  check(!/Already/.test(await page.locator('.nl-panel').innerText()), 'two-way: no note on the line');

  // Categories: a name, a colour and its boxes; a legend under the chart.
  const fills = () =>
    page.evaluate(() =>
      Object.fromEntries([...document.querySelectorAll('.chart-svg [data-box]')].map((g) => [g.textContent.trim(), g.querySelector('rect').getAttribute('fill')])),
    );
  await page.getByRole('tab', { name: /Categories/ }).click();
  await page.getByLabel('New category name').fill('Physiology');
  await page.getByRole('button', { name: 'Add category' }).click();
  const phys = page.getByRole('region', { name: 'Category Physiology' });
  await phys.getByRole('checkbox', { name: 'Hypothalamus' }).check();
  await phys.getByRole('checkbox', { name: 'Pituitary' }).check();
  let f = await fills();
  check(f.Hypothalamus === '#dbeafe' && f.Pituitary === '#dbeafe' && f.Stress === '#ffffff', 'categories: ticked boxes take the colour');
  check((await page.locator('.chart-svg text', { hasText: 'Physiology' }).count()) === 1, 'categories: legend under the chart');
  await page.getByLabel('New category name').fill('Stressors');
  await page.keyboard.press('Enter');
  const str = page.getByRole('region', { name: 'Category Stressors' });
  check(await str.getByRole('checkbox', { name: /Hypothalamus/ }).isDisabled(), 'categories: a box in one category cannot join another');
  await str.getByRole('radio', { name: 'Purple' }).click();
  await str.getByRole('checkbox', { name: 'Stress' }).check();
  f = await fills();
  check(f.Stress === '#ede9fe', 'categories: colour picked from the presets');
  await openMore(page, 'Mermaid code');
  check((await page.getByLabel('Generated Mermaid code').inputValue()).includes('%% cd:cat'), 'categories: kept in the Mermaid code');
  await page.screenshot({ path: path.join(OUT, 'categories.png') });

  // Terms are suggested while typing; a near miss gets a "Same as" hint.
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByRole('tab', { name: 'Lines' }).click();
  await nlInput.fill('Stress → ACTH\nACTH → Cortisol\n');
  await nlInput.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Glucose → Cort');
  const suggest = page.locator('.term-suggest');
  check((await suggest.getByRole('button', { name: 'Cortisol', exact: true }).count()) === 1, 'suggestions: typing "Cort" in Lines offers Cortisol');
  await suggest.getByRole('button', { name: 'Cortisol', exact: true }).click();
  await page.waitForTimeout(100);
  check(
    (await nlInput.inputValue()).endsWith('Glucose → Cortisol') && (await boxes()) === 4,
    'suggestions: tapping it completes the box at the cursor',
  );
  check(await nlInput.evaluate((el) => document.activeElement === el && el.selectionStart === el.value.length), 'suggestions: the cursor stays in the lines, after the term');
  await page.getByRole('tab', { name: 'Build' }).click();
  const stressText = page.locator('.card textarea.box-text').first();
  await stressText.fill('Cortisl');
  check((await page.locator('.term-near').innerText()).includes('Same as Cortisol?'), 'hint: a near miss typed in Build is spotted');
  await page.getByRole('button', { name: 'Use Cortisol' }).click();
  check((await stressText.inputValue()) === 'Cortisol', 'hint: "Use Cortisol" puts the term in the box');
  check((await page.locator('.dup-note').count()) === 2, 'hint: the two Cortisol boxes are then marked as the same');

  // Writing check: slips found in the chart's text, fixed by a tap, or ignored.
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByRole('tab', { name: 'Lines' }).click();
  await nlInput.fill('teh hypothalmus → (stimulate) pituatary\npituatary → adrenal cortex → CO2');
  await page.waitForTimeout(100);
  check(/\d/.test(await page.getByRole('tab', { name: /More/ }).innerText()), 'writing: the More tab counts the slips');
  await openMore(page, 'Writing');
  await page.getByRole('button', { name: 'Fix: “hypothalamus”' }).click();
  check((await page.locator('.chart-svg text', { hasText: 'teh hypothalamus' }).count()) === 1, 'writing: one tap fixes that word only');
  await page.locator('.writing-issue', { hasText: 'Chemical formula' }).getByRole('button', { name: 'Ignore' }).click();
  check((await page.locator('.writing-issue', { hasText: 'Chemical formula' }).count()) === 0, 'writing: ignored, it is not shown');
  await page.getByRole('button', { name: /Fix all/ }).click();
  const texts = await page.$$eval('.chart-svg [data-box] text', (ts) => ts.map((t) => t.textContent));
  check(
    texts.includes('The hypothalamus') && texts.includes('Pituitary') && texts.includes('Adrenal cortex') && texts.includes('CO2'),
    'writing: Fix all corrects capitals and spelling',
  );
  check((await page.locator('.writing-ok').count()) === 1, 'writing: nothing left to fix');
  await page.getByRole('tab', { name: 'Lines' }).click();
  check(
    (await nlInput.inputValue()).startsWith('The hypothalamus → (stimulate) Pituitary') && (await page.locator('.nl-banner').count()) === 0,
    'writing: the natural language lines follow the fixes',
  );
  await openMore(page, 'Writing');
  await page.screenshot({ path: path.join(OUT, 'writing.png') });

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  await global.__page?.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
  process.exit(1);
});

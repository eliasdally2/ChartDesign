import { describe, expect, it } from 'vitest';
import { normalize } from './graph';
import { boxAtCaret, boxKey, buildFreeingRows, buildFromNL, chartToNL, continueLine, currentLines, nlInSync, nlSignature, pairKey, parseNL, withNewBelow } from './nl';
import { addArrow, addCategory, addChildBox, addSideBox, addUpArrow, emptyChart, sampleChart, setBoxCategory, setJoined, updateArrow, updateBoxStyle, updateBoxText, updateJoin } from './ops';
import { addBesideItem, setOwnArrow } from './outline';
import type { Chart } from './types';
import { randomFull, rng } from '../test/randomCharts';

const build = (text: string, settings = {}, base: Chart = emptyChart(), prev?: string) => buildFromNL(text, settings, base, prev);
/** Rows as lists of box texts. */
const rows = (c: Chart) => c.rows.map((r) => r.boxes.map((b) => b.text));
/** Arrows as "tail → head" the way they point, with a mark for green/red. */
const arrows = (c: Chart) => {
  const t = new Map(c.rows.flatMap((r) => r.boxes).map((b) => [b.id, b.text]));
  return c.arrows
    .map((a) => {
      const [tail, head] = a.up ? [a.to, a.from] : [a.from, a.to];
      return `${t.get(tail)} ${a.up ? '↑' : '↓'} ${t.get(head)}${a.kind === 'positive' ? ' ⊕' : a.kind === 'negative' ? ' ⊖' : ''}${a.label ? ` "${a.label}"` : ''}`;
    })
    .sort();
};

describe('reading lines', () => {
  it('reads arrows, chains, types and labels', () => {
    const lines = parseNL(
      [
        'a → b',
        '- c -> (stimulate) d --> (inhibit: less x) e',
        '',
        '// a comment',
        '2. f ← (activates) g',
        'h (inhibits) => i',
        'j ⇒ k (+)',
        'Only a box',
        'm → (label: plain words) n;',
      ].join('\n'),
    );
    expect(lines.map((l) => l.line)).toEqual([0, 1, 4, 5, 6, 7, 8]);
    expect(lines[0].edges).toEqual([{ tail: 'a', head: 'b' }]);
    expect(lines[1].edges).toEqual([
      { tail: 'c', head: 'd', kind: 'positive' },
      { tail: 'd', head: 'e', kind: 'negative', label: 'less x' },
    ]);
    expect(lines[2].edges).toEqual([{ tail: 'g', head: 'f', kind: 'positive' }]);
    expect(lines[3].edges).toEqual([{ tail: 'h', head: 'i', kind: 'negative' }]);
    expect(lines[4].edges).toEqual([{ tail: 'j', head: 'k', kind: 'positive' }]);
    expect(lines[5]).toMatchObject({ boxes: ['Only a box'], edges: [] });
    expect(lines[6].edges).toEqual([{ tail: 'm', head: 'n', label: 'plain words' }]);
  });

  it('reads type words written as part of the line', () => {
    const edges = (t: string) => parseNL(t)[0].edges;
    // Between two arrows: one arrow of that type; a plain type word gives no label.
    expect(edges('a → stimulate → b')).toEqual([{ tail: 'a', head: 'b', kind: 'positive' }]);
    expect(edges('a -> Inhibits -> b')).toEqual([{ tail: 'a', head: 'b', kind: 'negative' }]);
    expect(edges('a → (inhibit: less x) → b')).toEqual([{ tail: 'a', head: 'b', kind: 'negative', label: 'less x' }]);
    expect(edges('b ← activates ← a')).toEqual([{ tail: 'a', head: 'b', kind: 'positive' }]);
    // Any other phrase is the label too.
    expect(edges('a → leads to → b')).toEqual([{ tail: 'a', head: 'b', kind: 'positive', label: 'leads to' }]);
    expect(edges('a → prevents → b → c')).toEqual([
      { tail: 'a', head: 'b', kind: 'negative', label: 'prevents' },
      { tail: 'b', head: 'c' },
    ]);
    // Right after the arrow, in lower case.
    expect(edges('a → leads to b')).toEqual([{ tail: 'a', head: 'b', kind: 'positive', label: 'leads to' }]);
    expect(edges('Insulin → stimulates Glucose uptake')).toEqual([{ tail: 'Insulin', head: 'Glucose uptake', kind: 'positive' }]);
    expect(edges('Cortisol → reduces Inflammation')).toEqual([{ tail: 'Cortisol', head: 'Inflammation', kind: 'negative', label: 'reduces' }]);
    // A written type wins.
    expect(edges('a → (inhibit) leads to b')).toEqual([{ tail: 'a', head: 'leads to b', kind: 'negative' }]);
    // Box texts that only look like it stay boxes.
    expect(parseNL('a → Increase in heart rate')[0].boxes).toEqual(['a', 'Increase in heart rate']);
    expect(parseNL('a → increase in heart rate')[0].boxes).toEqual(['a', 'increase in heart rate']);
    expect(parseNL('a → increases in pressure')[0].boxes).toEqual(['a', 'increases in pressure']);
    expect(parseNL('a → block of tissue')[0].boxes).toEqual(['a', 'block of tissue']);
    expect(parseNL('a → Stimulates b')[0].boxes).toEqual(['a', 'Stimulates b']);
    expect(parseNL('a → "stimulate" → b')[0].boxes).toEqual(['a', 'stimulate', 'b']);
    expect(parseNL('Heart rate increase → b')[0].boxes).toEqual(['Heart rate increase', 'b']);
  });

  it('leaves brackets that belong to the box text alone', () => {
    const [l] = parseNL('Na(+) influx → (R)-adrenaline release (blood) → Glucose (plasma)');
    expect(l.boxes).toEqual(['Na(+) influx', '(R)-adrenaline release (blood)', 'Glucose (plasma)']);
    expect(l.edges.every((e) => !e.kind && !e.label)).toBe(true);
  });

  it('takes text in double quotes as it is', () => {
    const [l] = parseNL('"Glucose → G6P" → (inhibit: "low" pH) “Na (+)”');
    expect(l.boxes).toEqual(['Glucose → G6P', 'Na (+)']);
    expect(l.edges).toEqual([{ tail: 'Glucose → G6P', head: 'Na (+)', kind: 'negative', label: '"low" pH' }]);
    // Quotes inside a box's text stay.
    expect(parseNL('He said "hi" → b')[0].boxes).toEqual(['He said "hi"', 'b']);
  });

  it('explains lines it cannot use', () => {
    const [a, b, c] = parseNL('→ b\na → a\na <-> b');
    expect(a.error).toMatch(/both sides/);
    expect(b.error).toMatch(/itself/);
    expect(c.error).toMatch(/one way/);
  });
});

describe('building a chart from lines', () => {
  it('lays out the example: same text, same box, in any order; an arrow back up points up', () => {
    const res = build('a → b\na → c\nb → d\nd → c\na → e');
    const c = res.chart!;
    expect(rows(c)).toEqual([['a'], ['b', 'c', 'e'], ['d']]);
    expect(arrows(c)).toEqual(['a ↓ b', 'a ↓ c', 'a ↓ e', 'b ↓ d', 'd ↑ c']);
    expect(res.lines[3].edges[0].dir).toBe('up');
  });

  it('turns a loop of arrows into a feedback arrow on the line that closes it', () => {
    const c = build(
      'Hypothalamus → (stimulate: CRH) Pituitary\nPituitary → (stimulate: ACTH) Adrenal cortex\nAdrenal cortex → Cortisol\nCortisol → (inhibit) Hypothalamus\ncortisol → (inhibit) pituitary',
    ).chart!;
    expect(rows(c)).toEqual([['Hypothalamus'], ['Pituitary'], ['Adrenal cortex'], ['Cortisol']]);
    expect(arrows(c)).toEqual([
      'Adrenal cortex ↓ Cortisol',
      'Cortisol ↑ Hypothalamus ⊖',
      'Cortisol ↑ Pituitary ⊖',
      'Hypothalamus ↓ Pituitary ⊕ "CRH"',
      'Pituitary ↓ Adrenal cortex ⊕ "ACTH"',
    ]);
  });

  it('puts a new box above the box it points at, and chains unconnected parts', () => {
    expect(rows(build('a → b\nc → b').chart!)).toEqual([['a', 'c'], ['b']]);
    expect(rows(build('a → b\nc → d\nd → a').chart!)).toEqual([['c'], ['d'], ['a'], ['b']]);
    // A box on its own line, and one nothing points into, sit as high as they can.
    expect(rows(build('Alone\nx → y → z\nw → z').chart!)).toEqual([['Alone', 'x'], ['y', 'w'], ['z']]);
  });

  it('takes rows set by hand, and lets them turn an arrow round', () => {
    const text = 'a → b\nb → c\nx → c';
    expect(rows(build(text).chart!)).toEqual([['a'], ['b', 'x'], ['c']]);
    // x below c: its arrow now points up to c.
    const res = build(text, { rows: { x: 3 } });
    expect(rows(res.chart!)).toEqual([['a'], ['b'], ['c'], ['x']]);
    expect(arrows(res.chart!)).toContain('x ↑ c');
    expect(res.lines[2].edges[0].note).toBeUndefined();
    // x in c's row: x stays, c moves down a row.
    expect(rows(build(text, { rows: { x: 2 } }).chart!)).toEqual([['a'], ['b'], ['x'], ['c']]);
    // Both set by hand to one row: that arrow cannot be drawn, and the line says why.
    const same = build(text, { rows: { x: 2, c: 2 } });
    expect(same.lines[2].edges[0]).toMatchObject({ dir: null });
    expect(same.lines[2].edges[0].note).toMatch(/row 3/);
    expect(arrows(same.chart!)).not.toContain('x ↓ c');
    // Rows past the last one close up.
    expect(rows(build(text, { rows: { x: 9 } }).chart!)).toEqual([['a'], ['b'], ['c'], ['x']]);
  });

  it('keeps a box set by hand in the row of the box pointing at it, and turns the arrow up', () => {
    const res = build('a → b', { rows: { b: 0 } });
    expect(rows(res.chart!)).toEqual([['b'], ['a']]);
    expect(arrows(res.chart!)).toEqual(['a ↑ b']);
    expect(res.lines[0].edges[0].note).toBeUndefined();
  });

  it('moves boxes up past the first row when a row set by hand leaves no room', () => {
    const res = build('x → c\na → x', { rows: { c: 1 } });
    expect(rows(res.chart!)).toEqual([['a'], ['x'], ['c']]);
    expect(arrows(res.chart!)).toEqual(['a ↓ x', 'x ↓ c']);
    expect(res.chart!.nl!.rows).toEqual({ c: 2 });
  });

  it('takes directions set by hand, unless other lines rule them out', () => {
    const text = 'a → b\nc → b';
    const up = build(text, { dirs: { [pairKey('c', 'b')]: 'up' } });
    expect(rows(up.chart!)).toEqual([['a'], ['b'], ['c']]);
    expect(arrows(up.chart!)).toContain('c ↑ b');
    const loop = build('a → b\nb → c\nc → a', { dirs: { [pairKey('c', 'a')]: 'down' } });
    expect(arrows(loop.chart!)).toContain('c ↑ a');
    expect(loop.lines[2].edges[0].note).toMatch(/cannot point down/);
  });

  it('puts a new box below the box it points at when set so, with the arrow up', () => {
    expect(rows(build('a → b\nc → b', { newBelow: true }).chart!)).toEqual([['a'], ['b'], ['c']]);
    expect(arrows(build('a → b\nc → b', { newBelow: true }).chart!)).toEqual(['a ↓ b', 'c ↑ b']);
    // Only for a new box: two boxes already in the chart keep the usual rule.
    expect(arrows(build('a → b\nc → d\nd → a', { newBelow: true }).chart!)).toContain('d ↓ a');
    expect(build('a → b\nc → b', { newBelow: true }).chart!.nl!.newBelow).toBe(true);
    // Lines written from a chart with the setting on build the same chart again.
    const c = build('a → b\nc → b\nb → d\ne → d').chart!;
    const { nl } = chartToNL(c, { newBelow: true });
    expect(nl.newBelow).toBe(true);
    const again = build(nl.text, nl, c).chart!;
    expect(rows(again)).toEqual(rows(c));
    expect(arrows(again)).toEqual(arrows(c));
  });

  it('switches where new boxes go without moving what is drawn', () => {
    const text = 'a → b\nc → b\nb → d';
    const c = build(text).chart!;
    const s = withNewBelow(text, {}, c, true);
    expect(s.newBelow).toBe(true);
    const same = build(text, s, c).chart!;
    expect(rows(same)).toEqual(rows(c));
    expect(arrows(same)).toEqual(arrows(c));
    // A line typed after the switch follows it.
    expect(arrows(build(text + '\ne → b', s, same).chart!)).toContain('e ↑ b');
  });

  it('keeps one arrow each way between two boxes', () => {
    const res = build('a → b\nb → a\na → (stimulate) b\nb → a');
    // b → a points back up to a, around the outside.
    expect(arrows(res.chart!)).toEqual(['a ↓ b', 'b ↑ a']);
    expect(res.lines[1].edges[0].note).toBeUndefined();
    expect(res.lines[2].edges[0].note).toMatch(/line 1/);
    expect(res.lines[3].edges[0].note).toMatch(/line 2/);
    // Written back as two lines that build the same chart.
    const { nl } = chartToNL(res.chart!);
    expect(arrows(build(nl.text).chart!)).toEqual(['a ↓ b', 'b ↑ a']);
  });

  it('keeps each arrow of a two-way pair, with its label box, when lines change', () => {
    let c = build('a → (stimulate) b\nb → (inhibit) a').chart!;
    const up = c.arrows.find((a) => a.up)!;
    c = addSideBox(c, up.id, 'Note').chart;
    const again = buildFromNL('a → (stimulate) b\nb → (inhibit: back) a\na → c', c.nl!, c).chart!;
    expect(again.arrows.find((a) => a.up)!.id).toBe(up.id);
    expect(again.sideBoxes?.map((s) => s.arrowId)).toEqual([up.id]);
  });

  it('builds nothing from lines without boxes', () => {
    expect(build('\n// nothing yet\n→').chart).toBeNull();
  });
});

describe('building over an existing chart', () => {
  it('keeps the look of boxes and the label boxes of arrows, by text; types and labels come from the lines', () => {
    let base = build('Insulin → (stimulate: GLUT4) Glucose uptake\nInsulin → Liver').chart!;
    const uptake = base.rows[1].boxes.find((b) => b.text === 'Glucose uptake')!;
    base = updateBoxStyle(base, uptake.id, { bold: true });
    const arrow = base.arrows.find((a) => a.to === uptake.id)!;
    base = addSideBox(base, arrow.id, 'Muscle and fat').chart;
    base = updateArrow(base, arrow.id, { line: { dash: 'dashed', width: 2.6 } });
    const cat = addCategory(base, 'Physiology');
    base = setBoxCategory(cat.chart, uptake.id, cat.id);

    const next = build('insulin → glucose uptake\nInsulin → (inhibit) Liver\nGlucose uptake → Blood glucose falls', {}, base).chart!;
    const box = next.rows[1].boxes.find((b) => b.id === uptake.id)!;
    expect(box).toMatchObject({ style: { bold: true }, text: 'glucose uptake', category: cat.id });
    expect(next.categories).toEqual(base.categories);
    // "(stimulate: GLUT4)" taken off the line: a plain arrow again, same id, line style and label box.
    expect(next.arrows.find((a) => a.id === arrow.id)).toMatchObject({ kind: 'default', label: '', line: { dash: 'dashed', width: 2.6 } });
    expect(next.sideBoxes).toHaveLength(1);
    expect(arrows(next)).toContain('insulin ↓ Liver ⊖');
  });

  it('keeps an arrow’s own colour, and that it is hidden, when the lines are built again', () => {
    let base = build('A → B\nA → C').chart!;
    const [ab, ac] = base.arrows;
    base = updateArrow(base, ab.id, { color: '#1f6feb' });
    base = updateArrow(base, ac.id, { hidden: true });
    const next = build('A → (inhibit) B\nA → C\nC → D', {}, base).chart!;
    expect(next.arrows.find((a) => a.id === ab.id)).toMatchObject({ kind: 'negative', color: '#1f6feb' });
    expect(next.arrows.find((a) => a.id === ac.id)!.hidden).toBe(true);
  });

  it('keeps the boxes of a line still being typed', () => {
    let base = build('Insulin → Glucose uptake').chart!;
    base = updateBoxStyle(base, base.rows[0].boxes[0].id, { bold: true });
    const typing = build('Insulin → ', {}, base);
    expect(typing.lines[0].error).toMatch(/both sides/);
    expect(typing.chart!.rows[0].boxes[0]).toMatchObject({ id: base.rows[0].boxes[0].id, style: { bold: true } });
  });

  it('lets a box renamed on its line keep its look', () => {
    const t1 = 'Insulin → Glucose uptake';
    let base = build(t1).chart!;
    base = updateBoxStyle(base, base.rows[0].boxes[0].id, { fill: '#fde68a' });
    const t2 = 'Insulin release → Glucose uptake';
    const next = build(t2, {}, { ...base, nl: base.nl }, t1).chart!;
    expect(next.rows[0].boxes[0]).toMatchObject({ text: 'Insulin release', style: { fill: '#fde68a' } });
  });

  it('keeps a box’s own line breaks when only spacing differs', () => {
    const base = updateBoxText(emptyChart(), 'n1', 'Pancreatic β-cells\nrelease insulin');
    const next = build('Pancreatic β-cells release insulin → Glucose uptake', {}, base).chart!;
    expect(next.rows[0].boxes[0]).toMatchObject({ id: 'n1', text: 'Pancreatic β-cells\nrelease insulin' });
  });

  it('notices when the chart was changed somewhere else', () => {
    const c = build('a → b').chart!;
    expect(nlInSync(c)).toBe(true);
    expect(nlInSync(updateBoxStyle(c, c.rows[0].boxes[0].id, { bold: true }))).toBe(true);
    expect(nlInSync(updateBoxText(c, c.rows[0].boxes[0].id, 'A'))).toBe(false);
    expect(nlInSync(updateArrow(c, c.arrows[0].id, { kind: 'negative' }))).toBe(false);
    expect(nlInSync(emptyChart())).toBe(true);
  });
});

describe('writing lines from a chart', () => {
  const roundTrip = (c: Chart) => {
    const { nl } = chartToNL(c);
    const back = buildFromNL(nl.text, nl, c).chart!;
    expect(nlSignature(back)).toBe(nlSignature(normalize(c)));
    expect(nl.sig).toBe(nlSignature(normalize(c)));
    return nl;
  };

  it('writes the sample chart, and building from it gives the same chart', () => {
    const nl = roundTrip(sampleChart());
    expect(nl.text.split('\n')).toEqual([
      'High blood glucose → Pancreatic β-cells release insulin',
      'Pancreatic β-cells release insulin → (stimulate: GLUT4 translocation) Glucose uptake into muscle and fat',
      'Pancreatic β-cells release insulin → (inhibit: gluconeogenesis) Hepatic glucose output',
      'Glucose uptake into muscle and fat → Blood glucose falls',
      'Hepatic glucose output → Blood glucose falls',
    ]);
    expect(nl.rows).toBeUndefined();
  });

  it('builds a valid chart from any lines, and writes lines that build it again', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    for (let t = 0; t < 300; t++) {
      const names = Array.from({ length: 2 + Math.floor(rand() * 8) }, (_, i) => `Box ${i}`);
      const lines = Array.from({ length: 1 + Math.floor(rand() * 10) }, () => {
        const a = pick(names);
        const b = pick(names.filter((n) => n !== a));
        const mod = pick(['', '', '(stimulate) ', '(inhibit: less) ', '(label: via x) ']);
        return rand() < 0.15 ? a : `${a} → ${mod}${b}`;
      });
      const rowsSet: Record<string, number> = {};
      for (const n of names) if (rand() < 0.15) rowsSet[n.toLowerCase()] = Math.floor(rand() * 5);
      const res = build(lines.join('\n'), { rows: rowsSet });
      const c = res.chart!;
      // Every arrow goes from a higher row to a lower one, one each way per pair of boxes.
      const rowOfBox = new Map(c.rows.flatMap((r, ri) => r.boxes.map((b) => [b.id, ri])));
      const pairs = new Set<string>();
      for (const a of c.arrows) {
        expect(rowOfBox.get(a.from)!).toBeLessThan(rowOfBox.get(a.to)!);
        const pk = `${a.from}>${a.to}${a.up ? '^' : ''}`;
        expect(pairs.has(pk)).toBe(false);
        pairs.add(pk);
      }
      expect(c.rows.every((r) => r.boxes.length > 0)).toBe(true);
      // Arrows left out are the ones the lines report.
      const drawn = res.lines.flatMap((l) => l.edges).filter((e) => e.dir && !/Already on line/.test(e.note ?? ''));
      expect(drawn.length).toBe(c.arrows.length);
      expect(nlInSync(c)).toBe(true);
      roundTrip(c);
    }
  });

  it('writes lines for charts made in the Build tab that build them again', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let c = randomFull(seed);
      // Same text means same box in lines, so give every box its own text.
      for (const b of c.rows.flatMap((r) => r.boxes)) c = updateBoxText(c, b.id, `${b.text} ${b.id}`);
      const nl = roundTrip(c);
      // Each box keeps its id and look when the lines are built over the chart.
      const back = buildFromNL(nl.text, nl, c).chart!;
      expect(back.rows.map((r) => r.boxes.map((b) => b.id))).toEqual(normalize(c).rows.map((r) => r.boxes.map((b) => b.id)));
      expect(back.arrows.map((a) => a.id).sort()).toEqual(normalize(c).arrows.map((a) => a.id).sort());
      expect(back.sideBoxes?.length ?? 0).toBe(normalize(c).sideBoxes?.length ?? 0);
    }
  });

  it('puts box texts in quotes only where they would read differently', () => {
    let c = updateBoxText(emptyChart(), 'n1', 'Glucose → G6P');
    c = addChildBox(c, 'n1', 'Na (+)').chart;
    c = addChildBox(c, 'n1', 'Glucose (plasma)').chart;
    c = addChildBox(c, 'n1', '- not a bullet').chart;
    const nl = roundTrip(c);
    expect(nl.text.split('\n')).toEqual([
      '"Glucose → G6P" → "Na (+)"',
      '"Glucose → G6P" → Glucose (plasma)',
      // On a line of its own the dash would read as a bullet.
      '"Glucose → G6P" → "- not a bullet"',
    ]);
  });

  it('sets rows by hand where the lines alone would put a box elsewhere', () => {
    let c = sampleChart();
    c = addUpArrow(c, 'n5', 'n1', 'negative', 'feedback');
    c = addArrow(c, 'n1', 'n4');
    // A box on its own in the last row.
    c = { ...c, rows: [...c.rows, { id: 'rx', boxes: [{ id: 'nx', text: 'Note', style: {} }] }] };
    c = updateJoin(setJoined(c, 'n5', true), 'n5', { label: 'both' });
    const nl = roundTrip(c);
    expect(nl.text).toContain('Blood glucose falls → (inhibit: feedback) High blood glucose');
    expect(nl.rows).toEqual({ note: 4 });
  });
});

describe('a box beside a box, in the lines', () => {
  /** A over B, and X on the right of B with a green arrow to it labelled "via". */
  const beside = () => {
    const base = build('A → B').chart!;
    const b = base.rows[1].boxes[0].id;
    const res = addBesideItem(base, b, 'right', 'X');
    return { chart: setOwnArrow(res.chart, res.boxId, { kind: 'positive', label: 'via', color: '#7c3aed' }), b, x: res.boxId };
  };
  const side = (c: Chart) => c.arrows.find((a) => a.side);
  const notes = (res: ReturnType<typeof buildFromNL>) => res.lines.flatMap((l) => l.edges).map((e) => e.note ?? '');

  it('is written as a line, and stays beside its host when the lines are built again', () => {
    const { chart } = beside();
    const { nl } = chartToNL(chart);
    expect(nl.text.split('\n')).toEqual(['A → B', 'B → (stimulate: via) X']);
    const res = buildFromNL(nl.text, nl, chart);
    expect(rows(res.chart!)).toEqual([['A'], ['B', 'X']]);
    expect(side(res.chart!)).toEqual(side(chart));
    expect(notes(res)).toEqual(['', '']);
    expect(nlInSync(res.chart!)).toBe(true);
    expect(nl.sig).toBe(nlSignature(chart));
  });

  it('keeps the way it points: a line from the box back to its host', () => {
    const { chart, b, x } = beside();
    const turned = setOwnArrow(chart, x, { dir: 'up' });
    const { nl } = chartToNL(turned);
    expect(nl.text.split('\n')).toEqual(['A → B', 'X → (stimulate: via) B']);
    const back = buildFromNL(nl.text, nl, turned).chart!;
    expect(rows(back)).toEqual([['A'], ['B', 'X']]);
    expect(side(back)).toMatchObject({ from: b, to: x, side: 'right', up: true });
  });

  it('takes its type, label and direction from its line', () => {
    const { chart, b, x } = beside();
    const { nl } = chartToNL(chart);
    const changed = buildFromNL('A → B\nB → (inhibit: blocks) X', nl, chart).chart!;
    expect(side(changed)).toEqual({ ...side(chart)!, kind: 'negative', label: 'blocks' });
    const turned = buildFromNL('A → B\nX → B', nl, chart).chart!;
    expect(side(turned)).toEqual({ id: side(chart)!.id, from: b, to: x, kind: 'default', label: '', side: 'right', up: true, color: '#7c3aed' });
    expect(rows(turned)).toEqual([['A'], ['B', 'X']]);
  });

  it('goes when its line goes; a second arrow between the two cannot be drawn', () => {
    const { chart } = beside();
    const { nl } = chartToNL(chart);
    const gone = buildFromNL('A → B\nX', nl, chart).chart!;
    expect(gone.arrows.some((a) => a.side)).toBe(false);
    expect(rows(gone)).toEqual([['A'], ['B', 'X']]);
    const two = buildFromNL(`${nl.text}\nX → B`, nl, chart);
    expect(side(two.chart!)).toEqual(side(chart));
    expect(two.chart!.arrows).toHaveLength(2);
    expect(notes(two).slice(0, 2)).toEqual(['', '']);
    expect(notes(two)[2]).toMatch(/row 2/);
  });

  it('is left where it is when rows set by hand are freed', () => {
    const { chart } = beside();
    const { nl } = chartToNL(chart);
    const res = buildFreeingRows(nl.text, nl, chart, nl.text);
    expect(rows(res.chart!)).toEqual([['A'], ['B', 'X']]);
    expect(side(res.chart!)).toEqual(side(chart));
  });

  it('stays beside its host in random charts written as lines and built again', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const rand = rng(seed);
      let c = normalize(randomFull(seed));
      for (let n = 0; n < 3; n++) {
        const all = c.rows.flatMap((r) => r.boxes);
        const host = all[Math.floor(rand() * all.length)].id;
        const res = addBesideItem(c, host, rand() < 0.5 ? 'left' : 'right', 'beside');
        if (!res.boxId) continue;
        c = setOwnArrow(res.chart, res.boxId, rand() < 0.3 ? { dir: 'up' } : rand() < 0.2 ? { dir: 'none' } : { label: rand() < 0.5 ? 'via' : '' });
      }
      for (const b of c.rows.flatMap((r) => r.boxes)) c = updateBoxText(c, b.id, `${b.text} ${b.id}`);
      c = normalize(c);
      const { nl } = chartToNL(c);
      const back = buildFromNL(nl.text, nl, c).chart!;
      const byId = (x: Chart) => [...x.arrows].sort((p, q) => p.id.localeCompare(q.id));
      expect(back.rows.map((r) => r.boxes.map((b) => b.id)), `seed ${seed}`).toEqual(c.rows.map((r) => r.boxes.map((b) => b.id)));
      expect(byId(back), `seed ${seed}`).toEqual(byId(c));
    }
  });

  it('is not made by lines alone: two boxes of one row with no such arrow are not joined', () => {
    const res = build('A → B\nA → C\nB → C', { rows: { [boxKey('B')]: 1, [boxKey('C')]: 1 } });
    expect(rows(res.chart!)).toEqual([['A'], ['B', 'C']]);
    expect(res.chart!.arrows).toHaveLength(2);
    expect(notes(res)[2]).toMatch(/row 2/);
  });
});

describe('the lines follow the chart', () => {
  const typed = 'Stress → Hypothalamus\nHypothalamus → (stimulate: CRH) Pituitary';

  it('are the typed lines while nothing else changed the chart', () => {
    const c = build(typed).chart!;
    expect(currentLines(c)).toBe(c.nl);
  });

  it('show an edit made in another tab at once', () => {
    const c = build(typed).chart!;
    const pit = c.rows.flatMap((r) => r.boxes).find((b) => b.text === 'Pituitary')!;
    const edited = updateBoxText(c, pit.id, 'Anterior pituitary');
    expect(nlInSync(edited)).toBe(false);
    expect(currentLines(edited).text).toBe('Stress → Hypothalamus\nHypothalamus → (stimulate: CRH) Anterior pituitary');
  });

  it('keep that edit when typing goes on from them', () => {
    const c = build(typed).chart!;
    const pit = c.rows.flatMap((r) => r.boxes).find((b) => b.text === 'Pituitary')!;
    const edited = updateBoxText(c, pit.id, 'Anterior pituitary');
    const cur = currentLines(edited);
    const next = build(`${cur.text}\nA → B`, { rows: cur.rows, dirs: cur.dirs }, edited, cur.text).chart!;
    expect(rows(next).flat()).toEqual(expect.arrayContaining(['Anterior pituitary', 'A', 'B']));
    expect(rows(next).flat()).not.toContain('Pituitary');
    expect(nlInSync(next)).toBe(true);
  });

  it('are written from a chart that never had lines', () => {
    expect(currentLines(sampleChart()).text).toBe(chartToNL(sampleChart()).nl.text);
  });
});

describe('the box at the cursor', () => {
  it('is the text between the arrows around the cursor, without labels in brackets or arrow words', () => {
    expect(boxAtCaret('A → (stimulate: x) Cort', 23)).toEqual({ start: 19, end: 23, text: 'Cort' });
    expect(boxAtCaret('Stress → Cort', 3)).toEqual({ start: 0, end: 6, text: 'Stress' });
    expect(boxAtCaret('a → b\nc → Cor', 13)).toEqual({ start: 10, end: 13, text: 'Cor' });
    expect(boxAtCaret('A → leads to Cort', 17)).toEqual({ start: 13, end: 17, text: 'Cort' });
    expect(boxAtCaret('- Stre → b', 5)).toEqual({ start: 2, end: 6, text: 'Stre' });
    expect(boxAtCaret('Cort (inhibit) → b', 2)).toEqual({ start: 0, end: 4, text: 'Cort' });
  });

  it('is none inside a label, on a comment line or on an empty stretch', () => {
    expect(boxAtCaret('A → (stimulate: Cor) b', 19)).toBeNull();
    expect(boxAtCaret('// Cort', 7)).toBeNull();
    expect(boxAtCaret('A → ', 4)).toBeNull();
  });
});

describe('Enter at the end of a line', () => {
  /** Enter with the cursor where `|` is; the text and cursor after it, the cursor shown as `|`. */
  const enter = (typed: string) => {
    const at = typed.indexOf('|');
    const r = continueLine(typed.replace('|', ''), at);
    return r && r.text.slice(0, r.caret) + '|' + r.text.slice(r.caret);
  };

  it('starts the next line with the last box and an arrow, so the chain goes on', () => {
    expect(enter('High glucose → Insulin release|')).toBe('High glucose → Insulin release\nInsulin release → |');
    expect(enter('a → b → c|')).toBe('a → b → c\nc → |');
    expect(enter('a → b|\nx → y')).toBe('a → b\nb → |\nx → y');
  });

  it('writes the arrow as the line does, without its type or label', () => {
    expect(enter('a -> (inhibit: less x) b|')).toBe('a -> (inhibit: less x) b\nb -> |');
    expect(enter('a → stimulates → b|')).toBe('a → stimulates → b\nb → |');
    expect(enter('a → leads to b|')).toBe('a → leads to b\nb → |');
    expect(enter('a ← b|')).toBe('a ← b\nb ← |');
    expect(enter('a → b (+)|')).toBe('a → b (+)\nb → |');
  });

  it('keeps a bullet, counts a number on, and quotes a box that needs it', () => {
    expect(enter('- a → b|')).toBe('- a → b\n- b → |');
    expect(enter('2. a → b|')).toBe('2. a → b\n3. b → |');
    expect(enter('a → "x → y"|')).toBe('a → "x → y"\n"x → y" → |');
    // Spaces left at the end of the line go.
    expect(enter('a → b  |')).toBe('a → b\nb → |');
  });

  it('takes the start away again on a line that is only the start', () => {
    expect(enter('a → b\nb → |')).toBe('a → b\n|');
    expect(enter('- a → b\n- b → |\nx → y')).toBe('- a → b\n|\nx → y');
  });

  it('just breaks the line in the middle of a line, or on a line with no arrow', () => {
    expect(enter('a →| b')).toBeNull();
    expect(enter('a| → b')).toBeNull();
    expect(enter('Only a box|')).toBeNull();
    expect(enter('// a → b|')).toBeNull();
    expect(enter('|')).toBeNull();
    expect(enter('a → a|')).toBeNull();
    expect(enter('a → b → |')).toBeNull();
  });
});

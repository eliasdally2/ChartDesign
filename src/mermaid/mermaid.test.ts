import { describe, expect, it } from 'vitest';
import { buildMarkdown, mermaidFromMarkdown } from '../export/markdown';
import {
  addCategory,
  addChildBox,
  addSideBox,
  addUpArrow,
  emptyChart,
  sampleChart,
  setApart,
  setJoined,
  updateArrow,
  updateBoxStyle,
  updateBoxText,
  updateDefaultBoxStyle,
  updateJoin,
  setBoxCategory,
  shiftSideBoxLevel,
  updateCategory,
  updateSideBoxKind,
} from '../model/ops';
import { capitalizeChart } from '../model/capitals';
import { normalize } from '../model/graph';
import { buildFromNL, nlInSync, pairKey } from '../model/nl';
import { addSideChart, addSideLink, sideChartView, withSideChartView } from '../model/sideChart';
import { setTermInfo } from '../model/terms';
import type { Chart } from '../model/types';
import { escapeMermaidText, fromMermaid, hasFlowchartHeader, toMermaid, unescapeMermaidText } from './mermaid';

const strip = (c: Chart) => ({
  name: c.name,
  rows: c.rows.map((r) => r.boxes.map((b) => ({ id: b.id, text: b.text, style: b.style, join: b.join, category: b.category, apart: b.apart, joined: b.joined }))),
  categories: c.categories,
  arrows: c.arrows.map((a) => ({ from: a.from, to: a.to, kind: a.kind, label: a.label, up: !!a.up, line: a.line, color: a.color, hidden: a.hidden, side: a.side })),
  sideBoxes: (c.sideBoxes ?? []).map((s) => {
    const a = c.arrows.find((x) => x.id === s.arrowId)!;
    return { id: s.id, text: s.text, style: s.style, kind: s.kind, arrow: `${a.from}->${a.to}${a.up ? ' up' : ''}`, category: s.category, target: s.target, level: s.level };
  }),
  settings: c.settings,
});

describe('mermaid', () => {
  it('round-trips the sample chart exactly', () => {
    const c = sampleChart();
    const back = fromMermaid(toMermaid(c));
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('keeps the type, label and line of an arrow that is not drawn', () => {
    const base = sampleChart();
    const look = { hidden: true as const, line: { dash: 'dashed' as const, width: 2.6 }, color: '#1f6feb' };
    const c = normalize({ ...base, arrows: base.arrows.map((a) => (a.id === 'e3' ? { ...a, ...look } : a.id === 'e1' ? { ...a, hidden: true as const } : a)) });
    expect(c.arrows.find((a) => a.id === 'e3')).toMatchObject({ kind: 'negative', label: 'gluconeogenesis', hidden: true });
    const code = toMermaid(c);
    // To a plain Mermaid renderer it is still an invisible link.
    expect(code).toContain('n2 ~~~ n4');
    expect(code).not.toMatch(/n2 \S+\|[^\n]*gluconeogenesis/);
    expect(strip(fromMermaid(code).chart)).toEqual(strip(c));
  });

  it('round-trips awkward text', () => {
    let c = updateBoxText(emptyChart(), 'n1', 'Na+ / K+ "pump" <ATPase> #1 | 50%\nsecond line');
    c = addChildBox(c, 'n1', 'α-cells ↑ glucagon ≥ 5 mmol/L').chart;
    c = updateArrow(c, c.arrows[0].id, { kind: 'negative', label: 'inhibits | "blocks"' });
    c = updateBoxStyle(c, 'n2', { fill: '#fde68a', bold: true, fontSize: 18, shape: 'rect' });
    const code = toMermaid(c);
    // Node text never contains a raw quote, so each node line has exactly two.
    for (const line of code.split('\n').filter((l) => /^\s+n\d+[[(]/.test(l))) {
      expect(line.split('"').length).toBe(3);
    }
    const back = fromMermaid(code);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('round-trips upward arrows, feedback loops and label boxes', () => {
    let c = sampleChart();
    const child = addChildBox(c, 'n4', 'Glycogenolysis');
    c = child.chart;
    // n5 (bottom row) back up to n1 (top row): a loop. The new box up to n3: neighbouring rows.
    c = addUpArrow(c, 'n5', 'n1', 'negative', 'feedback');
    c = addUpArrow(c, child.boxId, 'n3', 'default', 'glucagon');
    expect(c.arrows.filter((a) => a.up)).toHaveLength(2);
    const loop = c.arrows.find((a) => a.from === 'n1' && a.to === 'n5')!;
    const r1 = addSideBox(c, loop.id, 'Long loop');
    c = updateSideBoxKind(r1.chart, r1.boxId, 'negative');
    c = updateBoxStyle(c, r1.boxId, { fill: '#fee2e2' });
    c = addSideBox(c, c.arrows.find((a) => a.label === 'GLUT4 translocation')!.id, 'Insulin receptor').chart;
    const code = toMermaid(c);
    // Upward arrows are written the way they point; label boxes hang on invisible links after the real arrows.
    expect(code).toContain('n5 -->|"⊖ feedback"| n1');
    expect(code).toContain(`${child.boxId} -->|"glucagon"| n3`);
    expect(code).toMatch(/n1 ~~~ n\d+/);
    expect(code.lastIndexOf('-->')).toBeLessThan(code.indexOf('~~~'));
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('keeps a downward arrow that skips rows, through a round trip', () => {
    const { chart, warnings } = fromMermaid(`flowchart TD
  A --> B --> C
  A -->|direct| C`);
    expect(warnings).toEqual([]);
    expect(chart.rows.map((r) => r.boxes.map((b) => b.id))).toEqual([['A'], ['B'], ['C']]);
    expect(chart.arrows.find((a) => a.from === 'A' && a.to === 'C')).toMatchObject({ label: 'direct' });
    expect(chart.arrows.find((a) => a.from === 'A' && a.to === 'C')).not.toHaveProperty('up');
    expect(strip(fromMermaid(toMermaid(chart)).chart)).toEqual(strip(chart));
  });

  it('round-trips joined-line labels', () => {
    let c = sampleChart();
    // n3 and n4 both point at n5.
    c = updateJoin(setJoined(c, 'n5', true), 'n5', { label: 'together "lower" | glucose', kind: 'positive' });
    const code = toMermaid(c);
    expect(code).toContain('%% cd:join');
    expect(code).toContain('%% cd:joined ["n5"]');
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
    // A label for arrows that no longer join is dropped.
    const lone = fromMermaid(code.replace(/\n.*n4 --> n5.*\n/, '\n'));
    expect(lone.chart.rows.flatMap((r) => r.boxes).some((b) => b.join)).toBe(false);
  });

  it('reads a file saved when arrows into one box always joined', () => {
    // Its joined lines with a label stay joined; the others come apart, as arrows now do.
    const old = toMermaid(sampleChart()) + '\n%% cd:join {"n5":["both","positive"]}\n';
    const box = (c: Chart, id: string) => c.rows.flatMap((r) => r.boxes).find((b) => b.id === id)!;
    expect(box(fromMermaid(old).chart, 'n5')).toMatchObject({ joined: true, join: { label: 'both', kind: 'positive' } });
    expect(box(fromMermaid(toMermaid(sampleChart())).chart, 'n5').joined).toBeUndefined();
  });

  it('round-trips arrows set apart, with the gap', () => {
    // n3 and n4 both point at n5.
    const c = setApart(updateJoin(setJoined(sampleChart(), 'n5', true), 'n5', { label: 'kept for later' }), 'n5', 32);
    const code = toMermaid(c);
    expect(code).toContain('%% cd:apart {"n5":32}');
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
    // A gap that cannot be read is left out; so is one for a box only one arrow points at.
    expect(fromMermaid(code.replace('{"n5":32}', '{"n5":"wide"}')).chart.rows.flatMap((r) => r.boxes).some((b) => b.apart)).toBe(false);
    const lone = fromMermaid(code.replace(/\n.*n4 --> n5.*\n/, '\n'));
    expect(lone.chart.rows.flatMap((r) => r.boxes).some((b) => b.apart)).toBe(false);
  });

  it('keeps the Natural language lines, and still notices code edited by hand', () => {
    const text = 'a → (stimulate: "quoted" | piped) b\n// note %% with marks\nc → b\nx → c';
    const c = buildFromNL(text, { rows: { x: 3 }, dirs: { [pairKey('c', 'b')]: 'down' } }, emptyChart()).chart!;
    const code = toMermaid(c);
    expect(code.split('\n').filter((l) => l.startsWith('%% cd:nl'))).toHaveLength(1);
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(back.chart.nl).toEqual(c.nl);
    expect(nlInSync(back.chart)).toBe(true);
    // An arrow label changed in the code: the lines no longer match the chart.
    const edited = fromMermaid(code.replace('#124; piped"|', '#124; blocked"|'));
    expect(edited.chart.arrows.find((a) => a.kind === 'positive')!.label).toBe('"quoted" | blocked');
    expect(nlInSync(edited.chart)).toBe(false);
    // Not in the expected shape: left out.
    expect(fromMermaid(`${code}\n%% cd:nl {"text": 3}`).chart.nl).toBeUndefined();
  });

  it('writes the lines as they follow the chart after an edit in another tab', () => {
    const c = buildFromNL('a → b\nb → c', {}, emptyChart()).chart!;
    const id = c.rows[1].boxes[0].id;
    const edited = updateBoxText(c, id, 'b renamed');
    const back = fromMermaid(toMermaid(edited));
    expect(back.chart.nl!.text).toContain('b renamed');
    expect(nlInSync(back.chart)).toBe(true);
  });

  it('keeps linkStyle colours when invisible links come first', () => {
    const { chart } = fromMermaid(`flowchart TD
  a ~~~ z
  a --> b
  linkStyle 1 stroke:red`);
    expect(chart.arrows.map((a) => [a.from, a.to, a.kind])).toEqual([['a', 'b', 'negative']]);
  });

  it('round-trips dashed, dotted and thick lines, and reads them from plain Mermaid', () => {
    let c = sampleChart();
    const [a, b, d] = c.arrows;
    c = updateArrow(c, a.id, { line: { dash: 'dashed' } });
    c = updateArrow(c, b.id, { line: { dash: 'dotted', width: 2.6 } });
    c = updateArrow(c, d.id, { line: { width: 3.6 } });
    const code = toMermaid(c);
    expect(code).toContain('-.->');
    expect(code).toContain('==>');
    expect(code).toContain('stroke-dasharray:6 4');
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
    const plain = fromMermaid('flowchart TD\n  A -.-> B\n  A ==> C\n  B --> D\n  linkStyle 2 stroke-dasharray:2 3');
    const line = (to: string) => plain.chart.arrows.find((x) => x.to === to)!.line;
    expect(line('B')).toEqual({ dash: 'dashed' });
    expect(line('C')).toEqual({ width: 2.6 });
    expect(line('D')).toEqual({ dash: 'dotted' });
  });

  it('round-trips categories, and colours their boxes in plain Mermaid', () => {
    let c = sampleChart();
    let r = addCategory(c, 'Physiology');
    c = r.chart;
    const phys = r.id;
    r = addCategory(c, 'Drugs "and" more');
    c = updateCategory(r.chart, r.id, { color: '#fee2e2' });
    const ids = c.rows.flatMap((x) => x.boxes).map((b) => b.id);
    c = setBoxCategory(c, ids[0], phys);
    c = setBoxCategory(c, ids[1], phys);
    c = setBoxCategory(c, ids[2], r.id);
    c = updateBoxStyle(c, ids[1], { fill: '#ffffaa', bold: true });
    const side = addSideBox(c, c.arrows[0].id, 'Note');
    c = setBoxCategory(side.chart, side.boxId, phys);
    const code = toMermaid(c);
    expect(code).toContain('classDef cat_c1 fill:#dbeafe');
    expect(code).toMatch(/class [\w,]+ cat_c2/);
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('round-trips chains of label boxes, with their columns', () => {
    let c = sampleChart();
    const arrow = c.arrows[1].id;
    const a = addSideBox(c, arrow, 'First');
    const b = addSideBox(a.chart, arrow, 'Second', a.boxId);
    const d = addSideBox(b.chart, arrow, 'Third', b.boxId);
    c = shiftSideBoxLevel(addSideBox(d.chart, arrow, 'Another').chart, b.boxId, 1);
    const back = fromMermaid(toMermaid(c));
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('round-trips term meanings and other names', () => {
    const c = setTermInfo(setTermInfo(sampleChart(), 'gluconeogenesis', { meaning: 'making new glucose' }), 'Glucagon', { other: ['pancreatic glucagon'] });
    const code = toMermaid(c);
    expect(code).toContain('%% cd:terms ');
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(back.chart.terms).toEqual(c.terms);
  });

  it('opens a file whose term meanings cannot be read, with a warning', () => {
    const code = toMermaid(sampleChart()).replace('flowchart TD', 'flowchart TD\n%% cd:terms {broken');
    const back = fromMermaid(code);
    expect(back.chart.terms).toBeUndefined();
    expect(back.chart.rows.flatMap((r) => r.boxes)).toHaveLength(5);
    expect(back.warnings).toHaveLength(1);
  });

  it('round-trips two boxes joined both ways, each arrow with its label box', () => {
    let c = sampleChart();
    const down = c.arrows[0];
    c = addUpArrow(c, down.to, down.from, 'negative', 'feedback');
    const up = c.arrows.find((a) => a.up && a.from === down.from && a.to === down.to)!;
    c = addSideBox(c, up.id, 'On the way back').chart;
    c = addSideBox(c, down.id, 'On the way down').chart;
    const code = toMermaid(c);
    expect(code).toContain(`${down.from} -->`);
    expect(code).toContain(`${down.to} -->|"⊖ feedback"| ${down.from}`);
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('escapes and unescapes text', () => {
    const s = 'a "b" <c> #d | e\nf';
    expect(unescapeMermaidText(escapeMermaidText(s))).toBe(s);
  });

  it('writes standard flowchart syntax', () => {
    const code = toMermaid(sampleChart());
    expect(code).toContain('flowchart TD');
    expect(code).toContain('n2 -->|"⊕ GLUT4 translocation"| n3');
    expect(code).toContain('n2 -->|"⊖ gluconeogenesis"| n4');
    expect(code).toMatch(/linkStyle 1 stroke:#1a7f37/);
  });

  it('reads a hand-written flowchart', () => {
    const src = `
graph TD
  A[Stress] --> B(Hypothalamus)
  B -- CRH --> C[Anterior pituitary]
  C -->|ACTH| D[Adrenal cortex]
  D --> E[Cortisol]
  E -.->|⊖ negative feedback| B
  C --> F & G
  F[GH]; G[Prolactin]
  style A fill:#f9f,stroke:#333,stroke-width:4px
  classDef hot fill:#f96
  class E hot
`;
    const { chart, warnings } = fromMermaid(src);
    const text = (id: string) => chart.rows.flatMap((r) => r.boxes).find((b) => b.id === id)!;
    expect(chart.rows.map((r) => r.boxes.map((b) => b.id))).toEqual([['A'], ['B'], ['C'], ['D', 'F', 'G'], ['E']]);
    expect(text('B').text).toBe('Hypothalamus');
    // Most boxes are written [square], so square is the chart's default.
    expect(chart.settings.boxStyle.shape).toBe('rect');
    expect(text('B').style.shape).toBe('rounded');
    expect(text('C').style.shape).toBeUndefined();
    expect(text('A').style).toMatchObject({ fill: '#f9f', stroke: '#333', strokeWidth: 4 });
    expect(text('E').style.fill).toBe('#f96');
    expect(chart.arrows.find((a) => a.from === 'B')!.label).toBe('CRH');
    expect(chart.arrows.find((a) => a.from === 'C' && a.to === 'D')!.label).toBe('ACTH');
    // The feedback loop is kept as an upward arrow from E to B.
    const loop = chart.arrows.find((a) => a.from === 'B' && a.to === 'E')!;
    expect(loop).toMatchObject({ up: true, kind: 'negative', label: 'negative feedback' });
    expect(warnings).toEqual([]);
    expect(chart.arrows.length).toBe(7);
  });

  it('keeps a positive/negative preset from the label symbol and from colour', () => {
    const { chart } = fromMermaid(`flowchart TD
  a --> |⊕ more| b
  a --> c
  linkStyle 1 stroke:red`);
    expect(chart.arrows.map((a) => [a.kind, a.label])).toEqual([
      ['positive', 'more'],
      ['negative', ''],
    ]);
  });

  it('keeps square corners as the default through a save and reopen', () => {
    const c = updateDefaultBoxStyle(sampleChart(), { shape: 'rect' });
    const back = fromMermaid(toMermaid(c)).chart;
    expect(back.settings.boxStyle.shape).toBe('rect');
    expect(back.rows.flatMap((r) => r.boxes).every((b) => b.style.shape === undefined)).toBe(true);
  });

  it('keeps %% inside quoted text', () => {
    const c = updateBoxText(sampleChart(), 'n1', 'dose 100%% (max)');
    expect(fromMermaid(toMermaid(c)).chart.rows[0].boxes[0].text).toBe('dose 100%% (max)');
    const hand = fromMermaid('flowchart TD\n  A["50%% up"] --> B %% a real comment\n');
    expect(hand.chart.rows[0].boxes[0].text).toBe('50%% up');
    expect(hand.chart.rows[1].boxes[0].text).toBe('B');
  });

  it('decodes text codes once, and ignores impossible ones', () => {
    expect(unescapeMermaidText(escapeMermaidText('#quot; and &amp;'))).toBe('#quot; and &amp;');
    expect(unescapeMermaidText('&amp;amp;')).toBe('&amp;');
    expect(unescapeMermaidText('a&#99999999;b')).toBe('a&#99999999;b');
    expect(unescapeMermaidText('&#x3b1; #945; &#946;')).toBe('α α β');
  });

  it('rejects other diagram types', () => {
    expect(() => fromMermaid('sequenceDiagram\n A->>B: hi')).toThrow(/flowchart/);
  });
});

describe('markdown', () => {
  it('embeds the drawing and keeps the source recoverable', () => {
    const mermaid = toMermaid(sampleChart());
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
    for (const mode of ['image', 'inline-svg', 'mermaid'] as const) {
      const md = buildMarkdown({ name: 'Insulin', mermaid, svg, mode });
      expect(mermaidFromMarkdown(md)!.trim()).toBe(mermaid.trim());
    }
    const md = buildMarkdown({ name: 'Insulin', mermaid, svg, mode: 'image' });
    expect(md).toContain('![Insulin](data:image/svg+xml;base64,');
    // The hidden comment must not close early.
    const comment = md.split('\n')[1];
    expect(comment.indexOf('-->')).toBe(comment.length - 3);
  });
});

describe('arrow colours and hidden arrows in the file', () => {
  const base = () => {
    let c = sampleChart();
    c = updateArrow(c, 'e1', { color: '#1f6feb', label: 'in blue' });
    c = updateArrow(c, 'e2', { color: '#111111' });
    c = updateArrow(c, 'e3', { color: '#1a7f37' });
    return updateArrow(c, 'e4', { hidden: true });
  };

  it('round-trips colours exactly, whatever the type', () => {
    const c = base();
    const text = toMermaid(c);
    const back = fromMermaid(text);
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
    // A black ⊕ arrow and a green ⊖ one keep both type and colour.
    expect(back.chart.arrows[1]).toMatchObject({ kind: 'positive', color: '#111111' });
    expect(back.chart.arrows[2]).toMatchObject({ kind: 'negative', color: '#1a7f37' });
    expect(text).toContain('linkStyle 0 stroke:#1f6feb,color:#1f6feb');
  });

  it('writes a hidden arrow as an invisible link and reads it back hidden', () => {
    const c = base();
    const text = toMermaid(c);
    expect(text).toMatch(/n3 ~~~ n5/);
    const back = fromMermaid(text).chart;
    const h = back.arrows.find((a) => a.from === 'n3' && a.to === 'n5')!;
    expect(h.hidden).toBe(true);
    expect(back.rows.map((r) => r.boxes.map((b) => b.id))).toEqual(c.rows.map((r) => r.boxes.map((b) => b.id)));
  });

  it('reads a colour set by linkStyle in a hand-written chart', () => {
    const { chart } = fromMermaid('flowchart TD\n  A --> B\n  A --> C\n  linkStyle 0 stroke:#8250df\n  linkStyle 1 stroke:red');
    expect(chart.arrows[0]).toMatchObject({ kind: 'default', color: '#8250df' });
    expect(chart.arrows[1].kind).toBe('negative');
    expect(chart.arrows[1].color).toBeUndefined();
  });
});

describe('a box beside a box in the file', () => {
  const beside = (): Chart => {
    const c = emptyChart();
    return normalize({
      ...c,
      rows: [
        { id: 'r1', boxes: [{ id: 'A', text: 'A', style: {} }] },
        { id: 'r2', boxes: ['L', 'H', 'S', 'T'].map((id) => ({ id, text: id, style: {} })) },
        { id: 'r3', boxes: [{ id: 'K', text: 'K', style: {} }] },
      ],
      arrows: [
        { id: 'e1', from: 'A', to: 'H', kind: 'default', label: '' },
        { id: 'e2', from: 'H', to: 'S', kind: 'positive', label: 'raises', side: 'right' },
        { id: 'e3', from: 'H', to: 'L', kind: 'negative', label: '', side: 'left', up: true, color: '#2563eb' },
        { id: 'e4', from: 'S', to: 'T', kind: 'default', label: '', side: 'right', hidden: true },
        { id: 'e5', from: 'S', to: 'K', kind: 'default', label: '' },
      ],
    });
  };

  it('comes back on the same side, pointing the same way', () => {
    const c = beside();
    expect(c.arrows.filter((a) => a.side)).toHaveLength(3);
    const back = fromMermaid(toMermaid(c));
    expect(back.warnings).toEqual([]);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('is written as an ordinary link, the way it points', () => {
    const text = toMermaid(beside());
    expect(text).toContain('H -->|"⊕ raises"| S');
    expect(text).toContain('L -->|"⊖"| H');
    expect(text).toContain('S ~~~ T');
  });

  it('is an arrow no longer when the file puts its boxes in different rows', () => {
    const text = toMermaid(beside()).replace('%% cd:rows [["A"],["L","H","S","T"],["K"]]', '%% cd:rows [["A"],["L","H","T"],["S","K"]]');
    const back = fromMermaid(text).chart;
    const hs = back.arrows.find((a) => a.from === 'H' && a.to === 'S')!;
    expect(hs.side).toBeUndefined();
    expect(hs.label).toBe('raises');
  });
});

describe('a flow chart beside an arrow in the file', () => {
  /** The sample chart with a flow chart beside its second arrow, pointing into a box and into its last arrow. */
  const withChart = (): Chart => {
    const base = sampleChart();
    const arrow = base.arrows[1].id;
    const made = addSideChart(base, arrow);
    const view = sideChartView(made.chart, arrow)!;
    const first = made.boxId;
    let c = withSideChartView(made.chart, arrow, {
      ...view,
      rows: [
        { id: 'q1', boxes: [{ id: first, text: 'Insulin "pump"\nnew line', style: { bold: true, fill: '#fef9c3' } }] },
        { id: 'q2', boxes: [{ id: 'x2', text: 'GLUT4 %% moves', style: {} }] },
      ],
      arrows: [{ id: 'y1', from: first, to: 'x2', kind: 'positive', label: 'moves', line: { dash: 'dashed' }, color: '#1f6feb' }],
      sideBoxes: [{ id: 'nb', text: 'In muscle', style: {}, arrowId: 'y1', kind: 'negative' }],
    });
    c = addSideLink(c, arrow, { from: 'x2', to: base.rows.at(-1)!.boxes[0].id, kind: 'positive' });
    c = addSideLink(c, arrow, { from: first, to: base.arrows.at(-1)!.id, toArrow: true, kind: 'negative' });
    return c;
  };
  /** The flow charts by the arrow they stand beside (as higher box > lower box), links into arrows named the same way. */
  const besides = (c: Chart) =>
    c.arrows.flatMap((a) => {
      if (!a.sideChart) return [];
      const name = (id: string) => {
        const t = c.arrows.find((x) => x.id === id)!;
        return `${t.from}>${t.to}`;
      };
      const { links, ...rest } = a.sideChart;
      return [[`${a.from}>${a.to}`, rest, (links ?? []).map((l) => [l.from, l.toArrow ? name(l.to) : l.to, !!l.toArrow, l.kind])]];
    });

  it('comes back as it was, links into the chart’s boxes and arrows included', () => {
    const c = withChart();
    const code = toMermaid(c);
    expect(code).toContain('%% cd:beside ');
    const back = fromMermaid(code);
    expect(back.warnings).toEqual([]);
    expect(besides(back.chart)).toEqual(besides(c));
    expect(besides(c)).toHaveLength(1);
    expect(strip(back.chart)).toEqual(strip(c));
  });

  it('keeps the label where its arrows join into one box', () => {
    const base = sampleChart();
    const arrow = base.arrows[1].id;
    const made = addSideChart(base, arrow);
    const view = sideChartView(made.chart, arrow)!;
    const c = withSideChartView(made.chart, arrow, {
      ...view,
      rows: [
        { id: 'q1', boxes: [{ id: made.boxId, text: 'Cold', style: {} }, { id: 'x2', text: 'Stress', style: {} }] },
        { id: 'q2', boxes: [{ id: 'x3', text: 'Shivering', style: {}, join: { label: 'together', kind: 'positive' } }] },
      ],
      arrows: [
        { id: 'y1', from: made.boxId, to: 'x3', kind: 'positive', label: '' },
        { id: 'y2', from: 'x2', to: 'x3', kind: 'positive', label: '' },
      ],
    });
    const joined = (x: Chart) => x.arrows.find((a) => a.sideChart)!.sideChart!.rows[1].boxes[0].join;
    expect(joined(normalize(c))).toEqual({ label: 'together', kind: 'positive' });
    expect(joined(fromMermaid(toMermaid(c)).chart)).toEqual({ label: 'together', kind: 'positive' });
    const sc0 = (x: Chart) => x.arrows.find((a) => a.sideChart)!.sideChart!;
    expect(sc0(fromMermaid(toMermaid(normalize(c))).chart).rows[1].boxes[0].joined).toBe(true);
    // Arrows set apart there stay apart.
    const sc = (x: Chart) => x.arrows.find((a) => a.sideChart)!.sideChart!;
    const v = sideChartView(c, arrow)!;
    const apart = withSideChartView(c, arrow, { ...v, rows: v.rows.map((r, i) => (i ? { ...r, boxes: r.boxes.map((b) => ({ ...b, apart: 28 })) } : r)) });
    expect(sc(apart).rows[1].boxes[0].apart).toBe(28);
    expect(sc(fromMermaid(toMermaid(apart)).chart).rows[1].boxes[0].apart).toBe(28);
  });

  it('is left out, with a warning, when the file’s copy of it cannot be read', () => {
    const code = toMermaid(withChart()).replace(/%% cd:beside .*/, '%% cd:beside {"1": {"rows": "nope"}}');
    const back = fromMermaid(code);
    expect(besides(back.chart)).toEqual([]);
    expect(back.warnings).toHaveLength(1);
    expect(back.chart.rows.flatMap((r) => r.boxes)).toHaveLength(5);
  });
});

describe('texts kept as typed in the file', () => {
  it('keeps the list of texts kept as typed', () => {
    const c: Chart = { ...normalize(fromMermaid('flowchart TD\n  a["insulin"] --> b["Glucose"]').chart), keepCase: ['insulin'] };
    expect(fromMermaid(toMermaid(c)).chart.keepCase).toEqual(['insulin']);
    expect(fromMermaid(toMermaid({ ...c, keepCase: undefined })).chart.keepCase).toBeUndefined();
  });

  it('keeps each kept text in the form it was typed in', () => {
    const c: Chart = { ...normalize(fromMermaid('flowchart TD\n  a["uptake Into muscle"] --> b["Glucose"]').chart), keepCase: ['uptake Into muscle'] };
    expect(fromMermaid(toMermaid(c)).chart.keepCase).toEqual(['uptake Into muscle']);
  });

  it('fromMermaid then capitalizeChart keeps the kept texts', () => {
    const code = 'flowchart TD\n%% cd:chart {"name":"Chart","keep":["a"]}\n  n1["a"] --> n2["b"]';
    const c = capitalizeChart(fromMermaid(code).chart, true);
    expect(c.rows.flatMap((r) => r.boxes.map((b) => b.text))).toEqual(['a', 'B']);
  });
});

describe('hasFlowchartHeader', () => {
  it('is code whose first statement says it is a flowchart', () => {
    expect(hasFlowchartHeader('flowchart TD\n  A --> B')).toBe(true);
    expect(hasFlowchartHeader('%% a note\n\ngraph TD\n  A --> B')).toBe(true);
    expect(hasFlowchartHeader('graph')).toBe(true);
  });

  it('is not plain text, a half-typed header, or a statement before the header', () => {
    expect(hasFlowchartHeader('hello')).toBe(false);
    expect(hasFlowchartHeader('flow')).toBe(false);
    expect(hasFlowchartHeader('A --> B\nflowchart TD')).toBe(false);
    expect(hasFlowchartHeader('')).toBe(false);
  });
});

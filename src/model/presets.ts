/**
 * Presets: charts to start from, each a shape that comes up again and again
 * when studying medicine. A preset is an ordinary chart with sample text in
 * its boxes; choosing one gives a copy to type over.
 */
import { normalize } from './graph';
import { emptyChart } from './ops';
import type { Arrow, ArrowKind, Chart } from './types';

interface Look {
  kind?: ArrowKind;
  label?: string;
}

/** An arrow between two rows, written the way it points: from the first box to the second. */
type Link = [from: string, to: string, look?: Look];

/** A box in the row of its host, on that side of it; the arrow points at the box, or back at the host. */
interface Beside extends Look {
  host: string;
  box: string;
  side: 'left' | 'right';
  toHost?: true;
}

interface Spec {
  id: string;
  name: string;
  /** What the shape is, and what it is good for. */
  use: string;
  /** The box texts, row by row. A box beside another is in `beside`, not here. */
  rows: string[][];
  arrows: Link[];
  beside?: Beside[];
}

const SPECS: Spec[] = [
  {
    id: 'flow',
    name: 'Flow chart',
    use: 'One step leads to the next, branching on the way down. For a mechanism or a classification.',
    rows: [['Start'], ['Next step'], ['Branch A', 'Branch B'], ['Result A', 'Result B']],
    arrows: [
      ['Start', 'Next step'],
      ['Next step', 'Branch A'],
      ['Next step', 'Branch B'],
      ['Branch A', 'Result A'],
      ['Branch B', 'Result B'],
    ],
  },
  {
    id: 'split',
    name: 'Split and rejoin',
    use: 'Branches spread out from one start, then come back to one end. For several mechanisms with one outcome.',
    rows: [['Start'], ['Path A', 'Path B'], ['Step A1', 'Step A2', 'Step B1', 'Step B2'], ['Result A', 'Result B'], ['Common end']],
    arrows: [
      ['Start', 'Path A'],
      ['Start', 'Path B'],
      ['Path A', 'Step A1'],
      ['Path A', 'Step A2'],
      ['Path B', 'Step B1'],
      ['Path B', 'Step B2'],
      ['Step A1', 'Result A'],
      ['Step A2', 'Result A'],
      ['Step B1', 'Result B'],
      ['Step B2', 'Result B'],
      ['Result A', 'Common end'],
      ['Result B', 'Common end'],
    ],
  },
  {
    id: 'meeting',
    name: 'Two pathways that meet',
    use: 'One pathway runs down, another runs up, and they meet in shared boxes halfway. For two systems acting on the same steps.',
    rows: [['Pathway 1'], ['Step 1A', 'Step 1B'], ['Shared step A', 'Shared step B'], ['Step 2A', 'Step 2B'], ['Pathway 2']],
    arrows: [
      ['Pathway 1', 'Step 1A'],
      ['Pathway 1', 'Step 1B'],
      ['Step 1A', 'Shared step A'],
      ['Step 1B', 'Shared step B'],
      ['Step 2A', 'Shared step A'],
      ['Step 2B', 'Shared step B'],
      ['Pathway 2', 'Step 2A'],
      ['Pathway 2', 'Step 2B'],
    ],
  },
  {
    id: 'causes',
    name: 'Causes and effects',
    use: 'Several causes, one condition, several effects. For risk factors, a disease and its complications.',
    rows: [['Cause 1', 'Cause 2', 'Cause 3'], ['Condition'], ['Effect 1', 'Effect 2', 'Effect 3']],
    arrows: [
      ['Cause 1', 'Condition'],
      ['Cause 2', 'Condition'],
      ['Cause 3', 'Condition'],
      ['Condition', 'Effect 1'],
      ['Condition', 'Effect 2'],
      ['Condition', 'Effect 3'],
    ],
  },
  {
    id: 'feedback',
    name: 'Feedback loop',
    use: 'A chain whose end product acts back on its start. For hormone axes and homeostasis.',
    rows: [['Hypothalamus'], ['Pituitary'], ['Target gland'], ['Hormone']],
    arrows: [
      ['Hypothalamus', 'Pituitary', { kind: 'positive', label: 'releasing hormone' }],
      ['Pituitary', 'Target gland', { kind: 'positive', label: 'tropic hormone' }],
      ['Target gland', 'Hormone'],
      ['Hormone', 'Hypothalamus', { kind: 'negative', label: 'negative feedback' }],
      ['Hormone', 'Pituitary', { kind: 'negative' }],
    ],
  },
  {
    id: 'decision',
    name: 'Decision path',
    use: 'Questions with a Yes and a No, down to a diagnosis. For diagnostic and treatment algorithms.',
    rows: [['First question?'], ['Second question?', 'Result C'], ['Result A', 'Result B']],
    arrows: [
      ['First question?', 'Second question?', { label: 'Yes' }],
      ['First question?', 'Result C', { label: 'No' }],
      ['Second question?', 'Result A', { label: 'Yes' }],
      ['Second question?', 'Result B', { label: 'No' }],
    ],
  },
  {
    id: 'drug',
    name: 'Drug on a pathway',
    use: 'A pathway with a drug beside the step it acts on. For where a drug blocks or boosts a mechanism.',
    rows: [['Trigger'], ['Target step'], ['Effect'], ['Outcome']],
    arrows: [
      ['Trigger', 'Target step'],
      ['Target step', 'Effect'],
      ['Effect', 'Outcome'],
    ],
    beside: [{ host: 'Target step', box: 'Drug', side: 'right', kind: 'negative', toHost: true }],
  },
  {
    id: 'cycle',
    name: 'Cycle',
    use: 'Steps that lead back to the first one. For the cardiac cycle or a vicious circle.',
    rows: [['Step 1'], ['Step 2'], ['Step 3'], ['Step 4']],
    arrows: [
      ['Step 1', 'Step 2'],
      ['Step 2', 'Step 3'],
      ['Step 3', 'Step 4'],
      ['Step 4', 'Step 1'],
    ],
  },
];

function build(spec: Spec): Chart {
  const ids = new Map<string, string>();
  const rowAt = new Map<string, number>();
  let n = 0;
  const id = (text: string) => {
    let got = ids.get(text);
    if (!got) ids.set(text, (got = `n${++n}`));
    return got;
  };
  const rows = spec.rows.map((texts, r) => ({
    id: `r${r + 1}`,
    boxes: texts.map((text) => {
      rowAt.set(text, r);
      return { id: id(text), text, style: {} };
    }),
  }));
  let e = 0;
  const arrows: Arrow[] = spec.arrows.map(([from, to, look]) => {
    // An arrow is kept from the higher box to the lower one; `up` turns it round.
    const up = rowAt.get(from)! > rowAt.get(to)!;
    return { id: `e${++e}`, from: id(up ? to : from), to: id(up ? from : to), kind: look?.kind ?? 'default', label: look?.label ?? '', ...(up ? { up: true as const } : {}) };
  });
  for (const b of spec.beside ?? []) {
    const row = rows[rowAt.get(b.host)!];
    row.boxes.splice(row.boxes.findIndex((x) => x.text === b.host) + (b.side === 'right' ? 1 : 0), 0, { id: id(b.box), text: b.box, style: {} });
    arrows.push({ id: `e${++e}`, from: id(b.host), to: id(b.box), kind: b.kind ?? 'default', label: b.label ?? '', side: b.side, ...(b.toHost ? { up: true as const } : {}) });
  }
  return normalize({ ...emptyChart(), rows, arrows });
}

export interface Preset {
  id: string;
  name: string;
  /** What the shape is, and what it is good for. */
  use: string;
}

/** The presets, in the order they are offered. */
export const PRESETS: Preset[] = SPECS.map(({ id, name, use }) => ({ id, name, use }));

/** A new chart in the shape of a preset, with sample text in its boxes. */
export function presetChart(id: string): Chart | undefined {
  const spec = SPECS.find((s) => s.id === id);
  return spec && build(spec);
}

const sampleKey = (boxId: string, text: string) => `${boxId}\n${text}`;
const SAMPLES = new Set(SPECS.flatMap((s) => build(s).rows.flatMap((r) => r.boxes.map((b) => sampleKey(b.id, b.text)))));

/**
 * Whether a box still holds the sample text a preset gave it, so that it can
 * be typed over in one go. A word typed into any other box is the writer's own.
 */
export function isSampleText(boxId: string, text: string): boolean {
  return SAMPLES.has(sampleKey(boxId, text));
}

import { describe, expect, it } from 'vitest';
import { capitalizeChart, isKept, readKeepCase, sentenceCase, setKeepCase, styleText, typedAfter, unstyle, wasCapitalized, type CaseStyle } from './capitals';
import { emptyChart } from './ops';
import type { Arrow, Box, Chart } from './types';

const box = (id: string, text: string, extra: Partial<Box> = {}): Box => ({ id, text, style: {}, ...extra });
const arrow = (id: string, from: string, to: string, label: string, extra: Partial<Arrow> = {}): Arrow => ({
  id,
  from,
  to,
  kind: 'default',
  label,
  ...extra,
});

/** A chart with a small first letter in every place capitals apply, and in its notes. */
function smallChart(): Chart {
  const c = emptyChart('insulin chart');
  return {
    ...c,
    rows: [
      { id: 'r1', boxes: [box('n1', 'insulin resistance')] },
      { id: 'r2', boxes: [box('n2', 'glucose rises', { join: { label: 'joined here', kind: 'default' } })] },
    ],
    arrows: [
      arrow('e1', 'n1', 'n2', 'via receptors', {
        sideChart: {
          rows: [{ id: 's1', boxes: [box('b1', 'side box')] }],
          arrows: [arrow('f1', 'b1', 'b1', 'side label')],
        },
      }),
      arrow('e2', 'n1', 'n2', 'hidden label', { hidden: true }),
    ],
    sideBoxes: [{ ...box('x1', 'note box'), arrowId: 'e1', kind: 'default' }],
    textList: '- kept term\nanother term',
    terms: { 'insulin resistance': { meaning: 'cells respond less to insulin', other: ['insulin insensitivity'] } },
    categories: [{ id: 'c1', name: 'physiology', color: '#dbeafe' }],
    notes: 'insulin acts on cells.',
  };
}

describe('sentenceCase', () => {
  it.each([
    ['insulin resistance', 'Insulin resistance'],
    ['  insulin rises', '  Insulin rises'],
    ['édème', 'Édème'],
    ['x-ray', 'X-ray'],
  ])('capitalizes the first word of %j', (text, out) => {
    expect(sentenceCase(text, true)).toBe(out);
  });

  it('judges a first word only once it is finished', () => {
    expect(sentenceCase('insulin', false)).toBe('insulin');
    expect(sentenceCase('insulin ', false)).toBe('Insulin ');
    expect(sentenceCase('insulin', true)).toBe('Insulin');
  });

  it.each([
    'cAMP rises',
    'pH falls',
    'mRNA',
    'p53 gene',
    'mTORC1',
    'iNOS',
    'eNOS',
    'siRNA',
    'kDa',
    'α-cells',
    'β-blockers',
    'mg per dL',
    'e.g. insulin',
    '5-HT',
    '+ insulin',
    '(stimulate) insulin',
    '',
  ])('leaves %j as typed', (text) => {
    expect(sentenceCase(text, true)).toBe(text);
  });

  it('leaves a text kept as typed', () => {
    expect(sentenceCase('insulin resistance', true, new Set(['insulin resistance']))).toBe('insulin resistance');
  });
});

describe('capitalizeChart', () => {
  it('capitalizes every name in the chart but not the notes', () => {
    const c = capitalizeChart(smallChart(), true);
    expect(c.name).toBe('Insulin Chart');
    expect(c.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['Insulin Resistance'], ['Glucose Rises']]);
    expect(c.rows[1].boxes[0].join?.label).toBe('Joined Here');
    expect(c.arrows.map((a) => a.label)).toEqual(['Via Receptors', 'Hidden Label']);
    expect(c.arrows[0].sideChart!.rows[0].boxes[0].text).toBe('Side Box');
    expect(c.arrows[0].sideChart!.arrows[0].label).toBe('Side Label');
    expect(c.sideBoxes![0].text).toBe('Note Box');
    expect(c.textList).toBe('- Kept Term\nAnother Term');
    expect(c.terms).toEqual({ 'Insulin Resistance': { meaning: 'Cells respond less to insulin', other: ['Insulin Insensitivity'] } });
    expect(c.categories![0].name).toBe('Physiology');
    expect(c.notes).toBe('insulin acts on cells.');
  });

  it('gives every name a capital on its first word only in sentence case', () => {
    const c = capitalizeChart(smallChart(), true, undefined, 'sentence');
    expect(c.name).toBe('Insulin chart');
    expect(c.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['Insulin resistance'], ['Glucose rises']]);
    expect(c.arrows.map((a) => a.label)).toEqual(['Via receptors', 'Hidden label']);
    expect(c.terms).toEqual({ 'Insulin resistance': { meaning: 'Cells respond less to insulin', other: ['Insulin insensitivity'] } });
  });

  it('leaves a text whose key is kept as typed, wherever it stands', () => {
    const c = capitalizeChart({ ...smallChart(), keepCase: ['insulin resistance', 'via receptors'] }, true, undefined, 'sentence');
    expect(c.rows[0].boxes[0].text).toBe('insulin resistance');
    expect(c.arrows[0].label).toBe('via receptors');
    expect(Object.keys(c.terms!)).toEqual(['insulin resistance']);
    expect(c.rows[1].boxes[0].text).toBe('Glucose rises');
  });

  it('leaves a one-word box being typed until it is finished', () => {
    const c = { ...emptyChart('Chart'), rows: [{ id: 'r1', boxes: [box('n1', 'insulin')] }] };
    expect(capitalizeChart(c, false).rows[0].boxes[0].text).toBe('insulin');
    expect(capitalizeChart(c, true).rows[0].boxes[0].text).toBe('Insulin');
  });

  it('gives back the same chart when nothing changes', () => {
    const c = capitalizeChart(smallChart(), true);
    expect(capitalizeChart(c, true)).toBe(c);
    expect(capitalizeChart(c, false)).toBe(c);
  });
});

describe('wasCapitalized', () => {
  it('tells when the app put a capital on what was typed', () => {
    expect(wasCapitalized('insulin', 'Insulin', 'sentence')).toBe(true);
    expect(wasCapitalized('insulin rises', 'Insulin rises', 'sentence')).toBe(true);
    expect(wasCapitalized('insulin rises', 'Insulin Rises', 'title')).toBe(true);
    expect(wasCapitalized('insulin rises', 'INSULIN rises', 'title')).toBe(false);
    expect(wasCapitalized('Insulin', 'Insulin', 'sentence')).toBe(false);
    expect(wasCapitalized('insulin', 'insulin', 'sentence')).toBe(false);
    expect(wasCapitalized('insulin', 'Insuline', 'sentence')).toBe(false);
    expect(wasCapitalized('', '', 'title')).toBe(false);
  });

  it('tells it while the last word is still being typed', () => {
    expect(wasCapitalized('uptake Into muscle', 'Uptake into muscle', 'title')).toBe(true);
    expect(wasCapitalized('Insulin Receptor', 'Insulin Receptor', 'sentence')).toBe(false);
  });
});

describe('typedAfter', () => {
  it('keeps what was typed before, as typed, around the keys just pressed', () => {
    expect(typedAfter('Uptake ', 'uptake ', 'Uptake I')).toBe('uptake I');
    expect(typedAfter('Uptake into ', 'uptake Into ', 'Uptake into m')).toBe('uptake Into m');
    expect(typedAfter('Uptake into', 'uptake Into', 'Uptake int')).toBe('uptake Int');
    expect(typedAfter('Uptake Muscle', 'uptake muscle', 'Uptake x Muscle')).toBe('uptake x muscle');
  });

  it('takes the field as it is when what was typed is not the shown text in other capitals', () => {
    expect(typedAfter('Uptake', 'uptake', 'Glucose')).toBe('Glucose');
    expect(typedAfter('Uptake', 'upt', 'Uptakes')).toBe('Uptakes');
  });
});

describe('setKeepCase', () => {
  const twice = (): Chart =>
    capitalizeChart(
      {
        ...emptyChart('Chart'),
        rows: [
          { id: 'r1', boxes: [box('n1', 'insulin resistance')] },
          { id: 'r2', boxes: [box('n2', 'insulin  Resistance'), box('n3', 'glucose')] },
        ],
      },
      true,
      undefined,
      'sentence',
    );

  it('keeps every text with those words as typed, until asked to capitalize again', () => {
    const kept = setKeepCase(twice(), 'Insulin resistance', true);
    expect(kept.rows.flatMap((r) => r.boxes.map((b) => b.text))).toEqual(['insulin resistance', 'insulin  resistance', 'Glucose']);
    expect(kept.keepCase).toEqual(['insulin resistance']);
    expect(capitalizeChart(kept, true, undefined, 'sentence')).toBe(kept);
    expect(setKeepCase(kept, 'insulin resistance', true).keepCase).toEqual(['insulin resistance']);

    const again = setKeepCase(kept, 'insulin resistance', false);
    expect(again.keepCase).toBeUndefined();
    expect(capitalizeChart(again, true, undefined, 'sentence').rows[0].boxes[0].text).toBe('Insulin resistance');
  });

  it('leaves an acronym or a name with capitals inside as it is: only a capital the app could have made goes small', () => {
    const c: Chart = { ...emptyChart('Chart'), rows: [{ id: 'r1', boxes: [box('n1', 'ACTH'), box('n2', 'IL-6 release')] }] };
    const kept = setKeepCase(setKeepCase(c, 'ACTH', true), 'IL-6 release', true);
    expect(kept.rows[0].boxes.map((b) => b.text)).toEqual(['ACTH', 'IL-6 release']);
    expect(kept.keepCase).toEqual(['ACTH', 'IL-6 release']);
    expect(capitalizeChart(kept, true)).toBe(kept);
  });
});

describe('Title Case and sentence case', () => {
  const cases: [CaseStyle, string, string][] = [
    ['title', 'uptake into muscle and fat', 'Uptake into Muscle and Fat'],
    ['title', 'via SNS', 'Via SNS'],
    ['title', 'Uptake Into Muscle', 'Uptake into Muscle'],
    ['title', 'the liver', 'The Liver'],
    ['title', 'insulin-dependent uptake', 'Insulin-dependent Uptake'],
    ['title', 'glucose-6-phosphate', 'Glucose-6-phosphate'],
    ['title', 'pH falls', 'pH Falls'],
    ['title', 'cAMP rises', 'cAMP Rises'],
    ['title', '5 mg dose', '5 mg Dose'],
    ['title', 'ACTH release', 'ACTH Release'],
    ['title', 'IL-6 and TNF-α', 'IL-6 and TNF-α'],
    ['title', 'H₁ receptor', 'H₁ Receptor'],
    ['title', 'α-cells release glucagon', 'α-cells Release Glucagon'],
    ['title', 'vitamin A deficiency', 'Vitamin A Deficiency'],
    ['title', "cushing's disease", "Cushing's Disease"],
    ['title', 'Na+/K+ pump', 'Na+/K+ Pump'],
    ['title', '(via SNS) uptake', '(Via SNS) Uptake'],
    ['title', 'insulin\nrelease into blood', 'Insulin\nRelease into Blood'],
    ['title', 'AND gate', 'AND Gate'],
    ['title', 'insulin rises. the liver responds', 'Insulin Rises. The Liver Responds'],
    ['sentence', 'Insulin rises. The Liver responds', 'Insulin rises. The liver responds'],
    ['sentence', 'Uptake into Muscle and Fat', 'Uptake into muscle and fat'],
    ['sentence', 'Insulin Receptor', 'Insulin receptor'],
    ['sentence', 'Krebs Cycle', 'Krebs cycle'],
    ['sentence', 'Release Of ACTH', 'Release of ACTH'],
    ['sentence', 'Na Channel Opens', 'Na channel opens'],
    ['sentence', 'Uptake In Muscle', 'Uptake in muscle'],
    ['sentence', 'Vitamin A Deficiency', 'Vitamin A deficiency'],
    ['sentence', 'Insulin-Dependent Uptake', 'Insulin-dependent uptake'],
    ['sentence', 'pH Falls', 'pH falls'],
    ['sentence', "Cushing's Disease", "Cushing's disease"],
  ];
  for (const [style, input, output] of cases) {
    it(`${style}: ${JSON.stringify(input)} → ${JSON.stringify(output)}`, () => {
      expect(styleText(input, true, style)).toBe(output);
    });
  }

  it('takes the word after a number like (1) or 2) as the first word', () => {
    expect(styleText('(1) Check airway', true, 'sentence')).toBe('(1) Check airway');
    expect(styleText('(1) check airway', true, 'sentence')).toBe('(1) Check airway');
    expect(styleText('2) check the airway', true, 'title')).toBe('2) Check the Airway');
    expect(styleText('+ insulin', true, 'sentence')).toBe('+ insulin');
  });

  it('leaves the word being typed alone', () => {
    expect(styleText('uptake mus', false, 'title')).toBe('Uptake mus');
  });

  it('brings names, abbreviations and letters back unchanged after switching back and forth', () => {
    expect(styleText(styleText('Krebs Cycle Rate', true, 'sentence'), true, 'title')).toBe('Krebs Cycle Rate');
    expect(styleText(styleText('Vitamin A Deficiency', true, 'sentence'), true, 'title')).toBe('Vitamin A Deficiency');
  });

  it('takes back the capitals a style could have made', () => {
    expect(unstyle('Uptake into Muscle')).toBe('uptake into muscle');
    expect(unstyle('ACTH Release')).toBe('ACTH release');
    expect(unstyle('Krebs Cycle')).toBe('Krebs cycle');
  });

  it('styles a chart in Title Case by default, and a meaning only at its first letter, in either style', () => {
    const c: Chart = {
      ...emptyChart('Chart'),
      rows: [{ id: 'r1', boxes: [box('n1', 'uptake into muscle')] }],
      terms: { Insulin: { meaning: 'the hormone that lowers blood glucose' }, Insulin2: { meaning: 'Discovered by Banting and Best' } },
    };
    const title = capitalizeChart(c, true);
    expect(title.rows[0].boxes[0].text).toBe('Uptake into Muscle');
    expect(title.terms!.Insulin.meaning).toBe('The hormone that lowers blood glucose');
    const sentence = capitalizeChart(c, true, undefined, 'sentence');
    expect(sentence.terms!.Insulin.meaning).toBe('The hormone that lowers blood glucose');
    expect(sentence.terms!.Insulin2.meaning).toBe('Discovered by Banting and Best');
  });

  it('tells when Title Case changed what was typed', () => {
    expect(wasCapitalized('uptake into muscle', 'Uptake into Muscle', 'title')).toBe(true);
  });
});

describe('texts kept as typed', () => {
  const one = (text: string, keepCase?: string[]): Chart => ({ ...emptyChart('Chart'), rows: [{ id: 'r1', boxes: [box('n1', text)] }], ...(keepCase ? { keepCase } : {}) });
  const first = (c: Chart) => c.rows[0].boxes[0].text;

  it('keeps the form that was typed, in either style', () => {
    const kept = setKeepCase(one('Uptake into Muscle'), 'Uptake into Muscle', true, 'uptake Into muscle');
    expect(first(kept)).toBe('uptake Into muscle');
    for (const s of ['title', 'sentence'] as const) expect(first(capitalizeChart(kept, true, undefined, s))).toBe('uptake Into muscle');
  });

  it('keeps the text with the capitals a style gave it taken back, when no form is given', () => {
    expect(first(setKeepCase(one('Uptake into Muscle'), 'Uptake into Muscle', true))).toBe('uptake into muscle');
  });

  it('reads a kept entry saved before as a lowercase key', () => {
    expect(first(capitalizeChart(one('ACTH', ['acth']), true))).toBe('ACTH');
    expect(first(capitalizeChart(one('Cortisol', ['cortisol']), true))).toBe('cortisol');
  });

  it('keeps the spaces of the text being typed, taking the capitals from the kept form', () => {
    expect(first(capitalizeChart(one('Uptake Into Muscle ', ['uptake Into muscle']), false))).toBe('uptake Into muscle ');
  });

  it('reads the saved forms as written, the first of each key winning', () => {
    expect(readKeepCase(['Uptake Into muscle', 'uptake into muscle', 3])).toEqual(['Uptake Into muscle']);
  });

  it('keeps a kept text as typed when it is edited into another', () => {
    const before = one('uptake Into muscle', ['uptake Into muscle']);
    const after = capitalizeChart(one('uptake Into fat', ['uptake Into muscle']), true, before);
    expect(first(after)).toBe('uptake Into fat');
    expect(isKept(after, 'uptake Into fat')).toBe(true);
    expect(isKept(after, 'uptake Into muscle')).toBe(false);
  });

  it('puts a kept text that comes back with other capitals only back in its kept form', () => {
    const before = one('uptake Into muscle', ['uptake Into muscle']);
    const after = capitalizeChart(one('Uptake into Muscle', ['uptake Into muscle']), true, before);
    expect(first(after)).toBe('uptake Into muscle');
    expect(after.keepCase).toEqual(['uptake Into muscle']);
  });
});

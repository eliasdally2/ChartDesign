import { describe, expect, it } from 'vitest';
import { capitalizeChart, sentenceCase, setKeepCase, wasCapitalized } from './capitals';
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
    expect(c.name).toBe('Insulin chart');
    expect(c.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['Insulin resistance'], ['Glucose rises']]);
    expect(c.rows[1].boxes[0].join?.label).toBe('Joined here');
    expect(c.arrows.map((a) => a.label)).toEqual(['Via receptors', 'Hidden label']);
    expect(c.arrows[0].sideChart!.rows[0].boxes[0].text).toBe('Side box');
    expect(c.arrows[0].sideChart!.arrows[0].label).toBe('Side label');
    expect(c.sideBoxes![0].text).toBe('Note box');
    expect(c.textList).toBe('- Kept term\nAnother term');
    expect(c.terms).toEqual({ 'Insulin resistance': { meaning: 'Cells respond less to insulin', other: ['Insulin insensitivity'] } });
    expect(c.categories![0].name).toBe('Physiology');
    expect(c.notes).toBe('insulin acts on cells.');
  });

  it('leaves a text whose key is kept as typed, wherever it stands', () => {
    const c = capitalizeChart({ ...smallChart(), keepCase: ['insulin resistance', 'via receptors'] }, true);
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
    expect(wasCapitalized('insulin', 'Insulin')).toBe(true);
    expect(wasCapitalized('insulin rises', 'Insulin rises')).toBe(true);
    expect(wasCapitalized('Insulin', 'Insulin')).toBe(false);
    expect(wasCapitalized('insulin', 'insulin')).toBe(false);
    expect(wasCapitalized('insulin', 'Insuline')).toBe(false);
    expect(wasCapitalized('', '')).toBe(false);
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
    );

  it('keeps every text with those words as typed, until asked to capitalize again', () => {
    const kept = setKeepCase(twice(), 'Insulin resistance', true);
    expect(kept.rows.flatMap((r) => r.boxes.map((b) => b.text))).toEqual(['insulin resistance', 'insulin  Resistance', 'Glucose']);
    expect(kept.keepCase).toEqual(['insulin resistance']);
    expect(capitalizeChart(kept, true)).toBe(kept);
    expect(setKeepCase(kept, 'insulin resistance', true).keepCase).toEqual(['insulin resistance']);

    const again = setKeepCase(kept, 'insulin resistance', false);
    expect(again.keepCase).toBeUndefined();
    expect(capitalizeChart(again, true).rows[0].boxes[0].text).toBe('Insulin resistance');
  });

  it('leaves an acronym or a name with capitals inside as it is: only a capital the app could have made goes small', () => {
    const c: Chart = { ...emptyChart('Chart'), rows: [{ id: 'r1', boxes: [box('n1', 'ACTH'), box('n2', 'IL-6 release')] }] };
    const kept = setKeepCase(setKeepCase(c, 'ACTH', true), 'IL-6 release', true);
    expect(kept.rows[0].boxes.map((b) => b.text)).toEqual(['ACTH', 'IL-6 release']);
    expect(kept.keepCase).toEqual(['acth', 'il-6 release']);
    expect(capitalizeChart(kept, true)).toBe(kept);
  });
});

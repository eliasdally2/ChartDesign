import { describe, expect, it } from 'vitest';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import { emptyChart, sampleChart, updateBoxText } from '../model/ops';
import { setTermInfo, termList } from '../model/terms';
import type { Chart } from '../model/types';
import { applyPrepared, prepareSource } from './prepare';
import { CHECK_PROMPT, DRAFT_PROMPT } from './prompt';
import { CHECKS, GOOD_ANSWERS } from './samples';

const blank = (): Chart => {
  const c = emptyChart();
  return updateBoxText(c, c.rows[0].boxes[0].id, '');
};

describe('what Prepare reads', () => {
  it('reads the notes when there are some', () => {
    expect(prepareSource({ ...sampleChart(), notes: '  Stress raises cortisol.\n ' })).toEqual({ from: 'notes', text: 'Stress raises cortisol.' });
  });

  it('reads the list, written as lines, when there are no notes', () => {
    const src = prepareSource({ ...sampleChart(), notes: '   ' })!;
    const first = sampleChart().rows[0].boxes[0].text;
    expect(src.from).toBe('list');
    expect(src.text).toContain(first);
    expect(src.text).toContain('→');
  });

  it('has nothing to read in a new chart with no notes', () => {
    expect(prepareSource(blank())).toBeNull();
    expect(prepareSource(emptyChart())).toBeNull();
  });
});

describe('what Prepare leaves', () => {
  const old = (): Chart => {
    let c: Chart = { ...sampleChart(), name: 'Old chart', notes: 'Stress activates the hypothalamus.', textList: 'Zebra\nGiraffe' };
    c = { ...c, settings: { ...c.settings, maxTextWidth: 240 } };
    return setTermInfo(c, 'Zebra', { meaning: 'a striped horse' });
  };
  const made = () => applyPrepared(old(), { extraction: GOOD_ANSWERS.hpa, terms: CHECKS.hpa.terms });

  it('makes the list and the name from the answer', () => {
    const c = made();
    expect(c.name).toBe('Stress and cortisol');
    expect(c.rows.flatMap((r) => r.boxes.map((b) => b.text)).sort()).toEqual(GOOD_ANSWERS.hpa.boxes.map((b) => b.text).sort());
    expect(c.arrows).toHaveLength(GOOD_ANSWERS.hpa.connections.length);
  });

  it('takes out the old terms and puts in the answer’s, with what they stand for', () => {
    const c = made();
    const terms = termList(c);
    expect(terms.map((t) => t.text)).not.toContain('Zebra');
    expect(terms.map((t) => t.text)).not.toContain('Giraffe');
    expect(c.textList).toBeUndefined();
    expect(terms.find((t) => t.text === 'ACTH')?.meaning).toBe('adrenocorticotropic hormone');
    expect(terms.every((t) => t.used)).toBe(true);
  });

  it('keeps the notes and the chart’s settings', () => {
    const c = made();
    expect(c.notes).toBe('Stress activates the hypothalamus.');
    expect(c.settings.maxTextWidth).toBe(240);
  });
});

describe('the notes in a saved chart', () => {
  it('come back from the Mermaid file', () => {
    const notes = 'Histamine acts on H1 receptors.\n\nSecond paragraph: "quoted" %% not a comment';
    expect(fromMermaid(toMermaid({ ...sampleChart(), notes })).chart.notes).toBe(notes);
  });

  it('are left out when there are none', () => {
    expect(toMermaid({ ...sampleChart(), notes: '  ' })).not.toContain('"notes"');
    expect(fromMermaid(toMermaid(sampleChart())).chart.notes).toBeUndefined();
  });
});

describe('formatting in the prompts', () => {
  it('tells the draft and the check to write notation as it is printed', () => {
    for (const p of [DRAFT_PROMPT, CHECK_PROMPT]) {
      for (const example of ['H₁', 'CO₂', 'Ca²⁺', 'β']) expect(p).toContain(example);
      expect(p).toMatch(/subscript/i);
    }
  });
});

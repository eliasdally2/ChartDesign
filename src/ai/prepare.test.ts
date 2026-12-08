import { describe, expect, it } from 'vitest';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import { setKeepCase } from '../model/capitals';
import { chartToNL } from '../model/nl';
import { addCategory, emptyChart, sampleChart, setBoxCategory, updateBoxStyle, updateBoxText } from '../model/ops';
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
  it('reads the notes when there are some, with the chart they add to written as its lines', () => {
    expect(prepareSource({ ...sampleChart(), notes: '  Stress raises cortisol.\n ' })).toEqual({
      from: 'notes',
      text: 'Stress raises cortisol.',
      current: chartToNL(sampleChart()).nl.text,
    });
  });

  it('sends no current chart with notes on a new chart', () => {
    const src = prepareSource({ ...blank(), notes: 'Stress raises cortisol.' })!;
    expect(src.text).toBe('Stress raises cortisol.');
    expect(src.current).toBeUndefined();
  });

  it('reads the list, written as lines, when there are no notes', () => {
    const src = prepareSource({ ...sampleChart(), notes: '   ' })!;
    const first = sampleChart().rows[0].boxes[0].text;
    expect(src.from).toBe('list');
    expect(src.text).toContain(first);
    expect(src.text).toContain('→');
    expect(src.current).toBeUndefined();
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

  it('makes the list from the answer and keeps a name the chart already has', () => {
    const c = made();
    expect(c.name).toBe('Old chart');
    expect(c.rows.flatMap((r) => r.boxes.map((b) => b.text)).sort()).toEqual(GOOD_ANSWERS.hpa.boxes.map((b) => b.text).sort());
    expect(c.arrows).toHaveLength(GOOD_ANSWERS.hpa.connections.length);
  });

  it('keeps the old terms and adds what the answer’s stand for', () => {
    const c = made();
    const terms = termList(c);
    expect(c.textList!.startsWith('Zebra\nGiraffe\n')).toBe(true);
    expect(terms.find((t) => t.text === 'Zebra')?.meaning).toBe('a striped horse');
    expect(terms.find((t) => t.text === 'ACTH')?.meaning).toBe('adrenocorticotropic hormone');
  });

  it('keeps the old chart’s texts the answer left out as terms', () => {
    const c = made();
    const now = new Set(c.rows.flatMap((r) => r.boxes.map((b) => b.text.toLowerCase())));
    const gone = sampleChart().rows.flatMap((r) => r.boxes.map((b) => b.text)).filter((t) => t && !now.has(t.toLowerCase()));
    expect(gone.length).toBeGreaterThan(0);
    const listed = new Set(termList(c).map((t) => t.text.toLowerCase()));
    for (const t of gone) expect(listed.has(t.toLowerCase())).toBe(true);
  });

  it('keeps the notes and the chart’s settings', () => {
    const c = made();
    expect(c.notes).toBe('Stress activates the hypothalamus.');
    expect(c.settings.maxTextWidth).toBe(240);
  });
});

describe('what asking with notes keeps of the chart', () => {
  /** The user's chart: Cortisol bold, in Hormones and kept as typed, with terms of their own. */
  const mine = (): Chart => {
    let c = blank();
    const id = c.rows[0].boxes[0].id;
    c = updateBoxStyle(updateBoxText(c, id, 'Cortisol'), id, { bold: true });
    const cat = addCategory(c, 'Hormones');
    c = setKeepCase(setBoxCategory(cat.chart, id, cat.id), 'Cortisol', true);
    c = setTermInfo(setTermInfo({ ...c, name: 'My axis', textList: 'Zebra\nCortisol', notes: 'Stress raises cortisol.' }, 'Zebra', { meaning: 'a striped horse' }), 'Cortisol', {
      meaning: 'the stress hormone',
    });
    return c;
  };
  const made = () => applyPrepared(mine(), { extraction: GOOD_ANSWERS.hpa, terms: CHECKS.hpa.terms });

  it('takes the answer’s boxes and arrows', () => {
    const c = made();
    expect(c.rows.flatMap((r) => r.boxes.map((b) => b.text)).sort()).toEqual(GOOD_ANSWERS.hpa.boxes.map((b) => b.text).sort());
    expect(c.arrows).toHaveLength(GOOD_ANSWERS.hpa.connections.length);
  });

  it('keeps the typed list of terms, their meanings and the texts kept as typed', () => {
    const c = made();
    expect(c.textList).toBe('Zebra\nCortisol');
    expect(termList(c).find((t) => t.text === 'Zebra')?.meaning).toBe('a striped horse');
    expect(termList(c).find((t) => t.text === 'Cortisol')?.meaning).toBe('the stress hormone');
    expect(termList(c).find((t) => t.text === 'ACTH')?.meaning).toBe('adrenocorticotropic hormone');
    expect(c.keepCase).toEqual(mine().keepCase);
  });

  it('gives a box with the same text as before its look and its category', () => {
    const c = made();
    const box = c.rows.flatMap((r) => r.boxes).find((b) => b.text === 'Cortisol')!;
    expect(box.style.bold).toBe(true);
    expect(box.category).toBe(mine().categories![0].id);
    expect(c.categories).toEqual(mine().categories);
  });

  it('keeps the chart’s name, and names a new chart from the answer', () => {
    expect(made().name).toBe('My axis');
    expect(applyPrepared({ ...blank(), notes: 'Stress raises cortisol.' }, { extraction: GOOD_ANSWERS.hpa, terms: CHECKS.hpa.terms }).name).toBe('Stress and cortisol');
  });
});

describe('the current chart in the prompts', () => {
  it('tells the draft and the check to keep its boxes and arrows', () => {
    for (const p of [DRAFT_PROMPT, CHECK_PROMPT]) {
      expect(p).toContain('<current_chart>');
      expect(p).toMatch(/keep every box and every arrow/i);
    }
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

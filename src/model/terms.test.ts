import { describe, expect, it } from 'vitest';
import { capitalizeChart } from './capitals';
import { buildFromNL } from './nl';
import { addSideBox, applyArrowLook, emptyChart, sampleChart, updateBoxText, updateTextList } from './ops';
import {
  addTerms,
  deleteTerm,
  duplicateTexts,
  joinSameText,
  mergeTermInfo,
  nearTerm,
  readTerms,
  renameTerm,
  setTermInfo,
  finishRename,
  setTermText,
  suggestTerms,
  termList,
  termRefs,
  termsBesides,
  type TermEntry,
} from './terms';
import type { Arrow, Chart } from './types';

const texts = (c: Chart) => termList(c).map((t) => t.text);
const boxTexts = (c: Chart) => c.rows.flatMap((r) => r.boxes.map((b) => b.text));
const fromLines = (text: string) => buildFromNL(text, {}, emptyChart()).chart!;
/** An arrow as "cause → effect", by box text. */
const pairOf = (c: Chart, a: Arrow) => {
  const t = new Map(c.rows.flatMap((r) => r.boxes).map((b) => [b.id, b.text]));
  return a.up ? `${t.get(a.to)} → ${t.get(a.from)}` : `${t.get(a.from)} → ${t.get(a.to)}`;
};
const pairsOf = (c: Chart) => c.arrows.map((a) => pairOf(c, a)).sort();

describe('termList', () => {
  it('lists every box text and arrow label once, in reading order, as used', () => {
    const list = termList(sampleChart());
    expect(list.map((t) => t.text)).toEqual([
      'High blood glucose',
      'Pancreatic β-cells release insulin',
      'Glucose uptake into muscle and fat',
      'Hepatic glucose output',
      'Blood glucose falls',
      'GLUT4 translocation',
      'gluconeogenesis',
    ]);
    expect(list.every((t) => t.used && t.source === 'chart')).toBe(true);
    expect(list[0]).toMatchObject({ key: 'high blood glucose', meaning: '', other: [] });
  });

  it('adds text-list items and terms with a meaning that the chart does not use, without repeats', () => {
    let c = updateTextList(sampleChart(), '- Glucagon\nhigh  blood glucose\n\n2. Insulin');
    c = setTermInfo(c, 'GLUT4', { meaning: 'glucose transporter type 4' });
    const list = termList(c);
    expect(list.slice(7).map((t) => [t.text, t.used, t.source])).toEqual([
      ['Glucagon', false, 'list'],
      ['Insulin', false, 'list'],
      ['GLUT4', false, 'info'],
    ]);
    expect(list.find((t) => t.text === 'GLUT4')!.meaning).toBe('glucose transporter type 4');
  });

  it('skips empty boxes', () => {
    const c = updateBoxText(sampleChart(), 'n5', '  ');
    expect(texts(c)).not.toContain('');
  });
});

describe('meanings', () => {
  it('sets, matches by key and clears a term’s meaning and other names', () => {
    let c = setTermInfo(sampleChart(), 'high blood glucose', { meaning: 'hyperglycaemia', other: ['raised glucose', ' ', 'raised glucose'] });
    const e = termList(c).find((t) => t.text === 'High blood glucose')!;
    expect(e.meaning).toBe('hyperglycaemia');
    expect(e.other).toEqual(['raised glucose']);
    c = setTermInfo(c, 'High blood glucose', { meaning: '', other: [] });
    expect(c.terms ?? {}).toEqual({});
  });

  it('fills meanings from an answer only where empty, and only for terms the chart uses', () => {
    let c = setTermInfo(sampleChart(), 'gluconeogenesis', { meaning: 'my own words' });
    c = mergeTermInfo(c, [
      { term: 'gluconeogenesis', stands_for: 'making new glucose', other_names: [] },
      { term: 'GLUT4 translocation', stands_for: 'glucose transporter 4 moving to the membrane', other_names: ['GLUT4 insertion'] },
      { term: 'Glucagon', stands_for: 'a hormone', other_names: [] },
      { term: 'Hepatic glucose output', stands_for: 'Hepatic glucose output', other_names: [] },
    ]);
    const byText = new Map(termList(c).map((t) => [t.text, t]));
    expect(byText.get('gluconeogenesis')!.meaning).toBe('my own words');
    expect(byText.get('GLUT4 translocation')).toMatchObject({ meaning: 'glucose transporter 4 moving to the membrane', other: ['GLUT4 insertion'] });
    expect(byText.has('Glucagon')).toBe(false);
    expect(byText.get('Hepatic glucose output')!.meaning).toBe('');
  });

  it('reads saved meanings, dropping what is not in the expected shape', () => {
    expect(readTerms({ ACTH: { meaning: 'x', other: ['a', 3] }, bad: 5, empty: {} })).toEqual({ ACTH: { meaning: 'x', other: ['a'] } });
    expect(readTerms('nope')).toBeUndefined();
    expect(readTerms({})).toBeUndefined();
  });
});

describe('setTermText: a name typed in Terms writes through', () => {
  it('changes only the places captured when typing began, even through another term', () => {
    const c = fromLines('Stress → Cortiso\nStress → Cortisol');
    const refs = termRefs(c, 'Cortiso');
    expect(refs).toHaveLength(1);
    const c1 = setTermText(c, refs, 'Cortisol');
    expect(boxTexts(c1).filter((t) => t === 'Cortisol')).toHaveLength(2);
    const c2 = setTermText(c1, refs, 'Cortisolx');
    expect(boxTexts(c2)).toContain('Cortisolx');
    expect(boxTexts(c2)).toContain('Cortisol');
  });

  it('finishing a typed name that needs nothing more leaves the chart as it is (no empty undo step)', () => {
    const c = fromLines('Stress → Cortisol');
    const typed = setTermText(c, termRefs(c, 'Cortisol'), 'Cortisol level');
    expect(finishRename(typed, 'Cortisol', 'Cortisol level')).toBe(typed);
  });

  it('finds the term in boxes, labels, label boxes and the text list', () => {
    let c = updateTextList(fromLines('A → (label: insulin) B\nB → insulin'), '- insulin');
    const ab = c.arrows.find((a) => a.label === 'insulin')!;
    c = addSideBox(c, ab.id, 'Insulin').chart;
    const refs = termRefs(c, 'INSULIN');
    expect(refs.map((r) => Object.keys(r)[0]).sort()).toEqual(['arrow', 'box', 'line', 'side']);
    const out = setTermText(c, refs, 'insulin dose');
    expect(termList(out).map((t) => t.text)).not.toContain('insulin');
    expect(out.textList).toBe('- insulin dose');
  });
});

describe('renameTerm', () => {
  it('renameTerm carries keepCase to the new name', () => {
    const c = { ...fromLines('Stress → insulin resistance'), keepCase: ['insulin resistance'] };
    expect(renameTerm(c, 'insulin resistance', 'insulin sensitivity').keepCase).toEqual(['insulin sensitivity']);
  });

  it('keeps the new name of a kept term as typed', () => {
    const c = { ...fromLines('Stress → uptake Into muscle'), keepCase: ['uptake Into muscle'] };
    const out = renameTerm(c, 'uptake Into muscle', 'uptake Into fat');
    expect(out.keepCase).toEqual(['uptake Into fat']);
    expect(boxTexts(capitalizeChart(out, true, c))).toContain('uptake Into fat');
  });

  it('renames a box, its text-list line and its meaning; the lines are left to follow', () => {
    let c = updateTextList(sampleChart(), 'Hepatic glucose output\nGlucagon');
    c = setTermInfo(c, 'Hepatic glucose output', { meaning: 'glucose the liver releases' });
    const nlBefore = c.nl;
    c = renameTerm(c, 'hepatic glucose output', 'Liver glucose output');
    expect(boxTexts(c)).toContain('Liver glucose output');
    expect(boxTexts(c)).not.toContain('Hepatic glucose output');
    expect(c.textList).toBe('Liver glucose output\nGlucagon');
    expect(termList(c).find((t) => t.text === 'Liver glucose output')!.meaning).toBe('glucose the liver releases');
    expect(c.nl).toBe(nlBefore);
  });

  it('renames arrow labels with the same words', () => {
    const c = renameTerm(sampleChart(), 'GLUT4 translocation', 'GLUT4');
    expect(c.arrows.map((a) => a.label)).toContain('GLUT4');
    expect(c.arrows.map((a) => a.label)).not.toContain('GLUT4 translocation');
  });

  it('joins boxes when renamed onto another term, keeping every arrow', () => {
    const c = renameTerm(sampleChart(), 'Blood glucose falls', 'High blood glucose');
    expect(boxTexts(c).filter((t) => t === 'High blood glucose')).toHaveLength(1);
    expect(c.arrows).toHaveLength(5);
    expect(c.arrows.filter((a) => a.up)).toHaveLength(2);
  });

  it('does nothing for an empty new name', () => {
    const c = sampleChart();
    expect(renameTerm(c, 'Blood glucose falls', '  ')).toBe(c);
  });

  it('keeps an arrow between two boxes the join would leave in one row', () => {
    // Rows [A] [X, B] [Y]: joining Y into X must not keep X beside B.
    const c = renameTerm(fromLines('A → X\nA → B\nB → Y'), 'Y', 'X');
    expect(pairsOf(c)).toEqual(['A → B', 'A → X', 'B → X']);
  });

  it('keeps label boxes and line styles on the arrows of the box joined in', () => {
    let c = fromLines('A → X\nB → Y\nY → C');
    const yc = c.arrows.find((a) => pairOf(c, a) === 'Y → C')!;
    c = addSideBox(c, yc.id, 'Note').chart;
    c = applyArrowLook(c, yc.id, 'default', { dash: 'dashed' });
    c = renameTerm(c, 'Y', 'X');
    const xc = c.arrows.find((a) => pairOf(c, a) === 'X → C')!;
    expect(xc.id).toBe(yc.id);
    expect(xc.line).toEqual({ dash: 'dashed' });
    expect((c.sideBoxes ?? []).map((s) => [s.text, s.arrowId])).toEqual([['Note', yc.id]]);
  });
});

describe('same text in two boxes', () => {
  const twice = () => updateBoxText(sampleChart(), 'n4', 'glucose uptake into muscle and fat');

  it('finds texts used by more than one box', () => {
    expect(duplicateTexts(twice())).toEqual([{ key: 'glucose uptake into muscle and fat', text: 'Glucose uptake into muscle and fat', count: 2 }]);
    expect(duplicateTexts(sampleChart())).toEqual([]);
  });

  it('joins them into one box, keeping the arrows in and out', () => {
    const c = joinSameText(twice());
    expect(boxTexts(c).filter((t) => t.toLowerCase() === 'glucose uptake into muscle and fat')).toHaveLength(1);
    expect(duplicateTexts(c)).toEqual([]);
    const text = new Map(c.rows.flatMap((r) => r.boxes).map((b) => [b.id, b.text]));
    const pairs = c.arrows.map((a) => `${text.get(a.from)} → ${text.get(a.to)}`);
    expect(pairs).toContain('Pancreatic β-cells release insulin → Glucose uptake into muscle and fat');
    expect(pairs).toContain('Glucose uptake into muscle and fat → Blood glucose falls');
  });
});

describe('deleteTerm', () => {
  it('removes an unused term from the list and its meaning, and leaves used ones', () => {
    let c = updateTextList(sampleChart(), 'Glucagon\nInsulin');
    c = setTermInfo(c, 'Glucagon', { meaning: 'raises glucose' });
    c = deleteTerm(c, 'glucagon');
    expect(c.textList).toBe('Insulin');
    expect(c.terms ?? {}).toEqual({});
    expect(deleteTerm(c, 'High blood glucose')).toBe(c);
  });
});

describe('addTerms', () => {
  it('adds pasted lines as new terms, bullets left out, once each, skipping terms already there', () => {
    let c = updateTextList(sampleChart(), 'Glucagon');
    c = addTerms(c, '- Insulin\n• glucagon\n\n2) GLUT4\nInsulin\nhigh blood glucose\n');
    expect(c.textList).toBe('Glucagon\nInsulin\nGLUT4');
    expect(addTerms(c, ' \n- ')).toBe(c);
    expect(addTerms(sampleChart(), 'Amylin').textList).toBe('Amylin');
  });
});

const entry = (text: string, meaning = '', other: string[] = [], used = true): TermEntry => ({
  text,
  key: text.toLowerCase().replace(/\s+/g, ' ').trim(),
  meaning,
  other,
  used,
  source: used ? 'chart' : 'list',
});

describe('suggestTerms', () => {
  const terms = [
    entry('Cortisol release'),
    entry('ACTH', 'adrenocorticotropic hormone'),
    entry('Cortisol', '', [], false),
    entry('High blood glucose'),
    entry('Corticotropin-releasing hormone', '', ['CRH']),
    entry('Stress'),
  ];
  const texts = (typed: string, limit?: number) => suggestTerms(typed, terms, limit).map((t) => t.text);

  it('offers terms with a word starting with what is typed, any case, used ones first', () => {
    expect(texts('cort')).toEqual(['Cortisol release', 'Corticotropin-releasing hormone', 'Cortisol']);
    expect(texts('BLOOD')).toEqual(['High blood glucose']);
    expect(texts('releasing')).toEqual(['Corticotropin-releasing hormone']);
  });

  it('puts terms that start with what is typed before those with it inside', () => {
    const list = [entry('High blood glucose'), entry('Glucose uptake'), entry('gluconeogenesis', '', [], false)];
    expect(suggestTerms('gluc', list).map((t) => t.text)).toEqual(['Glucose uptake', 'gluconeogenesis', 'High blood glucose']);
  });

  it('also finds a term by what it stands for or another name', () => {
    expect(texts('adreno')).toEqual(['ACTH']);
    expect(texts('crh')).toEqual(['Corticotropin-releasing hormone']);
  });

  it('leaves out an exact match, offers nothing for nothing typed, and keeps to the limit', () => {
    expect(texts('stress')).toEqual([]);
    expect(texts('  ')).toEqual([]);
    expect(texts('c', 2)).toHaveLength(2);
  });
});

describe('nearTerm', () => {
  const near = (typed: string, ...terms: TermEntry[]) => {
    const n = nearTerm(typed, terms);
    return n && [n.term.text, n.why];
  };

  it('finds a term by its meaning or another name', () => {
    expect(near('adrenocorticotropic hormone', entry('ACTH', 'adrenocorticotropic hormone'))).toEqual(['ACTH', 'meaning']);
    expect(near('Corticotropin', entry('ACTH', '', ['corticotropin']))).toEqual(['ACTH', 'other']);
  });

  it('finds the same term written with other capitals, punctuation, hyphens or a plural s', () => {
    expect(near('Cortisol.', entry('Cortisol'))).toEqual(['Cortisol', 'form']);
    expect(near('beta cells', entry('Beta-cells'))).toEqual(['Beta-cells', 'form']);
    expect(near('Glucocorticoid receptors', entry('Glucocorticoid receptor'))).toEqual(['Glucocorticoid receptor', 'form']);
  });

  it('finds a likely typo of a long enough term', () => {
    expect(near('Cortisl', entry('Cortisol'))).toEqual(['Cortisol', 'typo']);
    expect(near('Hypothalmaus', entry('Hypothalamus'))).toEqual(['Hypothalamus', 'typo']);
    expect(near('Renn', entry('Renin'))).toBeNull();
  });

  it('never matches things told apart by a number, a Roman numeral or a Greek letter', () => {
    expect(near('Angiotensin I', entry('Angiotensin II'))).toBeNull();
    expect(near('H1 receptor', entry('H2 receptor'))).toBeNull();
    expect(near('IL-1', entry('IL-6'))).toBeNull();
    expect(near('α-cells', entry('β-cells'))).toBeNull();
    expect(near('Vitamin D', entry('Vitamin E'))).toBeNull();
  });

  it('never matches words with opposite beginnings, or more than one word off', () => {
    expect(near('Hypertension', entry('Hypotension'))).toBeNull();
    expect(near('Depolarisation', entry('Repolarisation'))).toBeNull();
    expect(near('Intracellular fluid', entry('Intercellular fluid'))).toBeNull();
    expect(near('Increased cortisol', entry('Decreased cortisol'))).toBeNull();
    expect(near('Cortisl relase', entry('Cortisol release'))).toBeNull();
    expect(near('Cortisl release', entry('Cortisol release'))).toEqual(['Cortisol release', 'typo']);
  });

  it('never matches names told apart by an up or down arrow, a sign or a charge', () => {
    expect(near('↓ Cortisol', entry('↑ Cortisol'))).toBeNull();
    expect(near('Cortisol ↓', entry('Cortisol ↑'))).toBeNull();
    expect(near('pH ↑', entry('pH ↓'))).toBeNull();
    expect(near('↑ Cortisol', entry('Cortisol'))).toBeNull();
    expect(near('⊖ Insulin', entry('⊕ Insulin'))).toBeNull();
    expect(near('Na+', entry('Na'))).toBeNull();
    expect(near('HCO3-', entry('HCO3'))).toBeNull();
    expect(near('Ca²⁺', entry('Ca²'))).toBeNull();
    // The same mark on both still finds a typo or another form.
    expect(near('↑ Cortisl', entry('↑ Cortisol'))).toEqual(['↑ Cortisol', 'typo']);
    expect(near('Na+ ions', entry('Na+ ion'))).toEqual(['Na+ ion', 'form']);
  });

  it('never matches a word and the same word with a negating a- or an- in front', () => {
    expect(near('Asystole', entry('Systole'))).toBeNull();
    expect(near('Atypical', entry('Typical'))).toBeNull();
    expect(near('Aseptic', entry('Septic'))).toBeNull();
    expect(near('Symptomatic', entry('Asymptomatic'))).toBeNull();
    expect(near('Anuria', entry('Uria'))).toBeNull();
  });

  it('never matches one name inside another, an exact term, or a term still being typed', () => {
    expect(near('High blood glucose', entry('Blood glucose'))).toBeNull();
    expect(near('Blood glucose', entry('High blood glucose'))).toBeNull();
    expect(near('cortisol', entry('Cortisol'), entry('Cortisl'))).toBeNull();
    expect(near('Cortiso', entry('Cortisol'))).toBeNull();
  });
});

describe('termsBesides', () => {
  it('leaves out the text being typed when nothing else uses it', () => {
    const c = updateBoxText(sampleChart(), 'n5', 'Cortisl');
    expect(termsBesides(c, 'Cortisl').map((t) => t.text)).not.toContain('Cortisl');
    expect(termsBesides(c, 'Cortisl').map((t) => t.text)).toContain('High blood glucose');
  });

  it('keeps it when another box uses it, or it is in the list or has a meaning', () => {
    const twice = updateBoxText(sampleChart(), 'n4', 'glucose uptake into muscle and fat');
    expect(termsBesides(twice, 'Glucose uptake into muscle and fat').map((t) => t.key)).toContain('glucose uptake into muscle and fat');
    const listed = updateTextList(updateBoxText(sampleChart(), 'n5', 'Cortisol'), 'Cortisol');
    expect(termsBesides(listed, 'Cortisol').map((t) => t.text)).toContain('Cortisol');
  });
});

describe('hidden arrows', () => {
  it('leaves the label of a hidden arrow out of the terms', () => {
    const c = sampleChart();
    expect(texts(c)).toContain('GLUT4 translocation');
    const h = { ...c, arrows: c.arrows.map((a) => (a.id === 'e2' ? { ...a, hidden: true as const } : a)) };
    expect(texts(h)).not.toContain('GLUT4 translocation');
  });
});

import { describe, expect, it } from 'vitest';
import { buildFromNL, nlInSync } from './nl';
import { addCategory, addSideBox, emptyChart, sampleChart, updateBoxText } from './ops';
import { addSideChart, sideChartView, withSideChartView } from './sideChart';
import { setTermInfo } from './terms';
import type { Chart } from './types';
import { checkChart, checkText, fixAll, fixIssues, knownWord, nearMedical, skipKey, textItems, type TextKind } from './writing';

/** The text with every fix found applied (one pass, as the check offers them). */
function fixed(text: string, kind: TextKind = 'box'): string {
  let c: Chart = updateBoxText(emptyChart(), 'n1', text);
  if (kind === 'label') c = { ...c, rows: [...c.rows, { id: 'r2', boxes: [{ id: 'n2', text: 'B', style: {} }] }], arrows: [{ id: 'e1', from: 'n1', to: 'n2', kind: 'default', label: text }] };
  c = fixAll(c);
  return kind === 'label' ? c.arrows[0].label : c.rows[0].boxes[0].text;
}
const rules = (text: string, kind: TextKind = 'box') => checkText(text, kind).map((f) => f.rule);

describe('writing check: finds and fixes', () => {
  it('a missing first capital in boxes, not in labels', () => {
    expect(fixed('insulin release')).toBe('Insulin release');
    expect(fixed('leads to', 'label')).toBe('leads to');
  });

  it('a small letter after the end of a sentence, but not after abbreviations', () => {
    expect(fixed('Glucose rises. insulin follows')).toBe('Glucose rises. Insulin follows');
    expect(rules('Hormones e.g. insulin')).toEqual([]);
    expect(rules('Smith et al. found')).toEqual([]);
  });

  it('a lone “i”, as dictation writes it', () => {
    expect(fixed('When i eat', 'label')).toBe('When I eat');
    expect(fixed("Type i diabetes")).toBe('Type I diabetes');
    expect(rules('i.e. glucose', 'label')).toEqual([]);
    expect(rules('(i) first', 'label')).toEqual([]);
  });

  it('stray capitals in a known word', () => {
    expect(fixed('HEart rate')).toBe('Heart rate');
    expect(fixed('the hEART', 'label')).toBe('the heart');
  });

  it('spacing', () => {
    expect(fixed('  Insulin   release ')).toBe('Insulin release');
    expect(fixed('Glucose , insulin')).toBe('Glucose, insulin');
    expect(fixed('Glucose,insulin')).toBe('Glucose, insulin');
    expect(fixed('Uptake ( muscle)')).toBe('Uptake (muscle)');
    expect(fixed('Rises.Insulin follows')).toBe('Rises. Insulin follows');
  });

  it('repeated words and doubled punctuation', () => {
    expect(fixed('Release of the the hormone')).toBe('Release of the hormone');
    expect(fixed('Glucose,, insulin')).toBe('Glucose, insulin');
    expect(rules('Wait...')).toEqual([]);
  });

  it('symbols typed with keys, and formulas', () => {
    expect(fixed('Glucose -> insulin')).toBe('Glucose → insulin');
    expect(fixed('Na <-> K')).toBe('Na ↔ K');
    expect(fixed('pH >= 7.4 and <= 7.45', 'label')).toBe('pH ≥ 7.4 and ≤ 7.45');
    expect(fixed('Dose 5 +/- 1 ug', 'label')).toBe('Dose 5 ± 1 µg');
    expect(fixed('Rising CO2 and falling O2')).toBe('Rising CO₂ and falling O₂');
    expect(fixed('^ BP', 'label')).toBe('↑ BP');
  });

  it('brackets left open or never opened', () => {
    expect(fixed('Insulin (from beta cells')).toBe('Insulin (from beta cells)');
    expect(fixed('Insulin) release')).toBe('Insulin release');
    expect(rules('Insulin (beta cells)')).toEqual([]);
  });

  it('a full stop at the end, as dictation adds', () => {
    expect(fixed('Insulin release.')).toBe('Insulin release');
    expect(rules('Two sentences. Like this.')).toEqual([]);
    expect(rules('Hormones etc.')).toEqual([]);
  });

  it('one fix for a misspelt word that also wants a capital', () => {
    const f = checkText('teh liver', 'box');
    expect(f.map((x) => [x.rule, x.fix])).toEqual([['spelling', 'The']]);
  });

  it('common and medical misspellings, keeping capitals', () => {
    expect(fixed('Teh hypothalmus')).toBe('The hypothalamus');
    expect(fixed('Pituatary gland')).toBe('Pituitary gland');
    expect(fixed('Seratonin release')).toBe('Serotonin release');
    expect(fixed('Increased aldosteron', 'label')).toBe('Increased aldosterone');
    expect(fixed('GLUCOZE')).toBe('GLUCOSE');
    expect(fixed('Myocardial infraction')).toBe('Myocardial infarction');
  });
});

describe('writing check: leaves correct text alone', () => {
  const fine = [
    'cAMP rises',
    'mRNA translation',
    'pH falls',
    'iNOS activity',
    'Na+/K+ ATPase',
    'Ca2+ influx',
    'HbA1c',
    'IgG antibodies',
    'β-cells release insulin',
    'p53 activation',
    'Secreted by the adrenal cortex',
    'Hormones bind receptors',
    'Haemoglobin and oestrogen',
    'Hypoxaemia',
    'Corticotrophin',
    'Opsonisation',
    'Phosphorylated proteins',
    'GLUT4 translocation',
    'ACTH',
    'Glucose uptake',
    'Vitamin B12',
    'Na,K',
    'eGFR falls',
    '5 mg/kg',
    'Increased sympathetic outflow',
    'Lower blood pressure',
    'Neuroendocrine cells',
    'Hepatocellular damage',
  ];
  for (const t of fine) it(t, () => expect(checkText(t, 'box')).toEqual([]));

  it('knows endings of listed words', () => {
    expect(knownWord('stimulated')).toBe(true);
    expect(knownWord('kinases')).toBe(true);
    expect(knownWord('arteries')).toBe(true);
    expect(nearMedical('secreted')).toBeNull();
    expect(nearMedical('hypothalmus')).toBe('hypothalamus');
  });
});

describe('writing check on a chart', () => {
  it('covers boxes, labels, joined lines, label boxes, categories, title and added terms', () => {
    let c = sampleChart();
    c = { ...c, name: 'insulin chart', textList: 'Glucose\nteh liver' };
    c = addSideBox(c, c.arrows[0].id, 'note.').chart;
    c = addCategory(c, 'metabolism').chart;
    const places = new Set(textItems(c).map((i) => i.where.type));
    expect([...places].sort()).toEqual(['arrow', 'box', 'category', 'list', 'title']);
    const found = checkChart(c);
    expect(found.some((i) => i.item.place === 'Chart title' && i.rule === 'capital')).toBe(true);
    expect(found.some((i) => i.item.place === 'Label box' && i.rule === 'stop')).toBe(true);
    expect(found.some((i) => i.item.place === 'Category name' && i.rule === 'capital')).toBe(true);
    expect(found.some((i) => i.item.place === 'Terms tab' && i.rule === 'spelling')).toBe(true);
    const done = fixAll(c);
    expect(checkChart(done)).toEqual([]);
    expect(done.name).toBe('Insulin chart');
    expect(done.textList).toBe('Glucose\nthe liver');
  });

  it('fixes only the issue tapped, and only while its text is unchanged', () => {
    let c = updateBoxText(emptyChart(), 'n1', 'teh hypothalmus');
    const issues = checkChart(c);
    const spelling = issues.filter((i) => i.rule === 'spelling');
    expect(spelling).toHaveLength(2);
    c = fixIssues(c, [spelling[1]]);
    expect(c.rows[0].boxes[0].text).toBe('teh hypothalamus');
    // Stale: the text changed since the issue was found.
    expect(fixIssues(c, [spelling[0]])).toBe(c);
  });

  it('leaves out what was ignored', () => {
    const c = updateBoxText(emptyChart(), 'n1', 'Glucose -> CO2');
    const all = checkChart(c);
    const ignored = new Set([all.find((i) => i.fix === 'CO₂')!.ignore]);
    expect(checkChart(c, ignored).map((i) => i.fix)).toEqual(['→']);
    expect(fixAll(c, ignored).rows[0].boxes[0].text).toBe('Glucose → CO2');
  });

  it('keeps ignoring a spacing issue after other fixes change the text', () => {
    const c = updateBoxText(emptyChart(), 'n1', 'adrenal  cortex');
    const ignored = new Set([checkChart(c).find((i) => i.rule === 'spacing')!.ignore]);
    const done = fixAll(c, ignored);
    expect(done.rows[0].boxes[0].text).toBe('Adrenal  cortex');
    expect(checkChart(done, ignored)).toEqual([]);
  });

  it('keeps the natural language lines in step', () => {
    const c = buildFromNL('teh hypothalmus → (stimulate) pituatary\npituatary → (label: secreats acth) adrenal', {}, emptyChart()).chart!;
    expect(nlInSync(c)).toBe(true);
    const done = fixAll(c);
    expect(done.rows.flatMap((r) => r.boxes.map((b) => b.text))).toEqual(['The hypothalamus', 'Pituitary', 'Adrenal']);
    expect(nlInSync(done)).toBe(true);
    expect(done.nl!.text).toContain('The hypothalamus → (stimulate) Pituitary');
    // Building again from the lines gives the same chart.
    const again = buildFromNL(done.nl!.text, done.nl!, done).chart!;
    expect(again.rows.flatMap((r) => r.boxes.map((b) => b.text))).toEqual(['The hypothalamus', 'Pituitary', 'Adrenal']);
  });
});

describe('writing check and capitals', () => {
  it('leaves a text kept as typed', () => {
    const c = emptyChart('Chart');
    const kept: Chart = { ...updateBoxText(c, c.rows[0].boxes[0].id, 'insulin resistance'), keepCase: ['insulin resistance'] };
    expect(checkChart(kept).filter((i) => i.rule === 'capital')).toEqual([]);
    const { keepCase: _k, ...plain } = kept;
    expect(checkChart(plain).filter((i) => i.rule === 'capital').length).toBe(1);
  });

  it('leaves a text kept in a form with capitals inside', () => {
    const c = emptyChart('Chart');
    const kept: Chart = { ...updateBoxText(c, c.rows[0].boxes[0].id, 'uptake Into muscle'), keepCase: ['uptake Into muscle'] };
    expect(checkChart(kept).filter((i) => i.rule === 'capital')).toEqual([]);
  });

  it('never asks for a capital the app leaves off on purpose', () => {
    const samples = ['cAMP rises', 'pH falls', 'mRNA', 'p53 gene', 'mTORC1', 'iNOS', 'eNOS', 'siRNA', 'kDa', 'α-cells', 'β-blockers'];
    for (const t of [...samples, 'mg per dL', 'e.g. insulin', '5-HT', '+ insulin', '(stimulate) insulin']) {
      expect(checkText(t, 'box').filter((f) => f.rule === 'capital')).toEqual([]);
    }
  });
});

describe('every written text', () => {
  const spelling = (c: Chart, ignored?: ReadonlySet<string>) => checkChart(c, ignored).filter((i) => i.rule === 'spelling');

  it('finds a misspelling in the flow chart beside an arrow', () => {
    const c = sampleChart();
    const arrow = c.arrows.find((a) => !a.side)!.id;
    const added = addSideChart(c, arrow).chart;
    const view = sideChartView(added, arrow)!;
    const chart = withSideChartView(added, arrow, updateBoxText(view, view.rows[0].boxes[0].id, 'Glucagnon release'));
    const found = spelling(chart).find((i) => i.item.place === 'Beside an arrow');
    expect(found?.fix).toBe('Glucagon');
    expect(fixIssues(chart, [found!]).arrows.find((a) => a.id === arrow)!.sideChart!.rows[0].boxes[0].text).toBe('Glucagon release');
  });

  it('finds one in a term’s meaning and in an other name', () => {
    const c = setTermInfo(sampleChart(), 'Hepatic glucose output', { meaning: 'Made when glucagnon rises', other: ['Glucagnon output'] });
    const places = spelling(c).map((i) => i.item.place);
    expect(places).toContain('Meaning of “Hepatic glucose output”');
    expect(places).toContain('Other name of “Hepatic glucose output”');
  });

  it('fixes a term’s name by renaming the term, its meaning going with it', () => {
    const c = setTermInfo(emptyChart(), 'Glucagnon', { meaning: 'A hormone' });
    const issue = spelling(c).find((i) => i.item.place === 'Term')!;
    expect(fixIssues(c, [issue]).terms).toEqual({ Glucagon: { meaning: 'A hormone' } });
  });

  it('lists a term written in the chart once, where it is written', () => {
    const c = setTermInfo(updateBoxText(emptyChart(), 'n1', 'Glucagnon'), 'Glucagnon', { meaning: 'A hormone' });
    expect(spelling(c).map((i) => i.item.place)).toEqual(['Box in row 1']);
  });

  it('leaves out an issue skipped for its text, and still finds the same slip in another text', () => {
    const c = { ...updateBoxText(emptyChart(), 'n1', 'Glucagnon rises'), name: 'Glucagnon chart' };
    const box = spelling(c).find((i) => i.item.where.type === 'box')!;
    expect(spelling(c, new Set([skipKey(box)])).map((i) => i.item.where.type)).toEqual(['title']);
    expect(spelling(c, new Set(['spelling|glucagnon']))).toEqual([]);
  });

  it('agrees with the styles: a text written in either needs no capital changed', () => {
    for (const t of ['Uptake into Muscle and Fat', 'Insulin Rises. The Liver Responds', 'pH Falls', 'Uptake into muscle and fat', 'Insulin rises. The liver responds', 'pH falls']) {
      expect(checkText(t, 'box').filter((f) => f.rule === 'capital' || f.rule === 'sentence' || f.rule === 'case')).toEqual([]);
    }
  });
});

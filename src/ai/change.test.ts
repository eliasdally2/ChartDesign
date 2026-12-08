import { describe, expect, it } from 'vitest';
import { buildFromNL, chartToNL } from '../model/nl';
import { emptyChart, findBox } from '../model/ops';
import { outline } from '../model/outline';
import type { Chart } from '../model/types';
import { applyChanges, CHANGE_SCHEMA, readChange, type ChartChange } from './change';
import { changeChart } from './client';
import { changeMessage } from './prompt';
import { answerEvents, fakeApi, streamed } from './testApi';

const chart = (lines: string): Chart => buildFromNL(lines, {}, emptyChart()).chart!;
const HPA = 'Stress → Hypothalamus\nHypothalamus → (stimulate: CRH) Anterior pituitary';

/** A change with every field, as the schema has them: empty where unused. */
const ch = (p: Partial<ChartChange> & { op: ChartChange['op'] }): ChartChange => ({ box: '', text: '', under: '', from: '', to: '', type: '', label: '', ...p });

const texts = (c: Chart) => c.rows.flatMap((r) => r.boxes.map((b) => b.text)).sort();
/** Each arrow from cause to effect: → plain, ⊕ stimulates, ⊖ inhibits, with its label. */
const links = (c: Chart) =>
  c.arrows
    .filter((a) => !a.side)
    .map((a) => {
      const [cause, effect] = a.up ? [a.to, a.from] : [a.from, a.to];
      const mark = a.kind === 'positive' ? '⊕' : a.kind === 'negative' ? '⊖' : '→';
      return `${findBox(c, cause)?.text} ${mark} ${findBox(c, effect)?.text}${a.label ? ` (${a.label})` : ''}`;
    })
    .sort();

describe('applyChanges', () => {
  it('adds a box under another, with the arrow’s type and label', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'add', text: 'Cortisol', under: 'anterior pituitary', type: 'stimulates', label: 'ACTH' })]);
    expect(res.skipped).toEqual([]);
    expect(links(res.chart)).toContain('Anterior pituitary ⊕ Cortisol (ACTH)');
  });

  it('adds a box on its own at the top when it goes under none', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'add', text: 'Noise' })]);
    expect(outline(res.chart).find((it) => it.box.text === 'Noise')?.depth).toBe(0);
    expect(links(res.chart)).toEqual(links(chart(HPA)));
  });

  it('draws an arrow to a box the chart already has, instead of adding it again', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'add', text: 'stress', under: 'Anterior pituitary', type: 'inhibits' })]);
    expect(texts(res.chart)).toEqual(texts(chart(HPA)));
    expect(links(res.chart)).toContain('Anterior pituitary ⊖ Stress');
  });

  it('renames a box', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'rename', box: 'Stress', text: 'Acute stress' })]);
    expect(texts(res.chart)).toEqual(['Acute stress', 'Anterior pituitary', 'Hypothalamus']);
    expect(links(res.chart)).toContain('Acute stress → Hypothalamus');
  });

  it('removes a box', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'remove', box: 'Hypothalamus' })]);
    expect(texts(res.chart)).toEqual(['Anterior pituitary', 'Stress']);
  });

  it('sets the type of an arrow, leaving its label when none is given', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'arrow', from: 'Hypothalamus', to: 'Anterior pituitary', type: 'inhibits' })]);
    expect(links(res.chart)).toEqual(['Hypothalamus ⊖ Anterior pituitary (CRH)', 'Stress → Hypothalamus']);
  });

  it('draws an arrow the chart does not have', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'arrow', from: 'Anterior pituitary', to: 'Stress', type: 'inhibits', label: 'feedback' })]);
    expect(links(res.chart)).toContain('Anterior pituitary ⊖ Stress (feedback)');
    expect(links(res.chart)).toHaveLength(3);
  });

  it('draws a new arrow back, rather than turning the one that goes the other way', () => {
    const res = applyChanges(chart(HPA), [ch({ op: 'arrow', from: 'Anterior pituitary', to: 'Hypothalamus', type: 'inhibits' })]);
    expect(links(res.chart)).toContain('Hypothalamus ⊕ Anterior pituitary (CRH)');
    expect(links(res.chart)).toContain('Anterior pituitary ⊖ Hypothalamus');
  });

  it('moves a box under another', () => {
    const res = applyChanges(chart('Stress → Hypothalamus\nStress → Adrenaline'), [ch({ op: 'move', box: 'Adrenaline', under: 'Hypothalamus' })]);
    expect(links(res.chart)).toEqual(['Hypothalamus → Adrenaline', 'Stress → Hypothalamus']);
  });

  it('skips a change naming a box the chart does not have, and makes the others', () => {
    const rename = ch({ op: 'rename', box: 'Stress', text: 'Acute stress' });
    const res = applyChanges(chart(HPA), [ch({ op: 'rename', box: 'Glucagon', text: 'X' }), rename, ch({ op: 'arrow', from: 'Hypothalamus', to: 'Liver' })]);
    expect(res.skipped).toEqual(['“Glucagon” is not in the chart', '“Liver” is not in the chart']);
    expect(res.chart).toEqual(applyChanges(chart(HPA), [rename]).chart);
  });

  it('returns the chart itself when nothing changes', () => {
    const c = chart(HPA);
    expect(applyChanges(c, []).chart).toBe(c);
  });
});

describe('the change request', () => {
  it('has a schema that strict mode accepts, with every field of a change required', () => {
    const item = CHANGE_SCHEMA.properties.changes.items;
    expect([...item.required].sort()).toEqual(Object.keys(ch({ op: 'add' })).sort());
    expect([...item.required].sort()).toEqual(Object.keys(item.properties).sort());
    expect(item.additionalProperties).toBe(false);
    expect(CHANGE_SCHEMA.required).toEqual(['summary', 'changes']);
    expect(CHANGE_SCHEMA.additionalProperties).toBe(false);
  });

  it('sends the chart as its lines, its terms and the instruction, each marked off', () => {
    const msg = changeMessage(chartToNL(chart(HPA)).nl.text, ' make cortisol inhibit CRH ', [{ text: 'CRH', meaning: 'corticotropin-releasing hormone' }]);
    expect(msg).toContain(`<current_chart>\n${chartToNL(chart(HPA)).nl.text}\n</current_chart>`);
    expect(msg).toContain('<existing_terms>\n- CRH — stands for: corticotropin-releasing hormone\n</existing_terms>');
    expect(msg).toContain('<instruction>\nmake cortisol inhibit CRH\n</instruction>');
  });

  it('reads an answer, dropping a change it cannot use', () => {
    const raw = { summary: ' Cortisol now inhibits CRH. ', changes: [ch({ op: 'arrow', from: 'Cortisol', to: 'CRH', type: 'inhibits' }), { op: 'paint', box: 'CRH' }] };
    expect(readChange(raw)).toEqual({ summary: 'Cortisol now inhibits CRH.', changes: [ch({ op: 'arrow', from: 'Cortisol', to: 'CRH', type: 'inhibits' })] });
    expect(() => readChange({ changes: 'none' })).toThrow();
  });

  it('asks once, with the chart and the instruction, and returns the changes', async () => {
    const answer = { summary: 'Cortisol now inhibits CRH.', changes: [ch({ op: 'arrow', from: 'Cortisol', to: 'CRH', type: 'inhibits' })] };
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(answer))));
    const res = await changeChart(chart(HPA), 'make cortisol inhibit CRH', { apiKey: 'sk-proj-test', fetch: api.fetch });
    expect(api.sent).toHaveLength(1);
    const format = (api.sent[0].body.text as { format: { name: string; strict: boolean } }).format;
    expect(format.name).toBe('chart_change');
    expect(format.strict).toBe(true);
    expect(String(api.sent[0].body.input)).toContain('Stress → Hypothalamus');
    expect(String(api.sent[0].body.input)).toContain('make cortisol inhibit CRH');
    expect(res.summary).toBe('Cortisol now inhibits CRH.');
    expect(res.changes).toEqual(answer.changes);
  });

  it('asks nothing without a key or an instruction', async () => {
    const api = fakeApi(() => streamed(answerEvents('{}')));
    await expect(changeChart(chart(HPA), 'make it shorter', { apiKey: ' ', fetch: api.fetch })).rejects.toThrow(/key/);
    await expect(changeChart(chart(HPA), '  ', { apiKey: 'sk-proj-test', fetch: api.fetch })).rejects.toThrow(/Say what to change/);
    expect(api.sent).toHaveLength(0);
  });
});

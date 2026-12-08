import { describe, expect, it } from 'vitest';
import { normalize } from '../model/graph';
import { emptyChart } from '../model/ops';
import { presetChart } from '../model/presets';
import type { Chart } from '../model/types';
import { nameChart } from './client';
import { DEFAULT_NAME, hasOwnName, isNamable, NAME_PROMPT, nameAnswer, nameMessage, readName } from './naming';
import { answerEvents, apiError, fakeApi, streamed } from './testApi';

/** A chart of one chain: each text a box under the one before. */
const chain = (...texts: string[]): Chart =>
  normalize({
    ...emptyChart(),
    rows: texts.map((text, i) => ({ id: `r${i + 1}`, boxes: [{ id: `n${i + 1}`, text, style: {} }] })),
    arrows: texts.slice(1).map((_, i) => ({ id: `e${i + 1}`, from: `n${i + 1}`, to: `n${i + 2}`, kind: 'default' as const, label: '' })),
  });

describe('a chart that the AI may name', () => {
  it('still has the name every new chart starts with, or none', () => {
    expect(hasOwnName(emptyChart())).toBe(false);
    expect(hasOwnName({ ...emptyChart(), name: '  ' })).toBe(false);
    expect(hasOwnName({ ...emptyChart(), name: 'Stress response' })).toBe(true);
    expect(hasOwnName({ ...emptyChart(), name: 'Untitled Flowchart' })).toBe(false);
    expect(DEFAULT_NAME).toBe(emptyChart().name);
  });

  it('has boxes written by the user: at least the number asked for', () => {
    expect(isNamable(chain('Stress', 'Cortisol'), 2)).toBe(true);
    expect(isNamable(chain('Stress', 'Cortisol'), 3)).toBe(false);
    expect(isNamable(chain('Stress', '', ' '), 2)).toBe(false);
    expect(isNamable(chain('Stress'), 1)).toBe(true);
  });

  it('is not one named by the user, or a preset whose sample text is untouched', () => {
    expect(isNamable({ ...chain('Stress', 'Cortisol', 'Glucose'), name: 'My chart' }, 1)).toBe(false);
    const preset = presetChart('feedback')!;
    expect(isNamable(preset, 1)).toBe(false);
    const typed = { ...preset, rows: preset.rows.map((r, i) => (i === 0 ? { ...r, boxes: [{ ...r.boxes[0], text: 'CRH neurons' }] } : r)) };
    expect(isNamable(typed, 1)).toBe(true);
    expect(isNamable(typed, 2)).toBe(false);
  });
});

describe('the request for a name', () => {
  it('sends the chart as lines, and the start of its notes', () => {
    const c = { ...chain('Stress', 'Hypothalamus', 'CRH'), notes: 'Stress activates the hypothalamus. '.repeat(200) };
    const msg = nameMessage(c);
    expect(msg).toContain('Stress');
    expect(msg).toContain('Hypothalamus');
    expect(msg).toContain('<notes>');
    expect(msg.length).toBeLessThan(6000);
    expect(nameMessage(chain('Stress', 'Cortisol'))).not.toContain('<notes>');
  });

  it('asks for a short title that says what the chart shows', () => {
    expect(NAME_PROMPT).toMatch(/short/i);
    expect(NAME_PROMPT).toMatch(/file name/i);
  });
});

describe('a name that comes back', () => {
  const asked = chain('Stress', 'Cortisol');
  it('is used while the chart still shows what was sent', () => {
    expect(nameAnswer('Stress response', asked, asked)).toBe('use');
    // A change that the request did not send (a box's colour) does not matter.
    const coloured = { ...asked, rows: asked.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => ({ ...b, style: { fill: '#ffeeee' } })) })) };
    expect(nameAnswer('Stress response', asked, coloured)).toBe('use');
  });

  it('is not used once the chart changed (an undo, a new box), and the chart is asked about again', () => {
    expect(nameAnswer('Stress response', asked, chain('Stress'))).toBe('ask again');
    expect(nameAnswer('Stress response', asked, chain('Stress', 'Cortisol', 'Glucose'))).toBe('ask again');
    expect(nameAnswer('Stress response', asked, emptyChart())).toBe('ask again');
  });

  it('is not used, and nothing is asked again, once the chart has a name of its own, or for no name', () => {
    expect(nameAnswer('Stress response', asked, { ...asked, name: 'Typed' })).toBe('done');
    expect(nameAnswer('', asked, asked)).toBe('done');
  });
});

describe('the name in the answer', () => {
  it('is kept to a plain, short title', () => {
    expect(readName({ title: '  HPA axis   stress response ' })).toBe('HPA axis stress response');
    expect(readName({ title: '“Renin–angiotensin system.”' })).toBe('Renin–angiotensin system');
    expect(readName({ title: '"Causes of hypercalcaemia"' })).toBe('Causes of hypercalcaemia');
    expect(readName({ title: 'Flowchart: Insulin release' })).toBe('Insulin release');
    expect(readName({ title: 'Glucose/insulin: control' })).toBe('Glucose-insulin - control');
    const long = readName({ title: 'The regulation of blood glucose by insulin and glucagon in the fed and fasting states' });
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith(' ')).toBe(false);
    expect('The regulation of blood glucose by insulin and glucagon in the fed and fasting states'.startsWith(long)).toBe(true);
  });

  it('is empty for no title, or an answer in another shape', () => {
    expect(readName({ title: '' })).toBe('');
    expect(readName({ title: 'Untitled flowchart' })).toBe('');
    expect(readName(null)).toBe('');
    expect(readName({ name: 'X' })).toBe('');
  });
});

describe('nameChart: the request', () => {
  it('asks once, quickly, and gives the name', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify({ title: 'Stress and cortisol' }))));
    const res = await nameChart(chain('Stress', 'Cortisol'), { apiKey: ' sk-proj-test ', fetch: api.fetch });
    expect(res.name).toBe('Stress and cortisol');
    expect(api.sent).toHaveLength(1);
    const s = api.sent[0];
    expect(s.body.store).toBe(false);
    expect(s.body.reasoning).toEqual({ effort: 'low' });
    expect((s.body.text as { format: { name: string } }).format.name).toBe('chart_name');
    expect(String(s.body.input)).toContain('Stress');
  });

  it('needs a key, and says what went wrong', async () => {
    const api = fakeApi(() => apiError(401, 'invalid_api_key', 'Incorrect API key provided.'));
    await expect(nameChart(chain('A', 'B'), { apiKey: ' ', fetch: api.fetch })).rejects.toMatchObject({ code: 'key' });
    expect(api.sent).toHaveLength(0);
    await expect(nameChart(chain('A', 'B'), { apiKey: 'sk-bad', fetch: api.fetch })).rejects.toMatchObject({ code: 'key' });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyChart } from '../model/ops';
import { normalize } from '../model/graph';
import type { Chart } from '../model/types';
import { askClaude, dataUrlBlob, pagePrompt, type Sample, type SampleOptions } from './claudePage';
import { checkFormatting, nameChart } from './client';

const SCHEMA = { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false };

/** A stand-in for the page's `sample`: answers `json` calls with what `answer` gives, and keeps what each call was sent. */
function fakeSample(answer: (prompt: string, o: SampleOptions) => unknown | Promise<unknown>) {
  const calls: { prompt: string; o: SampleOptions }[] = [];
  const json = async (prompt: string, o: SampleOptions = {}) => {
    calls.push({ prompt, o });
    return answer(prompt, o);
  };
  const sample = Object.assign(async () => ({ text: '', truncated: false }), { json }) as unknown as Sample;
  return { sample, calls };
}

const chain = (...texts: string[]): Chart =>
  normalize({
    ...emptyChart(),
    rows: texts.map((text, i) => ({ id: `r${i + 1}`, boxes: [{ id: `n${i + 1}`, text, style: {} }] })),
    arrows: texts.slice(1).map((_, i) => ({ id: `e${i + 1}`, from: `n${i + 1}`, to: `n${i + 2}`, kind: 'default' as const, label: '' })),
  });

describe('the prompt sent to Claude from the page', () => {
  it('holds the instructions, the message and the answer’s JSON Schema, in that order', () => {
    const { prompt, images } = pagePrompt({ name: 'chart_name', schema: SCHEMA, instructions: 'Name the chart.', input: 'Stress → Cortisol', maxTokens: 100 });
    expect(images).toEqual([]);
    const at = (s: string) => prompt.indexOf(s);
    expect(at('Name the chart.')).toBe(0);
    expect(at('Stress → Cortisol')).toBeGreaterThan(0);
    expect(at(JSON.stringify(SCHEMA))).toBeGreaterThan(at('Stress → Cortisol'));
    expect(prompt).toMatch(/only (the|one) JSON/i);
  });

  it('takes a picture’s words into the prompt and its image apart', () => {
    const { prompt, images } = pagePrompt({
      name: 'flowchart_picture',
      schema: SCHEMA,
      instructions: 'Read the chart.',
      input: [{ role: 'user', content: [{ type: 'input_text', text: 'Here is the picture.' }, { type: 'input_image', image_url: 'data:image/png;base64,iVBORw==' }] }],
      maxTokens: 100,
    });
    expect(prompt).toContain('Here is the picture.');
    expect(prompt).not.toContain('base64');
    expect(images).toEqual(['data:image/png;base64,iVBORw==']);
  });
});

describe('a picture as a file for Claude', () => {
  it('has the data URL’s type and bytes', async () => {
    const blob = dataUrlBlob('data:image/png;base64,' + btoa('\x89PNG'));
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});

describe('asking Claude from the page', () => {
  const req = { name: 'chart_name', schema: SCHEMA, instructions: 'Name the chart.', input: 'Stress → Cortisol', maxTokens: 100 };

  it('answers with the parsed JSON, and no tokens to pay for', async () => {
    const { sample } = fakeSample(() => ({ title: 'Stress Response' }));
    await expect(askClaude(sample, req)).resolves.toEqual({ raw: { title: 'Stress Response' }, model: 'Claude', inputTokens: 0, outputTokens: 0 });
  });

  it('uses the quick model for a name or a notation check, and the default one for a chart', async () => {
    const { sample, calls } = fakeSample(() => ({}));
    await askClaude(sample, req);
    await askClaude(sample, { ...req, name: 'text_formatting' });
    await askClaude(sample, { ...req, name: 'flowchart_draft' });
    expect(calls.map((c) => c.o.modelTier)).toEqual(['quick', 'quick', 'default']);
  });

  it('asks afresh each time for a chart or a change, so that trying again gives a new answer', async () => {
    const { sample, calls } = fakeSample(() => ({}));
    await askClaude(sample, req);
    await askClaude(sample, { ...req, name: 'chart_change' });
    expect(calls[0].o.cache).toBeUndefined();
    expect(calls[1].o.cache).toBe(false);
  });

  it('sends a picture as an image, and passes on the answer as it is written', async () => {
    const seen: string[] = [];
    const { sample, calls } = fakeSample((_, o) => {
      o.onText?.({ text: '{"cause"', delta: '{"cause"' });
      return {};
    });
    await askClaude(
      sample,
      { ...req, name: 'flowchart_picture', input: [{ role: 'user', content: [{ type: 'input_text', text: 'Read it.' }, { type: 'input_image', image_url: 'data:image/jpeg;base64,/9j/' }] }] },
      undefined,
      (soFar) => seen.push(soFar),
    );
    const images = calls[0].o.images as Blob[];
    expect(images).toHaveLength(1);
    expect(images[0].type).toBe('image/jpeg');
    expect(seen).toEqual(['{"cause"']);
  });

  it('says plainly why it could not answer', async () => {
    const fails = (code: string, extra: object = {}) => fakeSample(() => Promise.reject({ code, message: 'x', ...extra })).sample;
    await expect(askClaude(fails('cancelled'), req)).rejects.toMatchObject({ code: 'aborted' });
    await expect(askClaude(fails('not_granted'), req)).rejects.toMatchObject({ code: 'key', message: expect.stringMatching(/allow/i) });
    await expect(askClaude(fails('session_expired'), req)).rejects.toMatchObject({ code: 'key', message: expect.stringMatching(/sign in/i) });
    await expect(askClaude(fails('rate_limited'), req)).rejects.toMatchObject({ code: 'limit' });
    await expect(askClaude(fails('rate_limited', { reason: 'usage_limit' }), req)).rejects.toMatchObject({ code: 'limit', message: expect.stringMatching(/usage limit/i) });
    await expect(askClaude(fails('refused'), req)).rejects.toMatchObject({ code: 'refusal' });
    await expect(askClaude(fails('prompt_too_large'), req)).rejects.toMatchObject({ code: 'too-long' });
    await expect(askClaude(fails('invalid_json'), req)).rejects.toMatchObject({ code: 'bad-answer' });
    await expect(askClaude(fails('image_rejected'), req)).rejects.toMatchObject({ code: 'other', message: expect.stringMatching(/picture/i) });
    await expect(askClaude(fails('upstream_error'), req)).rejects.toMatchObject({ code: 'busy' });
    await expect(askClaude(fails('something_new'), req)).rejects.toMatchObject({ code: 'busy' });
  });

  it('says the AI is not here when the page has no Claude to ask', async () => {
    await expect(askClaude(null, req)).rejects.toMatchObject({ code: 'other', message: expect.stringMatching(/Claude/) });
  });

  it('counts a stop as a stop even when an answer still came', async () => {
    const ctl = new AbortController();
    const { sample } = fakeSample(() => {
      ctl.abort();
      return {};
    });
    await expect(askClaude(sample, req, ctl.signal)).rejects.toMatchObject({ code: 'aborted' });
  });
});

describe('the app’s AI calls in the page build', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('go to Claude, with no OpenAI key', async () => {
    vi.stubEnv('MODE', 'page');
    const { sample, calls } = fakeSample((prompt) => (prompt.includes('H1 receptor') ? { items: [] } : { title: 'Stress Response' }));
    vi.stubGlobal('claude', { use: async (name: string) => (name === 'sample' ? sample : null) });
    await expect(nameChart(chain('Stress', 'Cortisol'), { apiKey: '' })).resolves.toMatchObject({ name: 'Stress Response' });
    await expect(checkFormatting(['H1 receptor'], { apiKey: '' })).resolves.toMatchObject({ fixes: [] });
    expect(calls).toHaveLength(2);
  });

  it('still need a key outside the page build', async () => {
    await expect(nameChart(chain('Stress', 'Cortisol'), { apiKey: '' })).rejects.toMatchObject({ code: 'key' });
  });
});

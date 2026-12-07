import { describe, expect, it } from 'vitest';
import { computeLayout } from '../layout/layout';
import { approxMeasure } from '../layout/text';
import { indexChart, normalize } from '../model/graph';
import { emptyChart } from '../model/ops';
import { outline } from '../model/outline';
import { termList } from '../model/terms';
import { DEFAULT_SETTINGS, type Chart } from '../model/types';
import { chartFromImage } from './client';
import { chartFromPicture, PICTURE_PROMPT, PICTURE_SCHEMA, readPicture } from './picture';
import { answerEvents, fakeApi, streamed } from './testApi';

const box = (id: string, text: string, row: number, x: number) => ({ id, text, row, x });
const link = (cause: string, effect: string, type = 'plain', label = '') => ({ cause, effect, type, label });

/** Two pathways that meet: one runs down to the shared box, the other runs up to it. */
const meeting = {
  title: 'Calcium balance',
  boxes: [
    box('b1', 'Low Ca²⁺', 0, 0.5),
    box('b2', 'PTH release', 1, 0.5),
    box('b3', 'Plasma Ca²⁺', 2, 0.5),
    box('b4', 'Calcitriol', 3, 0.5),
    box('b5', 'Kidney 1α-hydroxylase', 4, 0.5),
  ],
  connections: [link('b1', 'b2', 'stimulates'), link('b2', 'b3', 'stimulates', 'bone resorption'), link('b4', 'b3', 'stimulates'), link('b5', 'b4')],
  terms: [{ term: 'PTH release', stands_for: 'release of parathyroid hormone', other_names: [] }],
};

const rowOf = (c: Chart, text: string) => c.rows.findIndex((r) => r.boxes.some((b) => b.text === text));
const idOf = (c: Chart, text: string) => c.rows.flatMap((r) => r.boxes).find((b) => b.text === text)!.id;
const arrowBetween = (c: Chart, a: string, b: string) => c.arrows.find((x) => (x.from === idOf(c, a) && x.to === idOf(c, b)) || (x.from === idOf(c, b) && x.to === idOf(c, a)));

describe('the request for a picture', () => {
  it('asks for the boxes with their rows, the arrows by their look, and a title', () => {
    for (const w of ['row', 'arrowhead', 'green', 'red', 'T', 'title', 'exactly as written']) expect(PICTURE_PROMPT, w).toContain(w);
    const props = (PICTURE_SCHEMA as { properties: Record<string, { items?: { properties: Record<string, unknown> } }> }).properties;
    expect(Object.keys(props.boxes.items!.properties).sort()).toEqual(['id', 'row', 'text', 'x']);
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['title', 'boxes', 'connections', 'terms']));
  });
});

describe('reading the answer for a picture', () => {
  it('keeps each box with its row and place across, and the connections', () => {
    const read = readPicture(meeting);
    expect(read.extraction.boxes.map((b) => b.text)).toEqual(meeting.boxes.map((b) => b.text));
    expect(read.place.get('b4')).toEqual({ row: 3, x: 0.5 });
    expect(read.extraction.connections).toHaveLength(4);
    expect(read.terms.map((t) => t.term)).toEqual(['PTH release']);
  });

  it('puts a box with no row or a wrong one in the first row, and says so', () => {
    const read = readPicture({ ...meeting, boxes: [...meeting.boxes, { id: 'b6', text: 'Stray', row: -2, x: 3 }, { id: 'b7', text: 'Other', x: 'left' }] });
    expect(read.place.get('b6')).toEqual({ row: 0, x: 1 });
    expect(read.place.get('b7')).toEqual({ row: 0, x: 0.5 });
  });

  it('fails for an answer with no boxes: the picture holds no chart', () => {
    expect(() => readPicture({ title: '', boxes: [], connections: [], terms: [] })).toThrow(/no boxes/);
    expect(() => readPicture(null)).toThrow();
  });
});

describe('the chart made from a picture', () => {
  const base: Chart = { ...emptyChart(), settings: { ...DEFAULT_SETTINGS, maxTextWidth: 177 } };

  it('has the boxes in the rows of the picture, and each arrow the way it points there', () => {
    const c = chartFromPicture(base, readPicture(meeting));
    expect(c.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['Low Ca²⁺'], ['PTH release'], ['Plasma Ca²⁺'], ['Calcitriol'], ['Kidney 1α-hydroxylase']]);
    // Calcitriol is below the plasma calcium it raises: its arrow points up.
    const up = arrowBetween(c, 'Plasma Ca²⁺', 'Calcitriol')!;
    expect(up.from).toBe(idOf(c, 'Plasma Ca²⁺'));
    expect(up.up).toBe(true);
    expect(up.kind).toBe('positive');
    expect(arrowBetween(c, 'Calcitriol', 'Kidney 1α-hydroxylase')!.up).toBe(true);
    expect(arrowBetween(c, 'PTH release', 'Plasma Ca²⁺')!.label).toBe('bone resorption');
    expect(c).toEqual(normalize(c));
  });

  it('is named by the picture, keeps the look of the chart it replaces, and has the terms', () => {
    const c = chartFromPicture(base, readPicture(meeting));
    expect(c.name).toBe('Calcium balance');
    expect(c.settings.maxTextWidth).toBe(177);
    expect(termList(c).find((t) => t.text === 'PTH release')?.meaning).toBe('release of parathyroid hormone');
  });

  it('closes the gaps between rows, and keeps a box with no arrow', () => {
    const c = chartFromPicture(base, readPicture({ title: 'T', boxes: [box('a', 'A', 2, 0.2), box('b', 'B', 7, 0.2), box('c', 'Legend item', 7, 0.9)], connections: [link('a', 'b')], terms: [] }));
    expect(c.rows.map((r) => r.boxes.map((b) => b.text).sort())).toEqual([['A'], ['B', 'Legend item']]);
    expect(outline(c)).toHaveLength(3);
  });

  it('draws two boxes side by side in one row with a sideways arrow', () => {
    const c = chartFromPicture(
      base,
      readPicture({
        title: 'T',
        boxes: [box('a', 'Target step', 0, 0.3), box('d', 'Drug', 0, 0.7), box('e', 'Effect', 1, 0.3)],
        connections: [link('d', 'a', 'inhibits'), link('a', 'e')],
        terms: [],
      }),
    );
    expect(c.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['Target step', 'Drug'], ['Effect']]);
    const side = arrowBetween(c, 'Target step', 'Drug')!;
    expect(side.side).toBe('right');
    expect(side.kind).toBe('negative');
    // It points from the drug back at the step.
    expect(side.from).toBe(idOf(c, 'Target step'));
    expect(side.up).toBe(true);
  });

  it('moves a box down a row when an arrow joins it to a box in its row that is not beside it', () => {
    const c = chartFromPicture(
      base,
      readPicture({
        title: 'T',
        boxes: [box('a', 'A', 0, 0.1), box('m', 'M', 0, 0.5), box('b', 'B', 0, 0.9), box('z', 'Z', 1, 0.5)],
        connections: [link('a', 'b'), link('m', 'z')],
        terms: [],
      }),
    );
    expect(rowOf(c, 'B')).toBeGreaterThan(rowOf(c, 'A'));
    const ab = arrowBetween(c, 'A', 'B')!;
    expect(ab.from).toBe(idOf(c, 'A'));
    expect(ab.up).toBeUndefined();
    expect(c.arrows).toHaveLength(2);
  });

  it('keeps every connection of the picture that it can draw, and lays out with no box on another', () => {
    const c = chartFromPicture(
      base,
      readPicture({
        title: 'Loop',
        boxes: [box('a', 'A', 0, 0.5), box('b', 'B', 1, 0.3), box('c', 'C', 1, 0.7), box('d', 'D', 2, 0.5)],
        connections: [link('a', 'b'), link('a', 'c'), link('b', 'd'), link('c', 'd'), link('d', 'a', 'inhibits')],
        terms: [],
      }),
    );
    expect(c.arrows).toHaveLength(5);
    expect(indexChart(c).boxById.size).toBe(4);
    const l = computeLayout(c, approxMeasure);
    for (const p of l.boxes) for (const q of l.boxes) if (p.id < q.id) expect(p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height).toBe(false);
  });
});

describe('chartFromImage: the request', () => {
  it('sends the picture with the instructions, and gives the answer read', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(meeting))));
    const res = await chartFromImage('data:image/jpeg;base64,AAAA', { apiKey: 'sk-proj-test', fetch: api.fetch });
    expect(res.read.extraction.boxes).toHaveLength(5);
    expect(api.sent).toHaveLength(1);
    const s = api.sent[0];
    expect(s.body.store).toBe(false);
    expect((s.body.text as { format: { name: string } }).format.name).toBe('flowchart_picture');
    const input = s.body.input as { role: string; content: { type: string; image_url?: string; detail?: string }[] }[];
    expect(input[0].role).toBe('user');
    expect(input[0].content.find((p) => p.type === 'input_image')).toMatchObject({ image_url: 'data:image/jpeg;base64,AAAA', detail: 'high' });
  });

  it('says so when the picture holds no chart', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify({ title: '', boxes: [], connections: [], terms: [] }))));
    await expect(chartFromImage('data:image/jpeg;base64,AAAA', { apiKey: 'sk-proj-test', fetch: api.fetch })).rejects.toMatchObject({ code: 'bad-answer', message: expect.stringMatching(/no chart/i) });
  });

  it('needs a key and a picture', async () => {
    const api = fakeApi(() => streamed(answerEvents('{}')));
    await expect(chartFromImage('data:image/jpeg;base64,AAAA', { apiKey: ' ', fetch: api.fetch })).rejects.toMatchObject({ code: 'key' });
    await expect(chartFromImage('', { apiKey: 'sk-proj-test', fetch: api.fetch })).rejects.toMatchObject({ code: 'other' });
    expect(api.sent).toHaveLength(0);
  });
});

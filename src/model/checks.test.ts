import { describe, expect, it } from 'vitest';
import { acceptAll, acceptChanges, listChanges, textsToAsk, type NotationAnswers } from './checks';
import { emptyChart, findBox, updateBoxText } from './ops';
import type { Chart } from './types';
import { notationSkipKey } from './writing';

const boxes = (...texts: string[]): Chart => ({
  ...emptyChart('Chart'),
  rows: [{ id: 'r1', boxes: texts.map((text, i) => ({ id: `n${i + 1}`, text, style: {} })) }],
});
const answers = (o: Record<string, string | null>): NotationAnswers => new Map(Object.entries(o));
const notation = (c: Chart, a: NotationAnswers, ignored: ReadonlySet<string> = new Set()) => listChanges(c, ignored, a).filter((ch) => ch.source === 'notation');

describe('listChanges', () => {
  it('gives one change for an answer that changes the notation only, marking the word changed', () => {
    const out = notation(boxes('H1 receptor', 'Ca2+ influx'), answers({ 'H1 receptor': 'H₁ receptor', 'Ca2+ influx': null }));
    expect(out).toHaveLength(1);
    expect(out[0].to).toBe('H₁ receptor');
    expect(out[0].to.slice(...out[0].mark)).toBe('H₁');
  });

  it('gives none for an answer that rewords the text', () => {
    expect(notation(boxes('H1 receptor'), answers({ 'H1 receptor': 'H1 blocker' }))).toEqual([]);
  });

  it('gives none for a text whose notation was skipped', () => {
    expect(notation(boxes('H1 receptor'), answers({ 'H1 receptor': 'H₁ receptor' }), new Set([notationSkipKey('H1 receptor')]))).toEqual([]);
  });

  it('lists the writing changes of a text before its notation change, in reading order', () => {
    const c = boxes('H1  receptor', 'Glucose');
    const out = listChanges(c, new Set(), answers({ 'H1  receptor': 'H₁  receptor' }));
    expect(out.map((ch) => ch.source)).toEqual(['writing', 'notation']);
    expect(out[0].to).toBe('H1 receptor');
  });
});

describe('acceptChanges', () => {
  it('makes a notation change', () => {
    const c = boxes('H1 receptor');
    const out = acceptChanges(c, notation(c, answers({ 'H1 receptor': 'H₁ receptor' })));
    expect(findBox(out, 'n1')!.text).toBe('H₁ receptor');
  });

  it('makes the first of two changes to one text and leaves out the second', () => {
    const c = boxes('Glucagnon  rises');
    const changes = listChanges(c, new Set(), new Map());
    expect(changes).toHaveLength(2);
    expect(findBox(acceptChanges(c, changes), 'n1')!.text).toBe(changes[0].to);
  });

  it('leaves out a change whose text was edited since, giving the chart back as it is', () => {
    const c = boxes('Glucagnon rises');
    const changes = listChanges(c, new Set(), new Map());
    const edited = updateBoxText(c, 'n1', 'Insulin rises');
    expect(acceptChanges(edited, changes)).toBe(edited);
  });
});

describe('textsToAsk', () => {
  it('gives each text that may need notation, has no answer and is not skipped, once', () => {
    const c = boxes('H1 receptor', 'Ca2+ influx', 'Glucose', 'H1 receptor', 'PaO2');
    expect(textsToAsk(c, answers({ 'Ca2+ influx': null }), new Set([notationSkipKey('PaO2')]))).toEqual([['H1 receptor']]);
  });

  it('asks in batches of at most 60 texts', () => {
    const c = boxes(...Array.from({ length: 130 }, (_, i) => `T${i} cells`));
    expect(textsToAsk(c, new Map(), new Set()).map((b) => b.length)).toEqual([60, 60, 10]);
  });
});

describe('acceptAll', () => {
  const texts = (c: Chart) => c.rows[0].boxes.map((b) => b.text);

  it('makes every change, two slips in one text included', () => {
    const c = boxes('Glucagnon  release', 'H1 receptor');
    expect(listChanges(c, new Set(), answers({ 'H1 receptor': 'H₁ receptor' })).filter((ch) => ch.item.text === 'Glucagnon  release')).toHaveLength(2);
    expect(texts(acceptAll(c, new Set(), answers({ 'H1 receptor': 'H₁ receptor' })))).toEqual(['Glucagon release', 'H₁ receptor']);
  });

  it('makes a notation change the list showed when the same text also has a writing change', () => {
    const c = boxes('H1  receptor');
    expect(texts(acceptAll(c, new Set(), answers({ 'H1  receptor': 'H₁  receptor' })))).toEqual(['H₁ receptor']);
  });

  it('leaves what was skipped', () => {
    const c = boxes('H1 receptor', 'Glucagnon release');
    const skipped = new Set([notationSkipKey('H1 receptor')]);
    expect(texts(acceptAll(c, skipped, answers({ 'H1 receptor': 'H₁ receptor' })))).toEqual(['H1 receptor', 'Glucagon release']);
  });

  it('gives the chart itself when there is nothing to change', () => {
    const c = boxes('Glucose');
    expect(acceptAll(c, new Set(), answers({}))).toBe(c);
  });
});

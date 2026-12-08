import { describe, expect, it } from 'vitest';
import { capitalizeChart } from '../model/capitals';
import { emptyChart, updateBoxText } from '../model/ops';
import type { Chart } from '../model/types';
import { historyReducer, type HistoryState } from './history';

const reduce = historyReducer(capitalizeChart);
const start = (text: string): HistoryState => {
  const c = emptyChart('Chart');
  return { past: [], present: updateBoxText(c, c.rows[0].boxes[0].id, text), future: [], lastTime: 0 };
};
const textOf = (s: HistoryState) => s.present.rows[0].boxes[0].text;
const type = (s: HistoryState, text: string) => reduce(s, { type: 'apply', fn: (c: Chart) => updateBoxText(c, c.rows[0].boxes[0].id, text), key: 'text:n1' });
const leave = (s: HistoryState) => reduce(s, { type: 'apply', fn: (c: Chart) => c });

describe('the history runs the capitals', () => {
  it('leaves a first word being typed until a space follows it', () => {
    expect(textOf(type(start(''), 'insulin'))).toBe('insulin');
    expect(textOf(type(start(''), 'insulin '))).toBe('Insulin ');
  });

  it('finishes the text when a change has no key (a button, the AI, leaving a field)', () => {
    const typed = type(start(''), 'insulin');
    const left = leave(typed);
    expect(textOf(left)).toBe('Insulin');
    expect(left.past.length).toBe(typed.past.length + 1);
  });

  it('adds no step when nothing changes', () => {
    const s = start('Insulin');
    expect(leave(s)).toBe(s);
  });

  it('capitalizes a chart put in place', () => {
    const c = emptyChart('chart');
    const s = reduce(start(''), { type: 'reset', chart: updateBoxText(c, c.rows[0].boxes[0].id, 'insulin') });
    expect(textOf(s)).toBe('Insulin');
    expect(s.present.name).toBe('Chart');
  });

  it('undo after a finishing pass restores the typed text', () => {
    const s = reduce(leave(type(start(''), 'insulin')), { type: 'undo' });
    expect(textOf(s)).toBe('insulin');
  });
});

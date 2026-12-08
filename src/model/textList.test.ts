import { describe, expect, it } from 'vitest';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import { capitalizeChart } from './capitals';
import { keepAsTerms } from './kept';
import { emptyChart, sampleChart, updateTextList } from './ops';
import { addTerms, deleteTerm, renameTerm, termList, termRefs, termsBesides } from './terms';
import type { Chart } from './types';

describe('text list', () => {
  it('makes one term per line, without blanks, bullets, numbers or repeats', () => {
    const raw = '  Renin release \n\n- Angiotensin II\n• Aldosterone\n2. ADH\n3) Thirst\n* Renin release\nNa+   retention\r\n-5 mmHg';
    const listed = (c: Parameters<typeof termList>[0]) => termList(c).filter((t) => t.source === 'list').map((t) => t.text);
    expect(listed(updateTextList(emptyChart(), raw))).toEqual([
      'Renin release',
      'Angiotensin II',
      'Aldosterone',
      'ADH',
      'Thirst',
      'Na+ retention',
      '-5 mmHg',
    ]);
    expect(listed(emptyChart())).toEqual([]);
  });

  it('is saved with the chart in its Mermaid code', () => {
    const list = 'Renin\nAngiotensin "II" -->\n%% not a comment';
    const back = fromMermaid(toMermaid(updateTextList(sampleChart(), list))).chart;
    expect(back.textList).toBe(list);
    expect(fromMermaid(toMermaid(sampleChart())).chart.textList).toBeUndefined();
  });
});

describe('a text list with a line break other than a plain one', () => {
  // A list pasted from Windows or a word processor can carry a carriage return or a line separator.
  const odd = ['Zebra\r\nGiraffe\rLion', 'Zebra Giraffe', 'Zebra Giraffe\r'];
  for (const textList of odd) {
    const chart = (): Chart => ({ ...sampleChart(), textList });
    it(`is read and capitalized without an error (${JSON.stringify(textList)})`, () => {
      expect(() => capitalizeChart(chart(), true)).not.toThrow();
      expect(termList(chart()).some((t) => t.text.includes('Zebra'))).toBe(true);
    });
    it(`takes kept texts and terms without an error (${JSON.stringify(textList)})`, () => {
      expect(() => keepAsTerms(chart(), ['Hippo'])).not.toThrow();
      expect(() => termRefs(chart(), 'Zebra')).not.toThrow();
      expect(() => renameTerm(chart(), 'Zebra', 'Okapi')).not.toThrow();
      expect(() => addTerms(chart(), 'Hippo')).not.toThrow();
      expect(() => termsBesides(chart(), 'Zebra')).not.toThrow();
      expect(() => deleteTerm(chart(), 'Zebra')).not.toThrow();
    });
  }
});

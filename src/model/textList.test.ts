import { describe, expect, it } from 'vitest';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import { sampleChart, updateTextList } from './ops';
import { parseTextList, usedTexts } from './textList';

describe('text list', () => {
  it('makes one item per line, without blanks, bullets, numbers or repeats', () => {
    const raw = '  Renin release \n\n- Angiotensin II\n• Aldosterone\n2. ADH\n3) Thirst\n* Renin release\nNa+   retention\r\n-5 mmHg';
    expect(parseTextList(raw)).toEqual([
      'Renin release',
      'Angiotensin II',
      'Aldosterone',
      'ADH',
      'Thirst',
      'Na+ retention',
      '-5 mmHg',
    ]);
    expect(parseTextList(undefined)).toEqual([]);
  });

  it('knows which items the chart already uses', () => {
    const used = usedTexts(sampleChart());
    expect(used.has('High blood glucose')).toBe(true);
    expect(used.has('GLUT4 translocation')).toBe(true); // an arrow label
    expect(used.has('Aldosterone')).toBe(false);
  });

  it('is saved with the chart in its Mermaid code', () => {
    const list = 'Renin\nAngiotensin "II" -->\n%% not a comment';
    const back = fromMermaid(toMermaid(updateTextList(sampleChart(), list))).chart;
    expect(back.textList).toBe(list);
    expect(fromMermaid(toMermaid(sampleChart())).chart.textList).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import { emptyChart, sampleChart, updateTextList } from './ops';
import { termList } from './terms';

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

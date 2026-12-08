import { describe, expect, it } from 'vitest';
import { computeLayout } from '../layout/layout';
import { approxMeasure } from '../layout/text';
import { emptyChart } from '../model/ops';
import { addSideChart, sideChartView, withSideChartView } from '../model/sideChart';
import type { Chart } from '../model/types';
import { textByVariant } from './exporters';

describe('the text a download needs glyphs for', () => {
  it('takes in the flow charts beside arrows, in their own styles', () => {
    const base: Chart = {
      ...emptyChart(),
      rows: [
        { id: 'r1', boxes: [{ id: 'A', text: 'Histamine', style: {} }] },
        { id: 'r2', boxes: [{ id: 'B', text: 'Itch', style: {} }] },
      ],
      arrows: [{ id: 'e1', from: 'A', to: 'B', kind: 'default', label: '' }],
    };
    const made = addSideChart(base, 'e1').chart;
    const view = sideChartView(made, 'e1')!;
    const c = withSideChartView(made, 'e1', {
      ...view,
      rows: [
        { id: 'q1', boxes: [{ id: 'n1', text: 'Cetirizine', style: { bold: true } }] },
        { id: 'q2', boxes: [{ id: 'n2', text: 'Wheal', style: {} }] },
      ],
      arrows: [{ id: 'y1', from: 'n1', to: 'n2', kind: 'negative', label: 'blocks' }],
    });
    const used = textByVariant(computeLayout(c, approxMeasure));
    expect(used.get('Bold')).toContain('Cetirizine');
    expect(used.get('Regular')).toContain('Wheal');
    expect(used.get('Regular')).toContain('blocks');
  });
});

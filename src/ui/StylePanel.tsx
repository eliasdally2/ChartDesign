import type { Chart } from '../model/types';
import { CategoriesPanel } from './CategoriesPanel';
import type { Apply } from './history';
import { ChartLook } from './Look';

/** How the whole chart looks: text sizes and wrapping, and the categories that colour its boxes. */
export function StylePanel({ chart, apply }: { chart: Chart; apply: Apply }) {
  return (
    <div className="style-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Whole chart</span>
        </header>
        <ChartLook chart={chart} apply={apply} />
        <p className="hint">
          For one box, select it in the list and tap <b>Look</b>. For one arrow, tap the round arrow button beside its item.
        </p>
      </section>
      <CategoriesPanel chart={chart} apply={apply} />
    </div>
  );
}

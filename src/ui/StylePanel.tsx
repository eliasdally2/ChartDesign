import type { Chart } from '../model/types';
import { CategoriesPanel } from './CategoriesPanel';
import type { Apply } from './history';
import { ChartLook } from './Look';
import { useCaseStyle } from './stored';

/** How the whole chart looks: its capital letters, text sizes and wrapping, and the categories that colour its boxes. */
export function StylePanel({ chart, apply }: { chart: Chart; apply: Apply }) {
  const [caseStyle, setCaseStyle] = useCaseStyle();
  return (
    <div className="style-panel">
      <section className="panel-section case-style">
        <header className="row-head">
          <span className="row-title">Capital letters</span>
        </header>
        <div className="seg" role="group" aria-label="Capital letters">
          <button type="button" aria-pressed={caseStyle === 'title'} className={caseStyle === 'title' ? 'on' : ''} onClick={() => setCaseStyle('title')}>
            Title Case
          </button>
          <button
            type="button"
            aria-pressed={caseStyle === 'sentence'}
            className={caseStyle === 'sentence' ? 'on' : ''}
            onClick={() => setCaseStyle('sentence')}
          >
            Sentence case
          </button>
        </div>
        <p className="hint">For all your charts, on this device.</p>
      </section>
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

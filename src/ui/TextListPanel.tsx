import { updateTextList } from '../model/ops';
import { parseTextList, usedTexts } from '../model/textList';
import type { Chart } from '../model/types';
import { Icon } from './controls';
import type { Apply } from './history';

/** The texts a chart will need, typed or pasted once and then picked from lists. */
export function TextListPanel({ chart, apply }: { chart: Chart; apply: Apply }) {
  const items = parseTextList(chart.textList);
  const used = usedTexts(chart);
  const usedCount = items.filter((t) => used.has(t)).length;

  return (
    <div className="textlist-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Text list</span>
          <span className="row-meta">
            {items.length} item{items.length === 1 ? '' : 's'}
            {items.length > 0 && ` · ${usedCount} used`}
          </span>
          <span className="spacer" />
          {(chart.textList ?? '') !== '' && (
            <button
              type="button"
              className="ghost small danger"
              title="Empty the list (Undo brings it back)"
              onClick={() => apply((c) => updateTextList(c, ''))}
            >
              <Icon name="trash" /> Clear
            </button>
          )}
        </header>
        <p className="hint">
          Type or paste the texts you'll need, <b>one per line</b>. Each line becomes an item. In the Build tab and on
          the chart, the <span className="inline-icon"><Icon name="list" /></span> button next to a box's text or an
          arrow's label lets you pick it from this list. Bullets and numbers at the start of a line are left out. The
          list is saved with the chart.
        </p>
        <textarea
          className="textlist-input"
          value={chart.textList ?? ''}
          spellCheck
          aria-label="Text list, one item per line"
          placeholder={'High blood glucose\nPancreatic β-cells release insulin\nGLUT4 translocation\ngluconeogenesis'}
          onChange={(e) => apply((c) => updateTextList(c, e.target.value), 'textlist')}
        />
        {items.length > 0 && (
          <ul className="textlist-items" aria-label="Items in the text list">
            {items.map((t) => (
              <li key={t} className={used.has(t) ? 'used' : ''}>
                <span className="mark" aria-label={used.has(t) ? 'used' : 'not used yet'}>
                  {used.has(t) ? '✓' : '·'}
                </span>
                {t}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

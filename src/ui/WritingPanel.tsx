import { listChanges } from '../model/checks';
import type { Chart } from '../model/types';
import { ChangeList } from './ChangeList';
import type { Selection } from './controls';
import type { Apply } from './history';
import { useNotation } from './useNotation';
import { useWritingIgnore } from './writingIgnore';
import { AI_PROVIDER } from '../ai/model';
import { inPage } from '../page';

interface Props {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  /** Nothing is being typed: the notation answers may be asked for. */
  active: boolean;
  apiKey: string;
  /** The notation check is on in the AI settings. */
  enabled: boolean;
  onSettings: () => void;
}

/**
 * Checks the chart's text (boxes, labels, label boxes, categories, title,
 * terms and text list, so the natural language lines and the Mermaid code
 * too) and offers the same changes as the check at Save: the writing check's
 * and, with a key, the AI's notation corrections.
 */
export function WritingPanel({ chart, apply, select, active, apiKey, enabled, onSettings }: Props) {
  const { ignored, clear } = useWritingIgnore();
  const notation = useNotation({ chart, apiKey, enabled, active, ignored });
  const count = listChanges(chart, ignored, notation.answers).length;
  return (
    <div className="writing-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Writing check</span>
          <span className="row-meta">{count ? `${count} to look at` : 'All clear'}</span>
        </header>
        <p className="hint">
          Checks the text of boxes, labels, label boxes, categories, the title and the terms you added, and so the natural language
          lines and the Mermaid code too. It looks for capitals, spacing, repeated words, brackets, symbols typed with keys (→ ≥ ±
          µ CO₂) and the spelling of common and medical words; this part is built in, and nothing is sent anywhere. {inPage() ? 'Notation' : 'With an OpenAI key, notation'}{' '}
          is checked too: texts with numbers, charges or Greek letter names are sent to {AI_PROVIDER}, to be written as a textbook prints
          them (H₁, Ca²⁺, TNF-α). The same changes are offered when you save.
        </p>
        {ignored.size > 0 && (
          <div className="writing-actions">
            <button type="button" className="ghost small" title="Offer again everything you skipped" onClick={clear}>
              Check ignored again ({ignored.size})
            </button>
          </div>
        )}
      </section>
      <section className="panel-section">
        <ChangeList chart={chart} apply={apply} notation={notation} onSettings={onSettings} select={select} />
      </section>
    </div>
  );
}

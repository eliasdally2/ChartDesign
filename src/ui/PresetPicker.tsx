import { useEffect, useMemo, useRef } from 'react';
import { computeLayout } from '../layout/layout';
import type { Measure } from '../layout/text';
import { PRESETS, presetChart } from '../model/presets';
import { buildScene, sceneToSvg } from '../render/scene';
import { Icon } from './controls';

/**
 * A preset drawn small: the chart itself, laid out by the app, with its words
 * left out so that the shape is what shows.
 */
function thumb(id: string, measure: Measure): string {
  const chart = presetChart(id);
  if (!chart) return '';
  const bare = {
    ...chart,
    rows: chart.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => ({ ...b, text: '' })) })),
    arrows: chart.arrows.map((a) => ({ ...a, label: '', line: { ...a.line, width: 2.5 } })),
    settings: { ...chart.settings, boxStyle: { ...chart.settings.boxStyle, strokeWidth: 2.5 } },
  };
  return sceneToSvg(buildScene(computeLayout(bare, measure)), { background: null });
}

/**
 * The start of a new chart: empty, or one of the presets, each shown with a
 * drawing of its shape and a line on what it is for.
 */
export function NewChartDialog({
  measure,
  onPick,
  onPicture,
  onClose,
}: {
  measure: Measure;
  onPick: (presetId: string | null) => void;
  /** A chart from a picture of one: the file picker opens from this tap. */
  onPicture: () => void;
  onClose: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  const thumbs = useMemo(() => PRESETS.map((p) => thumb(p.id, measure)), [measure]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  useEffect(() => first.current?.focus(), []);

  return (
    <div
      className="dialog-back"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog wide" role="dialog" aria-modal="true" aria-label="New chart">
        <header className="dialog-head">
          <Icon name="plus" />
          <b>New chart</b>
          <span className="spacer" />
          <button type="button" className="ghost icon" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <div className="dialog-body">
          <p className="hint">Start empty, from a picture of a chart, or from a preset: a shape with sample text to type over. Undo brings the chart you have now back.</p>
          <div className="preset-grid">
            <button ref={first} type="button" className="preset" onClick={() => onPick(null)}>
              <span className="preset-thumb blank" aria-hidden>
                <svg viewBox="0 0 120 60" width="120" height="60">
                  <rect x="30" y="16" width="60" height="28" rx="6" fill="#ffffff" stroke="#111111" strokeWidth="1.5" strokeDasharray="4 3" />
                </svg>
              </span>
              <span className="preset-name">Blank</span>
              <span className="preset-use">One empty box. Type the list yourself, or paste your notes and tap Prepare.</span>
            </button>
            <button type="button" className="preset" onClick={onPicture}>
              <span className="preset-thumb blank" aria-hidden>
                <svg viewBox="0 0 120 60" width="120" height="60" fill="none" stroke="#111111" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
                  <rect x="30" y="8" width="60" height="44" rx="5" />
                  <circle cx="45" cy="22" r="4.5" />
                  <path d="M32 47l17-15 10 9 12-13 17 19" />
                </svg>
              </span>
              <span className="preset-name">From a picture</span>
              <span className="preset-use">A photo or screenshot of a chart, from a book, slides or your notes. The AI reads it into a chart you can edit.</span>
            </button>
            {PRESETS.map((p, i) => (
              <button key={p.id} type="button" className="preset" onClick={() => onPick(p.id)}>
                <span className="preset-thumb" aria-hidden dangerouslySetInnerHTML={{ __html: thumbs[i] }} />
                <span className="preset-name">{p.name}</span>
                <span className="preset-use">{p.use}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

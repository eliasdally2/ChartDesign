import { useEffect, useRef } from 'react';
import type { Chart } from '../model/types';
import { ChangeList } from './ChangeList';
import { Icon } from './controls';
import type { Apply } from './history';
import { useNotation } from './useNotation';
import { useWritingIgnore } from './writingIgnore';

interface Props {
  /** The Save menu's item, e.g. "PNG (high resolution)". */
  label: string;
  /** Its format, e.g. "PNG". */
  format: string;
  chart: Chart;
  apply: Apply;
  apiKey: string;
  /** The notation check is on in the AI settings. */
  enabled: boolean;
  onSave: () => void;
  onClose: () => void;
  onSettings: () => void;
}

/**
 * The check at Save: the changes the checks offer, each to accept or skip,
 * then Save or Back to editing. Save works at any time, while the AI is
 * still checking too. Escape, ✕ and a tap outside close it without saving.
 */
export function SaveCheck({ label, format, chart, apply, apiKey, enabled, onSave, onClose, onSettings }: Props) {
  const { ignored } = useWritingIgnore();
  const notation = useNotation({ chart, apiKey, enabled, active: true, ignored });
  const back = useRef<HTMLDivElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // A dialog opened over this one (AI settings) takes Escape for itself.
    const esc = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('.dialog-back');
      if (e.key === 'Escape' && all[all.length - 1] === back.current) onClose();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  useEffect(() => {
    saveBtn.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={back}
      className="dialog-back"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog save-check" role="dialog" aria-modal="true" aria-label={`Before saving as ${format}`}>
        <header className="dialog-head">
          <Icon name="check" />
          <b>Before saving as {format}</b>
          <span className="spacer" />
          <button type="button" className="ghost icon" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <div className="dialog-body">
          <ChangeList chart={chart} apply={apply} notation={notation} onSettings={onSettings} />
        </div>
        <footer className="save-check-foot">
          <button type="button" className="ghost" onClick={onClose}>
            Back to editing
          </button>
          <button ref={saveBtn} type="button" className="primary" title={`Save as ${label}`} onClick={onSave}>
            <Icon name="download" /> Save {format}
          </button>
        </footer>
      </div>
    </div>
  );
}

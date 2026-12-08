import { useEffect, useMemo, useRef, useState } from 'react';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import type { Chart } from '../model/types';

interface Props {
  chart: Chart;
  onImport: (chart: Chart, warnings: string[]) => void;
  /** The cursor is to go to the code to paste (Start → Paste Mermaid code); `onPasteFocused` says it has. */
  focusPaste?: boolean;
  onPasteFocused?: () => void;
}

export function MermaidPanel({ chart, onImport, focusPaste, onPasteFocused }: Props) {
  const code = useMemo(() => toMermaid(chart), [chart]);
  const [copied, setCopied] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showPlain, setShowPlain] = useState(false);
  const pasteField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focusPaste) return;
    pasteField.current?.focus();
    pasteField.current?.scrollIntoView({ block: 'nearest' });
    onPasteFocused?.();
  }, [focusPaste, onPasteFocused]);

  return (
    <div className="mermaid-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Mermaid code for this chart</span>
          <span className="spacer" />
          <button
            type="button"
            className="ghost small"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                // Clipboard blocked (e.g. plain http): select the text so Ctrl+C works.
                const ta = document.querySelector<HTMLTextAreaElement>('textarea.code');
                ta?.focus();
                ta?.select();
              }
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </header>
        <p className="hint">
          Updated as you edit. Any Mermaid app can draw it; the <code>%% cd:</code> lines let ChartDesign reopen it
          exactly.
        </p>
        <textarea className="code" readOnly value={code} spellCheck={false} aria-label="Generated Mermaid code" />
        <label className="check">
          <input type="checkbox" checked={showPlain} onChange={(e) => setShowPlain(e.target.checked)} />
          Show how a plain Mermaid app would draw this code
        </label>
        {showPlain && <PlainMermaid code={code} />}
      </section>

      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Open Mermaid code</span>
        </header>
        <p className="hint">
          Paste a Mermaid flowchart (<code>flowchart TD</code> or <code>graph TD</code>). It replaces the current chart;
          Undo brings the old one back.
        </p>
        <textarea
          ref={pasteField}
          className="code"
          value={paste}
          spellCheck={false}
          placeholder={'flowchart TD\n  A[Stimulus] --> B[Response]'}
          aria-label="Mermaid code to open"
          onChange={(e) => {
            setPaste(e.target.value);
            setError(null);
          }}
        />
        {error && <div className="error">{error}</div>}
        <button
          type="button"
          className="primary"
          disabled={!paste.trim()}
          onClick={() => {
            try {
              const res = fromMermaid(paste);
              onImport(res.chart, res.warnings);
              setPaste('');
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          Open this code
        </button>
      </section>
    </div>
  );
}

let mermaidLoader: Promise<typeof import('mermaid').default> | null = null;
let renderCount = 0;

function PlainMermaid({ code }: { code: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    mermaidLoader ??= import('mermaid').then((m) => {
      m.default.initialize({ startOnLoad: false, securityLevel: 'strict' });
      return m.default;
    });
    mermaidLoader
      .then((mermaid) => mermaid.render(`plain-mermaid-${++renderCount}`, code))
      .then(({ svg }) => {
        if (live && host.current) {
          host.current.innerHTML = svg;
          setErr(null);
        }
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [code]);
  return (
    <div className="plain-mermaid">
      <p className="hint">
        This is Mermaid's own layout, used only by the “Mermaid code only” Markdown download. Every other download
        uses ChartDesign's exact layout.
      </p>
      {err ? <div className="error">{err}</div> : <div ref={host} />}
    </div>
  );
}

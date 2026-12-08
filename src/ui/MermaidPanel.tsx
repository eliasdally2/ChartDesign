import { useEffect, useMemo, useRef, useState } from 'react';
import { readCodeEdit } from '../mermaid/codeEdit';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import type { Chart } from '../model/types';
import { Icon } from './controls';
import type { Apply } from './history';

interface Props {
  chart: Chart;
  apply: Apply;
  /** Code pasted in, opened as a new chart. */
  onImport: (chart: Chart, warnings: string[]) => void;
  /** The cursor is to go to the code to paste (Start → Paste Mermaid code); `onPasteFocused` says it has. */
  focusPaste?: boolean;
  onPasteFocused?: () => void;
  onClose: () => void;
}

/**
 * The chart's Mermaid code (Save → Mermaid code…), in a window over the chart
 * that leaves the list in view. The code is kept in step with the chart and
 * can be edited: while it has the cursor, each change that reads as a
 * flowchart changes the chart (typing is one undo step); code that cannot be
 * read says why and changes nothing. Below it, code to paste in and open as a
 * new chart.
 */
export function MermaidCode({ chart, apply, onImport, focusPaste, onPasteFocused, onClose }: Props) {
  const code = useMemo(() => toMermaid(chart), [chart]);
  /** The code as shown: the chart's, or what is being typed while the field has the cursor. */
  const [text, setText] = useState(code);
  const [typing, setTyping] = useState(false);
  /** Code that could not be read stays shown, with why, after the cursor leaves it, until the chart changes. */
  const [held, setHeld] = useState(false);
  const [read, setRead] = useState<{ error?: string; warnings: string[] }>({ warnings: [] });
  const [copied, setCopied] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showPlain, setShowPlain] = useState(false);
  const codeField = useRef<HTMLTextAreaElement>(null);
  const pasteField = useRef<HTMLTextAreaElement>(null);

  // A change made elsewhere (the list, the chart, Undo) shows here unless the code is being typed.
  useEffect(() => {
    if (!typing && !held) setText(code);
  }, [code, typing, held]);
  // …and drops code left that could not be read.
  const lastCode = useRef(code);
  useEffect(() => {
    if (code === lastCode.current) return;
    lastCode.current = code;
    if (!typing) {
      setHeld(false);
      setRead({ warnings: [] });
    }
  }, [code, typing]);
  useEffect(() => {
    if (!focusPaste) return;
    pasteField.current?.focus();
    pasteField.current?.scrollIntoView({ block: 'nearest' });
    onPasteFocused?.();
  }, [focusPaste, onPasteFocused]);

  const edit = (value: string) => {
    setText(value);
    const res = readCodeEdit(value);
    setRead({ error: res.error, warnings: res.warnings });
    if (res.chart) apply(() => res.chart!, 'mermaid');
  };
  const showChartCode = () => {
    setHeld(false);
    setRead({ warnings: [] });
  };

  return (
    <div
      className="dialog code-dialog"
      role="dialog"
      aria-modal="false"
      aria-label="Mermaid code"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="dialog-head">
        <Icon name="code" />
        <b>Mermaid code</b>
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
              codeField.current?.focus();
              codeField.current?.select();
            }
          }}
        >
          <Icon name="copy" /> {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="ghost icon" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      <div className="dialog-body mermaid-panel">
        <section className="panel-section">
          <p className="hint">
            The chart as Mermaid code, in step with it: change the code and the chart changes; change the chart and the code
            follows. Any Mermaid app can draw it; the <code>%% cd:</code> lines let ChartDesign reopen it exactly.
          </p>
          <textarea
            ref={codeField}
            className="code"
            value={text}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label="Mermaid code for this chart"
            onFocus={() => {
              setTyping(true);
              setHeld(false);
            }}
            onBlur={() => {
              setTyping(false);
              // Code that could not be read stays, with why; code that was read gives way to the chart's.
              if (read.error) setHeld(true);
              else setRead({ warnings: [] });
              // Leaving the code finishes the change.
              apply((c) => c);
            }}
            onChange={(e) => edit(e.target.value)}
          />
          {read.error ? (
            <div className="error" role="alert">
              Not read: {read.error} The chart is as it was.
              {held && (
                <button type="button" className="ghost small" onClick={showChartCode}>
                  Show the chart’s code
                </button>
              )}
            </div>
          ) : (
            read.warnings.length > 0 && (
              <ul className="hint code-warnings">
                {read.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )
          )}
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
            Paste a Mermaid flowchart (<code>flowchart TD</code> or <code>graph TD</code>). It replaces the current chart; Undo
            brings the old one back.
          </p>
          <textarea
            ref={pasteField}
            className="code"
            value={paste}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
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

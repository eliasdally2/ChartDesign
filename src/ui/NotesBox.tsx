import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { applyNote, type LinkType, type MedicalNote } from '../ai/extraction';
import { AI_MODEL_NAME, AI_PROVIDER, formatCost, requestCost } from '../ai/model';
import { prepareSource } from '../ai/prepare';
import { capitalizeChart } from '../model/capitals';
import { termList } from '../model/terms';
import type { Chart } from '../model/types';
import { Icon } from './controls';
import type { Apply } from './history';
import type { Prepare, PrepareRun } from './usePrepare';

/** The client refuses longer text with a message saying so. */
const MAX_CHARS = 20000;

interface Props {
  chart: Chart;
  apply: Apply;
  undo: () => void;
  prepare: Prepare;
  hasKey: boolean;
  onSettings: () => void;
  /** The notes should open and take the cursor. */
  wantFocus: boolean;
  onFocused: () => void;
}

/**
 * The notes at the top of the list: the text Prepare reads. Open and large
 * while the list is empty, folded to one line once there is a list. Below it,
 * what Prepare is doing, and what it made.
 */
export function NotesBox({ chart, apply, undo, prepare, hasKey, onSettings, wantFocus, onFocused }: Props) {
  const notes = chart.notes ?? '';
  const empty = chart.rows.every((r) => r.boxes.every((b) => !b.text.trim()));
  /** Opened or folded by hand; until then it is open while the list is empty. */
  const [byHand, setByHand] = useState<boolean | null>(null);
  const open = byHand ?? empty;
  const area = useRef<HTMLTextAreaElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const { run } = prepare;
  const running = run.state === 'running';

  // A new chart starts with its notes open again.
  useEffect(() => {
    if (empty) setByHand(null);
  }, [empty]);
  // Asked to take the cursor: the notes open first, when they are folded.
  useLayoutEffect(() => {
    if (!wantFocus) return;
    if (!open) return setByHand(true);
    area.current?.focus();
    onFocused();
  }, [wantFocus, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // What Prepare is doing shows at the top of the list: bring it into view. Once the list is made, the notes fold away.
  useEffect(() => {
    if (run.state !== 'idle') status.current?.scrollIntoView({ block: 'nearest' });
    if (run.state === 'done') setByHand(null);
  }, [run.state]);

  const source = prepareSource(chart);
  const first = notes.trim().split('\n')[0] ?? '';

  return (
    <div className="notes-wrap">
      {open ? (
        <section className="notes-box" aria-label="Notes">
          <header className="notes-head">
            <Icon name="notes" />
            <b>Notes</b>
            <span className="spacer" />
            {!empty && (
              <button type="button" className="ghost small" onClick={() => setByHand(false)}>
                Hide
              </button>
            )}
          </header>
          <textarea
            ref={area}
            className="notes-input"
            value={notes}
            rows={empty ? 8 : 5}
            spellCheck
            disabled={running}
            aria-label="Notes for Prepare to read"
            placeholder={
              'Paste or write what the chart is about: a paragraph from your notes, a page of a textbook, or a rough list.\n\nThen tap Prepare. The AI reads it and makes the list, the chart’s name and its terms.'
            }
            onChange={(e) => apply((c) => withNotes(c, e.target.value), 'notes')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                prepare.start();
              }
            }}
          />
          {notes.length > MAX_CHARS * 0.8 && (
            <p className={notes.length > MAX_CHARS ? 'error' : 'hint'}>
              {notes.length.toLocaleString()} of {MAX_CHARS.toLocaleString()} characters
              {notes.length > MAX_CHARS ? ': split the text into parts.' : '.'}
            </p>
          )}
          <div className="notes-actions">
            <button type="button" className="primary" disabled={running || !source} onClick={prepare.start}>
              <Icon name="sparkle" /> Prepare
            </button>
            <span className="hint">
              {!hasKey ? (
                <>
                  Uses the AI with your own {AI_PROVIDER} key.{' '}
                  <button type="button" className="link" onClick={onSettings}>
                    Add your key
                  </button>
                </>
              ) : source?.from === 'list' ? (
                'No notes: Prepare reads the list itself, tidies it and fills in its terms.'
              ) : !empty && source ? (
                'Prepare makes the list again from these notes, in place of the one below. Undo brings it back.'
              ) : (
                'Makes the list, the name and the terms. Costs a few cents.'
              )}
            </span>
          </div>
        </section>
      ) : (
        <button type="button" className="notes-fold" aria-expanded={false} onClick={() => setByHand(true)} title="Open the notes: the text Prepare reads">
          <Icon name="notes" />
          <b>Notes</b>
          <span className="notes-first">{first || 'Paste or write text here for Prepare to read'}</span>
          <Icon name="chevron" />
        </button>
      )}

      <div ref={status}>
        {run.state === 'running' && <Running run={run} onStop={prepare.stop} />}
        {run.state === 'failed' && (
          <div className="ai-status failed" role="alert">
            <span className="ai-status-text">{run.message}</span>
            {(run.code === 'key' || run.code === 'network' || run.code === 'credit') && (
              <button type="button" className="small" onClick={onSettings}>
                <Icon name="key" /> AI settings
              </button>
            )}
            {run.code !== 'key' && run.code !== 'refusal' && (
              <button type="button" className="small" onClick={prepare.start}>
                Try again
              </button>
            )}
            <button type="button" className="ghost icon" aria-label="Dismiss" onClick={prepare.dismiss}>
              <Icon name="x" />
            </button>
          </div>
        )}
        {run.state === 'done' && <Result key={run.started} run={run} chart={chart} apply={apply} undo={undo} onClose={prepare.dismiss} />}
      </div>
    </div>
  );
}

/** The chart with these notes, or without the field when they are empty. */
function withNotes(chart: Chart, notes: string): Chart {
  const { notes: _old, ...rest } = chart;
  return notes ? { ...rest, notes } : rest;
}

function Running({ run, onStop }: { run: Extract<PrepareRun, { state: 'running' }>; onStop: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const what = run.from === 'notes' ? 'your notes' : 'the list';
  const n = run.progress.connections;
  return (
    <div className="ai-status" role="status">
      <span className="spinner" aria-hidden />
      <span className="ai-status-text">
        {run.progress.phase === 'thinking' ? `Reading ${what}…` : run.progress.phase === 'writing' ? `Writing the list: ${n} arrow${n === 1 ? '' : 's'} so far…` : `Checking it against ${what}…`}
        <span className="hint"> {Math.round((Date.now() - run.started) / 1000)} s</span>
      </span>
      <button type="button" className="small" onClick={onStop}>
        <Icon name="stop" /> Stop
      </button>
    </div>
  );
}

const SYMBOL: Record<LinkType, string> = { plain: '', stimulates: '⊕', inhibits: '⊖' };
const KIND_LABEL: Record<MedicalNote['kind'], string> = { wrong: 'Looks wrong', missing: 'Missing step', unclear: 'Unclear' };
const count = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** A note's state in this result: applied (with the chart it made), or dismissed. */
type NoteState = { applied: Chart; skipped: string[]; nothing: boolean } | 'dismissed';

/** What Prepare made, what its check put right, and its notes on the text itself. */
function Result({ run, chart, apply, undo, onClose }: { run: Extract<PrepareRun, { state: 'done' }>; chart: Chart; apply: Apply; undo: () => void; onClose: () => void }) {
  const { result, made } = run;
  const [notes, setNotes] = useState<Record<number, NoteState>>({});
  const boxes = made.rows.reduce((n, r) => n + r.boxes.length, 0);
  const terms = termList(made).length;
  const applyOne = (i: number, n: MedicalNote) => {
    const res = applyNote(chart, n);
    // Finished as the history finishes it, so the note's Undo stays offered while this is the chart.
    const next = capitalizeChart(res.chart, true);
    if (next !== chart) apply(() => next);
    setNotes((s) => ({ ...s, [i]: { applied: next, skipped: res.skipped, nothing: next === chart } }));
  };
  const shown = result.notes.map((n, i) => [n, i] as const).filter(([, i]) => notes[i] !== 'dismissed');
  return (
    <div className="ai-result" role="status" aria-label="What Prepare made">
      <div className="ai-result-head">
        <span className="ai-ok">
          <Icon name="check" />
        </span>
        <b className="ai-made">
          Made “{made.name}”: {count(boxes, 'box', 'boxes')}, {count(made.arrows.length, 'arrow')}, {count(terms, 'term')}.
        </b>
        {chart === made && (
          <button
            type="button"
            className="small"
            onClick={() => {
              undo();
              onClose();
            }}
          >
            <Icon name="undo" /> Undo
          </button>
        )}
        <button type="button" className="ghost icon" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {(result.summary || result.progression.length > 0) && (
        <details className="ai-part">
          <summary>
            <b>What the AI understood</b>
          </summary>
          {result.summary && <p className="ai-summary">{result.summary}</p>}
          {result.progression.length > 0 && (
            <ol className="ai-progression" aria-label="The steps, in order">
              {result.progression.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          )}
        </details>
      )}
      {result.fixes.length > 0 && (
        <details className="ai-part ai-fixes">
          <summary>
            <b>Put right by the check</b> <span className="hint">({result.fixes.length})</span>
          </summary>
          <ul>
            {result.fixes.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </details>
      )}
      {shown.length > 0 && (
        <div className="ai-part ai-notes" role="group" aria-label="Medical notes">
          <b>Medical notes</b>
          <span className="hint">On the text itself. Nothing changes unless you apply it.</span>
          {shown.map(([n, i]) => {
            const st = notes[i];
            const done = st && st !== 'dismissed' ? st : null;
            const hasChange = n.change.add.length + n.change.remove.length > 0;
            return (
              <div key={i} className={`ai-note ${n.kind}`}>
                <div className="ai-note-text">
                  <span className={`note-kind ${n.kind}`}>{KIND_LABEL[n.kind]}</span> {n.text}
                </div>
                {hasChange && (
                  <ul className="note-change">
                    {n.change.add.map((a, k) => (
                      <li key={`a${k}`}>
                        Add <span className="ai-box">{a.cause}</span>
                        <span className={`ai-arrow ${a.type}`}>
                          →{SYMBOL[a.type] && ` ${SYMBOL[a.type]}`}
                          {a.label && <span className="ai-label"> {a.label}</span>}
                        </span>
                        <span className="ai-box">{a.effect}</span>
                      </li>
                    ))}
                    {n.change.remove.map((r, k) => (
                      <li key={`r${k}`}>
                        Take out <span className="ai-box">{r.cause}</span>
                        <span className="ai-arrow">→</span>
                        <span className="ai-box">{r.effect}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="ai-note-actions">
                  {done ? (
                    <>
                      <span className="hint">
                        {done.nothing ? 'Nothing to change: the chart does not have these connections.' : 'Applied.'}
                        {!done.nothing && done.skipped.length > 0 && ` Not in the chart, so not taken out: ${done.skipped.join('; ')}.`}
                      </span>
                      {!done.nothing && chart === done.applied && (
                        <button
                          type="button"
                          className="small ghost"
                          onClick={() => {
                            undo();
                            setNotes((s) => {
                              const next = { ...s };
                              delete next[i];
                              return next;
                            });
                          }}
                        >
                          <Icon name="undo" /> Undo
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {hasChange && (
                        <button type="button" className="small primary" onClick={() => applyOne(i, n)}>
                          Apply
                        </button>
                      )}
                      <button type="button" className="small ghost" onClick={() => setNotes((s) => ({ ...s, [i]: 'dismissed' }))}>
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="hint ai-meta">
        {AI_MODEL_NAME} · written and checked · {Math.round(run.seconds)} s · about {formatCost(requestCost(result.inputTokens, result.outputTokens))}
      </p>
    </div>
  );
}

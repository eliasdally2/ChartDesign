import { useEffect, useRef, useState } from 'react';
import { applyNote, type LinkType, type MedicalNote } from '../ai/extraction';
import { AI_MODEL_NAME, AI_PROVIDER, formatCost, requestCost } from '../ai/model';
import { inPage } from '../page';
import { prepareSource } from '../ai/prepare';
import { capitalizeChart } from '../model/capitals';
import { termList } from '../model/terms';
import type { Chart } from '../model/types';
import { Icon } from './controls';
import type { Apply } from './history';
import { useCaseStyle } from './stored';
import type { Ask, AskRun } from './useAsk';

/** The client refuses longer text with a message saying so. */
const MAX_CHARS = 20000;

interface Props {
  chart: Chart;
  apply: Apply;
  undo: () => void;
  ask: Ask;
  hasKey: boolean;
  onSettings: () => void;
  /** Opens the picture picker: a chart read from a photo or a screenshot. */
  onPicture: () => void;
  /** The cursor is to go to the notes (Start → From notes); `onNotesFocused` says it has. */
  focusNotes?: boolean;
  onNotesFocused?: () => void;
}

/**
 * The Ask AI box at the top of the list. Its notes: the text the AI reads to
 * make the chart, or to make it again from the chart and the notes (open and
 * large while the list is empty, folded to one line once there is a list).
 * A change in a sentence. A chart from a picture. Below it, what the AI is
 * doing, and what its answer changed, with Keep and Undo.
 */
export function AskBox({ chart, apply, undo, ask, hasKey, onSettings, onPicture, focusNotes, onNotesFocused }: Props) {
  const notes = chart.notes ?? '';
  const empty = chart.rows.every((r) => r.boxes.every((b) => !b.text.trim()));
  /** Opened or folded by hand; until then it is open while the list is empty. */
  const [byHand, setByHand] = useState<boolean | null>(null);
  const open = byHand ?? empty;
  const [change, setChange] = useState('');
  const status = useRef<HTMLDivElement>(null);
  const notesField = useRef<HTMLTextAreaElement>(null);
  const { run } = ask;
  const running = run.state === 'running';

  // A new chart starts with its notes open again.
  useEffect(() => {
    if (empty) setByHand(null);
  }, [empty]);
  // What the AI is doing shows at the top of the list: bring it into view. Once the chart is made, the notes fold away.
  useEffect(() => {
    if (run.state !== 'idle') status.current?.scrollIntoView({ block: 'nearest' });
    if (run.state === 'done') setByHand(null);
  }, [run.state]);

  useEffect(() => {
    if (!focusNotes) return;
    setByHand(true);
    const t = requestAnimationFrame(() => {
      notesField.current?.focus();
      notesField.current?.scrollIntoView({ block: 'nearest' });
      onNotesFocused?.();
    });
    return () => cancelAnimationFrame(t);
  }, [focusNotes, onNotesFocused]);

  const source = prepareSource(chart);
  const first = notes.trim().split('\n')[0] ?? '';
  const sendChange = () => {
    if (change.trim() && !running) ask.askChange(change);
  };

  return (
    <div className="notes-wrap">
      <section className="notes-box ask-box" aria-label="Ask AI">
        <header className="notes-head">
          <Icon name="sparkle" />
          <b>Ask AI</b>
          <span className="spacer" />
          {open && !empty && (
            <button type="button" className="ghost small" onClick={() => setByHand(false)}>
              Hide notes
            </button>
          )}
          <button
            type="button"
            className="ghost icon"
            aria-label="Chart from a picture"
            title="Chart from a picture: a photo or screenshot of a chart, read by the AI into one you can edit"
            disabled={running}
            onClick={onPicture}
          >
            <Icon name="picture" />
          </button>
        </header>
        {open ? (
          <>
            <textarea
              ref={notesField}
              className="notes-input"
              value={notes}
              rows={empty ? 8 : 5}
              spellCheck
              disabled={running}
              aria-label="Notes for the AI to read"
              placeholder={
                'Paste or write what the chart is about: a paragraph from your notes, a page of a textbook, or a rough list.\n\nThen tap Ask. The AI reads it and makes the chart, its name and its terms.'
              }
              onChange={(e) => apply((c) => withNotes(c, e.target.value), 'notes')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  ask.askNotes();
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
              <button type="button" className="primary" disabled={running || !source} onClick={ask.askNotes}>
                <Icon name="sparkle" /> Ask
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
                  'No notes: Ask reads the list itself, tidies it and fills in its terms.'
                ) : !empty && source ? (
                  'Ask makes the chart again from the chart and these notes; boxes may move. Undo brings it back.'
                ) : (
                  'Makes the chart, its name and its terms. Costs a few cents.'
                )}
              </span>
            </div>
          </>
        ) : (
          <button type="button" className="notes-fold" aria-expanded={false} onClick={() => setByHand(true)} title="Open the notes: the text the AI reads">
            <Icon name="notes" />
            <b>Notes</b>
            <span className="notes-first">{first || 'Paste or write text here for the AI to read'}</span>
            <Icon name="chevron" />
          </button>
        )}
        {!empty && (
          <form
            className="ask-change"
            onSubmit={(e) => {
              e.preventDefault();
              sendChange();
            }}
          >
            <input
              value={change}
              aria-label="Change the chart"
              placeholder="Change the chart… (make cortisol inhibit CRH)"
              enterKeyHint="send"
              disabled={running}
              onChange={(e) => setChange(e.target.value)}
            />
            <button type="submit" disabled={running || !change.trim()}>
              Change
            </button>
          </form>
        )}
      </section>

      <div ref={status}>
        {run.state === 'running' && <Running run={run} onStop={ask.stop} />}
        {run.state === 'failed' && (
          <div className="ai-status failed" role="alert">
            <span className="ai-status-text">{run.message}</span>
            {(run.code === 'key' || run.code === 'network' || run.code === 'credit') && (
              <button type="button" className="small" onClick={onSettings}>
                <Icon name="key" /> AI settings
              </button>
            )}
            {run.code !== 'key' && run.code !== 'refusal' && (
              <button type="button" className="small" onClick={() => (run.what === 'notes' ? ask.askNotes() : ask.askChange(run.text))}>
                Try again
              </button>
            )}
            <button type="button" className="ghost icon" aria-label="Dismiss" onClick={ask.dismiss}>
              <Icon name="x" />
            </button>
          </div>
        )}
        {run.state === 'done' && (
          <Result
            key={run.started}
            run={run}
            chart={chart}
            apply={apply}
            undo={undo}
            onUndo={ask.dismiss}
            onKeep={() => {
              setChange('');
              ask.keep();
            }}
          />
        )}
      </div>
    </div>
  );
}

/** The chart with these notes, or without the field when they are empty. */
function withNotes(chart: Chart, notes: string): Chart {
  const { notes: _old, ...rest } = chart;
  return notes ? { ...rest, notes } : rest;
}

function Running({ run, onStop }: { run: Extract<AskRun, { state: 'running' }>; onStop: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const what = run.from === 'notes' ? 'your notes' : 'the list';
  const n = run.progress.connections;
  const text =
    run.what === 'change'
      ? 'Changing the chart…'
      : run.progress.phase === 'thinking'
        ? `Reading ${what}…`
        : run.progress.phase === 'writing'
          ? `Writing the chart: ${n} arrow${n === 1 ? '' : 's'} so far…`
          : `Checking it against ${what}…`;
  return (
    <div className="ai-status" role="status">
      <span className="spinner" aria-hidden />
      <span className="ai-status-text">
        {text}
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

/** What the answer changed, with Keep and Undo; for notes, what the AI understood, what its check put right, and its notes on the text. */
function Result({
  run,
  chart,
  apply,
  undo,
  onUndo,
  onKeep,
}: {
  run: Extract<AskRun, { state: 'done' }>;
  chart: Chart;
  apply: Apply;
  undo: () => void;
  onUndo: () => void;
  onKeep: () => void;
}) {
  const { after } = run;
  const [style] = useCaseStyle();
  const [notes, setNotes] = useState<Record<number, NoteState>>({});
  const applyOne = (i: number, n: MedicalNote) => {
    const res = applyNote(chart, n);
    // Finished as the history finishes it, so the note's Undo stays offered while this is the chart.
    const next = capitalizeChart(res.chart, true, undefined, style);
    if (next !== chart) apply(() => next);
    setNotes((s) => ({ ...s, [i]: { applied: next, skipped: res.skipped, nothing: next === chart } }));
  };
  const result = run.result;
  const shown = (result?.notes ?? []).map((n, i) => [n, i] as const).filter(([, i]) => notes[i] !== 'dismissed');
  return (
    <div className="ai-result" role="status" aria-label="What the AI did">
      <div className="ai-result-head">
        <span className="ai-ok">
          <Icon name="check" />
        </span>
        <b className="ai-made">{run.describe}.</b>
        {chart === after && after !== run.before && (
          <button
            type="button"
            className="small"
            onClick={() => {
              undo();
              onUndo();
            }}
          >
            <Icon name="undo" /> Undo
          </button>
        )}
        <button type="button" className="small primary" onClick={onKeep}>
          Keep
        </button>
      </div>
      {run.summary && <p className="ai-summary">{run.summary}</p>}
      {!!run.skipped?.length && <p className="hint">Not made: {run.skipped.join('; ')}.</p>}
      {result && (
        <p className="hint ai-total">
          “{after.name}”: {count(after.rows.reduce((n, r) => n + r.boxes.length, 0), 'box', 'boxes')}, {count(after.arrows.length, 'arrow')},{' '}
          {count(termList(after).length, 'term')}.
        </p>
      )}
      {result && (result.summary || result.progression.length > 0) && (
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
      {result && result.fixes.length > 0 && (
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
        {AI_MODEL_NAME} · {result ? 'written and checked' : 'one request'} · {Math.round(run.seconds)} s{inPage() ? '' : ` · about ${formatCost(requestCost(run.inputTokens, run.outputTokens))}`}
      </p>
    </div>
  );
}

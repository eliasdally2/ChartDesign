import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AIErrorCode, ExtractResult, Progress } from '../ai/client';
import {
  applyExtraction,
  applyNote,
  isBlankChart,
  orderedConnections,
  type Applied,
  type Extraction,
  type LinkType,
  type MedicalNote,
} from '../ai/extraction';
import { FIXTURES } from '../ai/fixtures';
import { AI_MODEL_NAME, AI_PROVIDER, formatCost, requestCost } from '../ai/model';
import type { FixtureRun } from '../ai/selftest';
import { termList, type KnownTerm } from '../model/terms';
import type { Chart } from '../model/types';
import { Icon } from './controls';
import type { Apply } from './history';
import { API_KEY_STORE, OLD_KEY_STORES, PARAGRAPH_STORE, useStored, writeStored } from './stored';

type Mode = 'replace' | 'add';

type Run =
  | { state: 'idle' }
  | { state: 'running'; mode: Mode; started: number; progress: Progress; ctrl: AbortController }
  | { state: 'done'; mode: Mode; started: number; result: ExtractResult; applied: Applied; seconds: number; wasBlank: boolean }
  | { state: 'failed'; mode: Mode; message: string; code: AIErrorCode };

const EXAMPLE = FIXTURES[0].paragraph;
const KEYS_URL = 'https://platform.openai.com/api-keys';
/** The client refuses longer text with a message saying so. */
const MAX_CHARS = 20000;

/** The chart's terms, for the AI to reuse: none from a blank chart's placeholder box. */
function knownTerms(chart: Chart): KnownTerm[] {
  const blank = isBlankChart(chart);
  return termList(chart)
    .filter((t) => !(blank && t.source === 'chart'))
    .map((t) => ({ text: t.text, meaning: t.meaning, other: t.other }));
}

interface Props {
  chart: Chart;
  apply: Apply;
  undo: () => void;
  /** Opens another tab to edit what was made. */
  goTo: (tab: 'rows' | 'nl') => void;
  /** Changes when the paragraph field should take focus (from the start screen). */
  focusRequest: number;
  /** A request is running, or has stopped. */
  onRunning: (running: boolean) => void;
  /** A request finished while another tab may be open: a line to show. */
  onFinished: (text: string, error?: boolean) => void;
}

/**
 * The AI tab: a paragraph in, a chart out. OpenAI's model reads the
 * paragraph, names its terms (reusing the chart's own), writes out its steps,
 * builds the chart from them, and then checks the chart against the paragraph.
 * The chart goes in through its lines, so it can be changed in Build, in
 * Lines, or on the chart like anything else; medical notes wait to be applied.
 */
export function AIPanel({ chart, apply, undo, goTo, focusRequest, onRunning, onFinished }: Props) {
  const [apiKey, setApiKey] = useStored(API_KEY_STORE);
  const [text, setText] = useStored(PARAGRAPH_STORE);
  const [run, setRun] = useState<Run>({ state: 'idle' });
  const [keyOpen, setKeyOpen] = useState(false);
  const [, tick] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  // The chart as it is when an answer arrives, which may be after edits made while waiting.
  const latest = useRef(chart);
  latest.current = chart;
  const blank = isBlankChart(chart);
  const running = run.state === 'running';

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  // A key saved for the earlier AI provider is not sent anywhere else.
  useEffect(() => OLD_KEY_STORES.forEach((k) => writeStored(k, '')), []);

  // A new key: an error about the old one no longer applies.
  useEffect(() => {
    setRun((r) => (r.state === 'failed' ? { state: 'idle' } : r));
  }, [apiKey]);

  useEffect(() => {
    if (!focusRequest) return;
    (apiKey ? area.current : keyInput.current)?.focus();
  }, [focusRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (mode: Mode) => {
    if (running || !text.trim()) return;
    if (!apiKey) {
      setKeyOpen(true);
      keyInput.current?.focus();
      return;
    }
    const ctrl = new AbortController();
    const started = Date.now();
    setRun({ state: 'running', mode, started, progress: { phase: 'thinking', connections: 0 }, ctrl });
    onRunning(true);
    try {
      const { extractChart } = await import('../ai/client');
      const result = await extractChart(text, {
        apiKey,
        signal: ctrl.signal,
        terms: knownTerms(latest.current),
        onProgress: (progress) => setRun((r) => (r.state === 'running' && r.ctrl === ctrl ? { ...r, progress } : r)),
      });
      const before = latest.current;
      const wasBlank = isBlankChart(before);
      const applied = applyExtraction(before, result.extraction, mode, result.terms);
      apply(() => applied.chart);
      setRun({ state: 'done', mode, started, result, applied, seconds: (Date.now() - started) / 1000, wasBlank });
      onFinished(summary(mode, wasBlank, applied, result.extraction));
    } catch (e) {
      const err = e as Error & { code?: AIErrorCode };
      const code: AIErrorCode = err.code ?? 'other';
      setRun({ state: 'failed', mode, message: err.message || String(e), code });
      if (code !== 'aborted') onFinished(err.message, true);
    } finally {
      onRunning(false);
    }
  };

  const stop = () => run.state === 'running' && run.ctrl.abort();
  const keyMissing = !apiKey;
  const showKeyForm = keyMissing || keyOpen;

  return (
    <div className="ai-panel">
      {showKeyForm && keyMissing && <KeyForm apiKey={apiKey} setApiKey={setApiKey} onDone={() => setKeyOpen(false)} inputRef={keyInput} />}

      <section className="panel-section">
        <header className="row-head">
          <Icon name="sparkle" />
          <span className="row-title">Chart from your notes</span>
        </header>
        <p className="hint">
          Paste a paragraph from your notes. The AI ({AI_PROVIDER}’s {AI_MODEL_NAME}) reads it, lists its terms and steps, and
          builds the chart from them: each cause joined to its effect, green ⊕ when it stimulates, red ⊖ when it inhibits, with a
          label where the text says how. Then it checks the chart against your paragraph. It uses the words in your Terms for
          the same things, so they join the boxes already there. The chart appears on the right, ready to edit.
        </p>
        <textarea
          ref={area}
          className="ai-input"
          value={text}
          spellCheck
          aria-label="Paragraph to make a chart from"
          placeholder={`For example:\n\n${EXAMPLE}`}
          disabled={running}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              go('replace');
            }
          }}
        />
        {text.length > MAX_CHARS * 0.8 && (
          <p className={text.length > MAX_CHARS ? 'error' : 'hint'}>
            {text.length.toLocaleString()} of {MAX_CHARS.toLocaleString()} characters
            {text.length > MAX_CHARS ? ': split the text into parts.' : '.'}
          </p>
        )}
        <div className="ai-actions">
          <button
            type="button"
            className="primary big"
            disabled={running || !text.trim() || keyMissing}
            title={blank ? 'Make the chart from this paragraph' : 'Make a new chart from this paragraph, in place of the one on the right (Undo brings it back)'}
            onClick={() => go('replace')}
          >
            <Icon name="sparkle" /> Make chart
          </button>
          {!blank && (
            <button
              type="button"
              className="big"
              disabled={running || !text.trim() || keyMissing}
              title="Add the boxes and arrows to the chart on the right; a box with the same text as one already there becomes that box"
              onClick={() => go('add')}
            >
              <Icon name="plus" /> Add to chart
            </button>
          )}
          <span className="spacer" />
          {text.trim() ? (
            <button type="button" className="ghost small" disabled={running} onClick={() => setText('')}>
              Clear
            </button>
          ) : (
            <button type="button" className="ghost small" onClick={() => setText(EXAMPLE)}>
              Try an example
            </button>
          )}
        </div>
        {keyMissing ? (
          <p className="hint">Connect to {AI_PROVIDER} above to start.</p>
        ) : (
          !blank &&
          run.state === 'idle' && (
            <p className="hint">
              <b>Make chart</b> replaces the chart on the right (Undo brings it back). <b>Add to chart</b> adds to it, joining
              boxes with the same text.
            </p>
          )
        )}

        {run.state === 'running' && (
          <div className="ai-status" role="status">
            <span className="spinner" aria-hidden />
            <span className="ai-status-text">
              {run.progress.phase === 'thinking'
                ? 'Reading the paragraph…'
                : run.progress.phase === 'writing'
                  ? `Writing the chart: ${run.progress.connections} connection${run.progress.connections === 1 ? '' : 's'} so far…`
                  : 'Checking it against your paragraph…'}
              <span className="hint"> {Math.round((Date.now() - run.started) / 1000)} s</span>
            </span>
            <span className="spacer" />
            <button type="button" className="small" onClick={stop}>
              <Icon name="stop" /> Stop
            </button>
          </div>
        )}

        {run.state === 'failed' && (
          <div className={`ai-status ${run.code === 'aborted' ? '' : 'failed'}`} role={run.code === 'aborted' ? 'status' : 'alert'}>
            <span className="ai-status-text">{run.message}</span>
            <span className="spacer" />
            {(run.code === 'key' || run.code === 'network') && (
              <button type="button" className="small" onClick={() => setKeyOpen(true)}>
                <Icon name="key" /> Change key
              </button>
            )}
            {run.code !== 'key' && run.code !== 'refusal' && (
              <button type="button" className="small" onClick={() => go(run.mode)}>
                Try again
              </button>
            )}
          </div>
        )}

        {run.state === 'done' && (
          <Result
            key={run.started}
            run={run}
            chart={chart}
            apply={apply}
            undo={undo}
            canUndo={chart === run.applied.chart}
            onUndo={() => {
              undo();
              setRun({ state: 'idle' });
            }}
            goTo={goTo}
          />
        )}
      </section>

      {!keyMissing &&
        (keyOpen ? (
          <KeyForm apiKey={apiKey} setApiKey={setApiKey} onDone={() => setKeyOpen(false)} inputRef={keyInput} />
        ) : (
          <div className="ai-key-line hint">
            <Icon name="key" />
            <span>
              API key saved in this browser: <code>{maskKey(apiKey)}</code>
            </span>
            <button type="button" className="ghost small" onClick={() => setKeyOpen(true)}>
              Change
            </button>
            <button
              type="button"
              className="ghost small danger"
              onClick={() => {
                setApiKey('');
                setKeyOpen(false);
              }}
            >
              Forget key
            </button>
          </div>
        ))}

      <SelfTest apiKey={apiKey} apply={apply} />
    </div>
  );
}

function summary(mode: Mode, wasBlank: boolean, a: Applied, ex: Extraction): string {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  if (mode === 'replace' || wasBlank) {
    return `Made “${a.chart.name || ex.title}”: ${n(a.newBoxes, 'box', 'boxes')} and ${n(a.newArrows, 'arrow')}.`;
  }
  const joined = a.sharedBoxes ? `, joined to ${n(a.sharedBoxes, 'box', 'boxes')} already in the chart` : '';
  return `Added ${n(a.newBoxes, 'box', 'boxes')} and ${n(a.newArrows, 'arrow')}${joined}.`;
}

const SYMBOL: Record<LinkType, string> = { plain: '', stimulates: '⊕', inhibits: '⊖' };

const KIND_LABEL: Record<MedicalNote['kind'], string> = { wrong: 'Looks wrong', missing: 'Missing step', unclear: 'Unclear' };

/** A note's state in this result: applied (with the chart it made), or dismissed. */
type NoteState = { applied: Chart; skipped: string[]; nothing: boolean } | 'dismissed';

function Result({
  run,
  chart,
  apply,
  undo,
  canUndo,
  onUndo,
  goTo,
}: {
  run: Extract<Run, { state: 'done' }>;
  chart: Chart;
  apply: Apply;
  undo: () => void;
  canUndo: boolean;
  onUndo: () => void;
  goTo: (tab: 'rows' | 'nl') => void;
}) {
  const { result, applied } = run;
  const [notes, setNotes] = useState<Record<number, NoteState>>({});
  const ex = result.extraction;
  const textOf = new Map(ex.boxes.map((b) => [b.id, b.text]));
  const linked = new Set(ex.connections.flatMap((c) => [c.cause, c.effect]));
  const alone = ex.boxes.filter((b) => !linked.has(b.id));
  const links = orderedConnections(ex);
  const applyOne = (i: number, n: MedicalNote) => {
    const res = applyNote(chart, n);
    if (res.chart !== chart) apply(() => res.chart);
    setNotes((s) => ({ ...s, [i]: { applied: res.chart, skipped: res.skipped, nothing: res.chart === chart } }));
  };
  const shown = result.notes.map((n, i) => [n, i] as const).filter(([, i]) => notes[i] !== 'dismissed');
  return (
    <div className="ai-result" role="status">
      <div className="ai-result-head">
        <span className="ai-ok">
          <Icon name="check" />
        </span>
        <b>{summary(run.mode, run.wasBlank, applied, ex)}</b>
      </div>
      {result.summary && <p className="ai-summary">{result.summary}</p>}
      {result.progression.length > 0 && (
        <div className="ai-part">
          <b>How it goes</b>
          <ol className="ai-progression" aria-label="The steps, in order">
            {result.progression.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      )}
      <details className="ai-part">
        <summary>
          <b>The connections</b> <span className="hint">({links.length})</span>
        </summary>
        <ol className="ai-links" aria-label="Connections found">
          {links.map((c, i) => (
            <li key={i}>
              <span className="ai-box">{textOf.get(c.cause)}</span>
              <span className={`ai-arrow ${c.type}`}>
                →{SYMBOL[c.type] && ` ${SYMBOL[c.type]}`}
                {c.label && <span className="ai-label"> {c.label}</span>}
              </span>
              <span className="ai-box">{textOf.get(c.effect)}</span>
            </li>
          ))}
        </ol>
      </details>
      {alone.length > 0 && <p className="hint">Also a box on its own: {alone.map((b) => b.text).join(', ')}.</p>}
      {result.matched.length > 0 && (
        <ul className="ai-matched">
          {result.matched.map((m, i) => (
            <li key={i}>
              Used your term <b>{m.to}</b> for “{m.from}”.
            </li>
          ))}
          <li className="hint">Not the same thing? Change what it stands for or its other names in the Terms tab.</li>
        </ul>
      )}
      <div className="ai-part ai-fixes">
        <b>Fixed by the check</b>
        {result.fixes.length ? (
          <ul>
            {result.fixes.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        ) : (
          <span className="hint">Nothing: the chart matched your paragraph.</span>
        )}
      </div>
      {shown.length > 0 && (
        <div className="ai-part ai-notes" role="group" aria-label="Medical notes">
          <b>Medical notes</b>
          <span className="hint">On the paragraph itself. Nothing changes unless you apply it.</span>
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
      {result.problems.length > 0 && (
        <details className="ai-problems">
          <summary className="hint">
            Tidied {result.problems.length} thing{result.problems.length === 1 ? '' : 's'} in the answer
          </summary>
          <ul className="hint">
            {result.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="ai-result-actions">
        <button type="button" onClick={() => goTo('rows')}>
          <Icon name="build" /> Edit in Build
        </button>
        <button type="button" onClick={() => goTo('nl')}>
          <Icon name="lines" /> Edit as lines
        </button>
        {canUndo && (
          <button type="button" className="ghost" onClick={onUndo}>
            <Icon name="undo" /> Undo
          </button>
        )}
      </div>
      <p className="hint ai-meta">
        {AI_MODEL_NAME} · written and checked · {Math.round(run.seconds)} s · about {formatCost(requestCost(result.inputTokens, result.outputTokens))}
      </p>
    </div>
  );
}

function maskKey(k: string): string {
  return k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '…';
}

function KeyForm({
  apiKey,
  setApiKey,
  onDone,
  inputRef,
}: {
  apiKey: string;
  setApiKey: (k: string) => void;
  onDone: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const [draft, setDraft] = useState('');
  const clean = draft.replace(/\s+/g, '');
  const save = () => {
    if (!clean) return;
    setApiKey(clean);
    setDraft('');
    onDone();
  };
  return (
    <section className="panel-section ai-key" aria-label={apiKey ? 'Change the API key' : `Connect to ${AI_PROVIDER}`}>
      <header className="row-head">
        <Icon name="key" />
        <span className="row-title">{apiKey ? 'Change the API key' : `Connect to ${AI_PROVIDER}`}</span>
      </header>
      <ol className="ai-steps">
        <li>
          Sign in at{' '}
          <a href={KEYS_URL} target="_blank" rel="noreferrer">
            platform.openai.com
          </a>{' '}
          and make an API key (API keys → Create new secret key).
        </li>
        <li>The account needs credit: add some under Settings → Billing. Each chart costs a few US cents.</li>
        <li>Paste the key here and save it.</li>
      </ol>
      {/* Not a <form>: Safari offers to save a password when a form with a password field is sent. */}
      <div className="ai-key-row">
        <input
          ref={inputRef}
          type="password"
          value={draft}
          placeholder="sk-…"
          aria-label="OpenAI API key"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            }
          }}
        />
        <button type="button" className="primary" disabled={!clean} onClick={save}>
          Save key
        </button>
        {apiKey && (
          <button type="button" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
      {clean && <KeyWarning keyText={clean} />}
      <p className="hint">
        The key is kept in this browser on this device, and is sent only to OpenAI’s API (api.openai.com) when you make
        a chart. The cost of each chart is shown after it, and is taken from your OpenAI credit. On a shared device, use
        Forget key when you are done.
      </p>
    </section>
  );
}

/** A word when a pasted key does not look like an OpenAI key. */
function KeyWarning({ keyText }: { keyText: string }) {
  if (keyText.startsWith('sk-ant-')) {
    return <p className="error">This is an Anthropic (Claude) key. The AI tab now uses OpenAI: make a key at platform.openai.com.</p>;
  }
  if (!keyText.startsWith('sk-')) return <p className="error">OpenAI API keys start with “sk-”. Check that it is copied in full.</p>;
  return null;
}

type SelfTestModule = typeof import('../ai/selftest');

/** Sends the test paragraphs and shows how each answer scored. */
function SelfTest({ apiKey, apply }: { apiKey: string; apply: Apply }) {
  const [runs, setRuns] = useState<FixtureRun[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const mod = useRef<SelfTestModule | null>(null);

  const start = async () => {
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setCopied(false);
    try {
      mod.current ??= await import('../ai/selftest');
      await mod.current.runSelfTest({ apiKey, signal: c.signal, onUpdate: setRuns });
    } finally {
      setBusy(false);
    }
  };

  const done = runs?.filter((r) => r.state !== 'running') ?? [];
  const passed = done.filter((r) => r.score?.pass).length;
  const checks = done.reduce((s, r) => s + (r.score?.passed ?? 0), 0);
  const total = done.reduce((s, r) => s + (r.score?.total ?? 0), 0);

  return (
    <details className="panel-section ai-test">
      <summary>
        <span className="row-title">Check the AI’s answers</span>
      </summary>
      <p className="hint">
        Sends {FIXTURES.length} test paragraphs (stress hormones, blood pressure, insulin, inflammation, and one with a term the chart
        already has) and checks each answer: every key step is a box, each cause leads to its effect with the right sign, the
        chart’s own terms are used, and nothing is added that the text does not say. It costs about as much as {FIXTURES.length} charts.
      </p>
      <div className="ai-actions">
        <button type="button" disabled={!apiKey || busy} onClick={start}>
          <Icon name="check" /> {runs ? 'Run the check again' : 'Run the check'}
        </button>
        {busy && (
          <button type="button" className="small" onClick={() => ctrl.current?.abort()}>
            <Icon name="stop" /> Stop
          </button>
        )}
        {!apiKey && <span className="hint">Needs your API key.</span>}
        <span className="spacer" />
        {!busy && runs && mod.current && (
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              navigator.clipboard?.writeText(mod.current!.selfTestReport(runs)).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
          >
            <Icon name="copy" /> {copied ? 'Copied' : 'Copy report'}
          </button>
        )}
      </div>
      {runs && !busy && done.length === runs.length && (
        <p className={passed === runs.length ? 'ai-pass' : 'ai-fail'} role="status">
          {passed === runs.length ? 'All' : `${passed} of`} {runs.length} answers passed every check ({checks}/{total} checks).
        </p>
      )}
      {runs && (
        <ul className="ai-runs">
          {runs.map((r) => (
            <li key={r.fixture.id} className={`ai-run ${r.state}`}>
              <div className="ai-run-head">
                {r.state === 'running' ? (
                  <span className="spinner" aria-label="Running" />
                ) : (
                  <span className={r.score?.pass ? 'ai-ok' : 'ai-bad'} aria-label={r.score?.pass ? 'Passed' : 'Did not pass'}>
                    <Icon name={r.score?.pass ? 'check' : 'x'} />
                  </span>
                )}
                <b>{r.fixture.title}</b>
                {r.score && (
                  <span className="hint">
                    {r.score.passed}/{r.score.total} checks · {Math.round(r.seconds ?? 0)} s
                  </span>
                )}
                <span className="spacer" />
                {r.result && (
                  <button
                    type="button"
                    className="ghost small"
                    title="Put this answer in the chart on the right (Undo brings your chart back)"
                    onClick={() => apply((c) => applyExtraction(c, r.result!.extraction, 'replace').chart)}
                  >
                    Show chart
                  </button>
                )}
              </div>
              {r.error && <p className="error">{r.error}</p>}
              {r.score && (
                <details>
                  <summary className="hint">The checks</summary>
                  <ul className="ai-checks">
                    {r.score.checks.map((c, i) => (
                      <li key={i} className={c.pass ? 'pass' : 'fail'}>
                        {c.pass ? '✓' : '✗'} {c.name} <span className="hint">— {c.detail}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { boxAtCaret, boxKey, buildFromNL, continueLine, currentLines, nlSignature, pairKey, withNewBelow, type Dir, type NLBuild, type NLEdgeInfo, type NLSettings } from '../model/nl';
import { duplicateTexts, joinSameText } from '../model/terms';
import { emptyChart } from '../model/ops';
import type { Chart, NaturalText } from '../model/types';
import { Icon } from './controls';
import type { Apply } from './history';
import { TermSuggest, useTyping } from './TermSuggest';

const FIRST_BOX = emptyChart().rows[0].boxes[0].text;

/** A chart with nothing in it yet (as New leaves it): lines typed now replace it without asking. */
function isBlank(c: Chart): boolean {
  const boxes = c.rows.flatMap((r) => r.boxes);
  return !c.arrows.length && boxes.length <= 1 && boxes.every((b) => !b.text.trim() || b.text === FIRST_BOX);
}

/** The lines for a chart: as typed, or written from the chart when it was changed elsewhere. */
function linesOf(c: Chart): NaturalText {
  if (!c.nl && isBlank(c)) return { text: '', sig: nlSignature(c) };
  return currentLines(c);
}

const settingsOf = (nl: NaturalText): NLSettings => ({ rows: nl.rows, dirs: nl.dirs, newBelow: nl.newBelow });

/** Builds the chart from new lines or settings, keeping what it can of `c`. */
function rebuild(c: Chart, text: string, settings: NLSettings): Chart {
  const prev = linesOf(c);
  const res = buildFromNL(text, settings, c, prev.text);
  if (res.chart) return res.chart;
  // No boxes in the lines: one empty box, as in a new chart.
  const { sideBoxes: _s, nl: _n, ...rest } = c;
  const blank: Chart = { ...rest, rows: [{ id: 'r1', boxes: [{ id: 'n1', text: '', style: {} }] }], arrows: [] };
  return { ...blank, nl: { text, sig: nlSignature(blank) } };
}

/** Where new boxes go, for lines typed from now on (nothing drawn moves). */
function setNewBelow(c: Chart, on: boolean): Chart {
  const cur = linesOf(c);
  return rebuild(c, cur.text, withNewBelow(cur.text, settingsOf(cur), c, on));
}

const INSERTS = [
  { label: '→', text: '→', title: 'Arrow: the box before it points at the box after it' },
  { label: '(stimulate)', text: '(stimulate)', title: 'Green arrow with ⊕', cls: 'positive' },
  { label: '(inhibit)', text: '(inhibit)', title: 'Red arrow with ⊖', cls: 'negative' },
  { label: '(label: …)', text: '(label: )', title: 'A label on the arrow', back: 1 },
];

const EXAMPLE = 'High blood glucose → Insulin release\nInsulin release → (stimulate: GLUT4) Glucose uptake\nInsulin release → (inhibit) Hepatic glucose output\nGlucose uptake → Blood glucose falls\nBlood glucose falls → (inhibit) Insulin release';

/** Plain lines such as "a → (stimulate) b" that build the chart as they are typed. */
export function NaturalLanguagePanel({ chart, apply, onAI }: { chart: Chart; apply: Apply; onAI: () => void }) {
  const nl = useMemo(() => linesOf(chart), [chart]);
  // The help is open to start with while there are no lines; after that it stays as the user leaves it.
  const [helpOpen] = useState(() => !nl.text.trim());
  const dups = useMemo(() => duplicateTexts(chart), [chart]);
  const info: NLBuild = useMemo(() => buildFromNL(nl.text, settingsOf(nl), chart, nl.text), [nl, chart]);
  const area = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  // Where the cursor is while the lines are typed in, for the terms to suggest.
  const typing = useTyping();
  const [cursor, setCursor] = useState<number | null>(null);
  const atCursor = typing.typing && cursor !== null ? boxAtCaret(nl.text, Math.min(cursor, nl.text.length)) : null;

  useLayoutEffect(() => {
    if (caret.current === null || !area.current) return;
    area.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  // Typing goes on from the lines as they are shown, edits from other tabs included.
  const setText = (text: string) => apply((c) => rebuild(c, text, settingsOf(linesOf(c))), 'nl');

  const setSetting = (change: (s: NLSettings) => NLSettings) =>
    apply((c) => {
      const cur = linesOf(c);
      return rebuild(c, cur.text, change({ rows: { ...cur.rows }, dirs: { ...cur.dirs }, newBelow: cur.newBelow }));
    });

  const setRow = (key: string, row: number | null) =>
    setSetting((s) => {
      if (row === null) delete s.rows![key];
      else s.rows![key] = row;
      return s;
    });

  const setDir = (e: NLEdgeInfo, dir: Dir | null) =>
    setSetting((s) => {
      if (dir === null) delete s.dirs![pairKey(e.tail, e.head)];
      else s.dirs![pairKey(e.tail, e.head)] = dir;
      return s;
    });

  /** Puts text at the cursor, with spaces around it where needed. */
  const insert = (what: string, back = 0) => {
    const ta = area.current;
    const v = nl.text;
    const start = ta?.selectionStart ?? v.length;
    const end = ta?.selectionEnd ?? v.length;
    const before = v.slice(0, start);
    const after = v.slice(end);
    const lead = before && !/\s$/.test(before) ? ' ' : '';
    const trail = after.startsWith(' ') ? '' : ' ';
    const added = `${lead}${what}${trail}`;
    caret.current = start + added.length - back - trail.length * Math.min(back, 1);
    setText(before + added + after);
    ta?.focus();
  };

  /** Puts a term in place of the box being typed at the cursor, the cursor after it. */
  const pickTerm = (term: string) => {
    if (!atCursor) return;
    const v = nl.text;
    caret.current = atCursor.start + term.length;
    setCursor(caret.current);
    setText(v.slice(0, atCursor.start) + term + v.slice(atCursor.end));
    area.current?.focus();
  };

  const boxCount = info.textOf.size;
  const lines = info.lines;

  return (
    <div className="nl-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Lines</span>
          {boxCount > 0 && (
            <span className="row-meta">
              {boxCount} box{boxCount === 1 ? '' : 'es'} · {info.rowCount} row{info.rowCount === 1 ? '' : 's'}
            </span>
          )}
          <span className="spacer" />
          <button type="button" className="ghost small" title="Write notes in the List tab, and let Prepare make the chart from them" onClick={onAI}>
            <Icon name="sparkle" /> Make it from notes
          </button>
        </header>
        <details className="help" open={helpOpen}>
          <summary>How to write lines</summary>
          <p className="hint">
            One connection per line: <code>Insulin → Glucose uptake</code> puts the first box above the second. The same
            text is the same box, in any line order. If the second box is already higher up, the arrow points up to it.
            Put <code>(stimulate)</code> after the arrow for a green ⊕ arrow, <code>(inhibit)</code> for a red ⊖ one, and
            add a label after a colon: <code>(inhibit: gluconeogenesis)</code>. <code>-&gt;</code> works as an arrow too.
            Words work as well: <code>a → stimulates → b</code> is one green arrow, and <code>a → leads to b</code> a green
            arrow labelled “leads to” (also <i>causes, triggers, increases</i>; red: <i>inhibits, prevents, reduces</i>…).
            Enter at the end of <code>a → b</code> starts the next line with <code>b → </code>, so a chain goes on by typing
            the next box only; Enter again on that line clears it.
          </p>
        </details>

        {dups.length > 0 && (
          <div className="nl-banner" role="status">
            <p>
              {dups.map((d, i) => (
                <span key={d.key}>
                  {i > 0 && ' '}“{d.text}” is in {d.count} boxes.
                </span>
              ))}{' '}
              In these lines the same words are one box.
            </p>
            <div className="nl-banner-actions">
              <button type="button" className="primary" onClick={() => apply(joinSameText)}>
                Join them
              </button>
            </div>
          </div>
        )}

        <div className="nl-inserts" aria-label="Insert at the cursor">
          {INSERTS.map((b) => (
            <button
              key={b.label}
              type="button"
              className={`small nl-insert ${b.cls ?? ''}`}
              title={b.title}
              // Keep the cursor (and the iPad keyboard) in the text.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => insert(b.text, b.back)}
            >
              {b.label}
            </button>
          ))}
        </div>
        {typing.typing && (
          <div className="nl-suggest">
            {atCursor && <TermSuggest chart={chart} typed={atCursor.text} onPick={pickTerm} />}
          </div>
        )}
        <textarea
          ref={area}
          className="nl-input"
          value={nl.text}
          // Misspelt words are underlined; nothing is changed without a tap
          // (the Writing tab checks the same text with medical words).
          spellCheck
          autoCorrect="off"
          autoComplete="off"
          aria-label="Connections, one per line"
          placeholder={EXAMPLE}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter after "a → b" starts the next line with "b → ".
            if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
            const ta = e.currentTarget;
            if (ta.selectionStart !== ta.selectionEnd) return;
            const next = continueLine(ta.value, ta.selectionStart);
            if (!next) return;
            e.preventDefault();
            caret.current = next.caret;
            setCursor(next.caret);
            setText(next.text);
          }}
          onFocus={typing.onFocus}
          onBlur={typing.onBlur}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
        />
        {!nl.text.trim() && (
          <button type="button" className="ghost small nl-example" onClick={() => setText(EXAMPLE)}>
            Start from the example
          </button>
        )}
        <label className="select-field nl-setting" title="Applies to lines typed from now on; what is drawn stays as it is">
          <span className="field-label">A new box pointing at a box already in the chart goes</span>
          <select
            aria-label="Where a new box pointing at a placed box goes"
            value={nl.newBelow ? 'below' : 'above'}
           
            onChange={(e) => apply((c) => setNewBelow(c, e.target.value === 'below'))}
          >
            <option value="above">above it (a cause)</option>
            <option value="below">below it, arrow pointing up (feedback)</option>
          </select>
        </label>
      </section>

      {lines.length > 0 && (
        <section className="panel-section">
          <header className="row-head">
            <span className="row-title">Rows and directions</span>
          </header>
          <p className="hint">
            The app picks each box's row and each arrow's direction. Change any of them here; <b>Auto</b> goes back to
            the app's choice. A box keeps the row you set on every line it is on.
          </p>
          <ol className="nl-lines">
            {lines.map((l) => (
              <li key={l.line} className={l.error ? 'has-error' : ''}>
                <span className="nl-num">{l.line + 1}</span>
                <div className="nl-flow">
                  {/* Each arrow goes with the box it leads into, so a wrapped line still reads in order. */}
                  {l.boxes.map((t, i) => (
                    <span key={i} className="nl-step">
                      {i > 0 && l.edges.length === l.boxes.length - 1 && (
                        <EdgeDir edge={l.edges[i - 1]} nl={nl} onDir={setDir} />
                      )}
                      <BoxRow text={t} info={info} nl={nl} onRow={setRow} />
                    </span>
                  ))}
                </div>
                {(l.error || l.edges.some((e) => e.note)) && (
                  <ul className="nl-notes">
                    {l.error && <li className="nl-error">{l.error}</li>}
                    {l.edges.map((e, i) =>
                      e.note ? (
                        <li key={i}>
                          {l.edges.length > 1 && `${e.tail} → ${e.head}: `}
                          {e.note}
                        </li>
                      ) : null,
                    )}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function BoxRow({
  text,
  info,
  nl,
  onRow,
}: {
  text: string;
  info: NLBuild;
  nl: NaturalText;
  onRow: (key: string, row: number | null) => void;
}) {
  const key = boxKey(text);
  const row = info.rowOf.get(key);
  const set = nl.rows?.[key];
  const pinned = typeof set === 'number';
  return (
    <span className={`nl-box ${pinned ? 'pinned' : ''}`}>
      <span className="nl-box-text">{text}</span>
      {row !== undefined && (
        <select
          aria-label={`Row of “${text}”`}
          value={pinned ? String(set) : 'auto'}
          onChange={(e) => onRow(key, e.target.value === 'auto' ? null : Number(e.target.value))}
        >
          <option value="auto">Row {row + 1} · auto</option>
          {Array.from({ length: info.rowCount + 1 }, (_, r) => (
            <option key={r} value={r}>
              Row {r + 1}
              {r === info.rowCount ? ' (new)' : ''}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}

function EdgeDir({
  edge,
  nl,
  onDir,
}: {
  edge: NLEdgeInfo;
  nl: NaturalText;
  onDir: (e: NLEdgeInfo, dir: Dir | null) => void;
}) {
  const set = nl.dirs?.[pairKey(edge.tail, edge.head)];
  const sym = edge.kind === 'positive' ? ' ⊕' : edge.kind === 'negative' ? ' ⊖' : '';
  const now = edge.level ? '→' : edge.dir === 'up' ? '↑' : edge.dir === 'down' ? '↓' : '–';
  if (edge.level) {
    // Sideways, between a box and the box beside it: there is no up or down to choose.
    return (
      <span className={`nl-edge ${edge.kind ?? 'default'}`} title={`“${edge.head}” is beside “${edge.tail}” in its row${edge.label ? `. Label: ${edge.label}` : ''}`}>
        {now}
        {sym}
      </span>
    );
  }
  return (
    <span className={`nl-edge ${edge.kind ?? 'default'} ${set ? 'pinned' : ''}`}>
      <select
        aria-label={`Direction of the arrow from “${edge.tail}” to “${edge.head}”`}
        title={edge.label ? `Label: ${edge.label}` : undefined}
        value={set ?? 'auto'}
        onChange={(e) => onDir(edge, e.target.value === 'auto' ? null : (e.target.value as Dir))}
      >
        <option value="auto">
          {now}
          {sym} auto
        </option>
        <option value="down">↓{sym} down</option>
        <option value="up">↑{sym} up</option>
      </select>
    </span>
  );
}

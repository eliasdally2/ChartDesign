import { useEffect, useLayoutEffect, useRef } from 'react';
import { indexChart } from '../model/graph';
import {
  addArrow,
  addBoxToRow,
  addChildBox,
  addRow,
  availableParents,
  canMoveBox,
  insertRowAbove,
  moveBox,
  removeArrow,
  removeBox,
  removeRow,
  updateArrow,
  updateBoxText,
} from '../model/ops';
import { parseTextList, usedTexts } from '../model/textList';
import type { Arrow, Box, Chart } from '../model/types';
import { boxCaption, Icon, KindPicker, TextPicker, type Selection } from './controls';
import type { Apply } from './history';

interface Props {
  chart: Chart;
  apply: Apply;
  selection: Selection;
  select: (s: Selection) => void;
  /** Box whose text field should take focus (after it was just created). */
  focusBox: string | null;
  setFocusBox: (id: string | null) => void;
}

export function EditorPanel({ chart, apply, selection, select, focusBox, setFocusBox }: Props) {
  const idx = indexChart(chart);
  const texts = { items: parseTextList(chart.textList), used: usedTexts(chart) };
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const selectedBoxId =
    selection?.type === 'box' ? selection.id : selection?.type === 'arrow' ? chart.arrows.find((a) => a.id === selection.id)?.to : undefined;

  // Keep the selected box's card in view when it was picked on the chart.
  useEffect(() => {
    if (!selectedBoxId) return;
    const el = cardRefs.current.get(selectedBoxId);
    if (el && !el.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedBoxId]);

  const created = (res: { chart: Chart; boxId: string }) => {
    apply(() => res.chart);
    select({ type: 'box', id: res.boxId });
    setFocusBox(res.boxId);
  };

  return (
    <div className="editor">
      {chart.rows.map((row, r) => (
        <section className="row-section" key={row.id} aria-label={`Row ${r + 1}`}>
          <header className="row-head">
            <span className="row-title">Row {r + 1}</span>
            <span className="row-meta">
              {row.boxes.length} box{row.boxes.length === 1 ? '' : 'es'}
            </span>
            <span className="spacer" />
            <button
              type="button"
              className="ghost small"
              title="Insert a row above this one; arrows crossing here will pass through its new box"
              onClick={() => created(insertRowAbove(chart, r))}
            >
              <Icon name="insert-above" /> Row above
            </button>
            {chart.rows.length > 1 && (
              <button
                type="button"
                className="ghost small danger"
                title="Delete this row; the rows above and below are joined up"
                onClick={() => apply((c) => removeRow(c, r))}
              >
                <Icon name="trash" />
              </button>
            )}
          </header>
          <div className="cards">
            {row.boxes.map((box, i) => (
              <BoxCard
                key={box.id}
                chart={chart}
                box={box}
                rowIndex={r}
                position={i}
                incoming={idx.incoming.get(box.id) ?? []}
                texts={texts}
                apply={apply}
                selected={selectedBoxId === box.id}
                selectedArrow={selection?.type === 'arrow' ? selection.id : undefined}
                select={select}
                onCreated={created}
                autoFocus={focusBox === box.id}
                onFocused={() => setFocusBox(null)}
                cardRef={(el) => {
                  if (el) cardRefs.current.set(box.id, el);
                  else cardRefs.current.delete(box.id);
                }}
              />
            ))}
          </div>
          <button type="button" className="add-box" onClick={() => created(addBoxToRow(chart, r))}>
            <Icon name="plus" /> Add box to row {r + 1}
          </button>
        </section>
      ))}
      <button type="button" className="add-row" onClick={() => created(addRow(chart))}>
        <Icon name="plus" /> Add row
      </button>
    </div>
  );
}

interface CardProps {
  chart: Chart;
  box: Box;
  rowIndex: number;
  position: number;
  incoming: Arrow[];
  /** The chart's text list, and which of its items are already used. */
  texts: { items: string[]; used: Set<string> };
  apply: Apply;
  selected: boolean;
  selectedArrow?: string;
  select: (s: Selection) => void;
  onCreated: (res: { chart: Chart; boxId: string }) => void;
  autoFocus: boolean;
  onFocused: () => void;
  cardRef: (el: HTMLElement | null) => void;
}

function BoxCard(p: CardProps) {
  const { chart, box, rowIndex, apply } = p;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const above = rowIndex > 0 ? chart.rows[rowIndex - 1].boxes : [];
  const free = availableParents(chart, box.id);

  useLayoutEffect(() => {
    const t = textRef.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [box.text]);

  useEffect(() => {
    if (p.autoFocus && textRef.current) {
      textRef.current.focus();
      textRef.current.select();
      p.onFocused();
    }
  }, [p.autoFocus]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <article
      ref={p.cardRef}
      className={`card${p.selected ? ' selected' : ''}`}
      onFocusCapture={() => !p.selected && p.select({ type: 'box', id: box.id })}
      onMouseDown={() => !p.selected && p.select({ type: 'box', id: box.id })}
    >
      <div className="card-head">
        <span className="card-title">Box {p.position + 1}</span>
        <span className="spacer" />
        <button
          type="button"
          className="ghost icon"
          title="Move left"
          disabled={!canMoveBox(chart, box.id, -1)}
          onClick={() => apply((c) => moveBox(c, box.id, -1))}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          className="ghost icon"
          title="Move right"
          disabled={!canMoveBox(chart, box.id, 1)}
          onClick={() => apply((c) => moveBox(c, box.id, 1))}
        >
          <Icon name="right" />
        </button>
        <button
          type="button"
          className="ghost icon"
          title="Add a box below this one, with an arrow"
          onClick={() => p.onCreated(addChildBox(chart, box.id))}
        >
          <Icon name="child" />
        </button>
        <button
          type="button"
          className="ghost icon danger"
          title="Delete this box"
          onClick={() => {
            apply((c) => removeBox(c, box.id));
            p.select(null);
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      <div className="text-row">
        <textarea
          ref={textRef}
          className="box-text"
          value={box.text}
          rows={1}
          placeholder="Text in this box…"
          aria-label={`Text of row ${rowIndex + 1}, box ${p.position + 1}`}
          onChange={(e) => apply((c) => updateBoxText(c, box.id, e.target.value), `text:${box.id}`)}
        />
        <TextPicker
          items={p.texts.items}
          used={p.texts.used}
          what="box text"
          onPick={(t) => apply((c) => updateBoxText(c, box.id, t))}
        />
      </div>
      {rowIndex > 0 && (
        <div className="arrows-in">
          {p.incoming.length === 0 && <div className="hint">No arrow comes into this box.</div>}
          {p.incoming.map((a) => (
            <div key={a.id} className={`arrow-in${p.selectedArrow === a.id ? ' selected' : ''}`}>
              <div className="arrow-line">
                <span className="from-label">Arrow from</span>
                <select
                  value={a.from}
                  aria-label="Arrow comes from"
                  onChange={(e) => apply((c) => updateArrow(c, a.id, { from: e.target.value }))}
                  onFocus={() => p.select({ type: 'arrow', id: a.id })}
                >
                  {above
                    .filter((b) => b.id === a.from || free.some((f) => f.id === b.id))
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {boxCaption(b)}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="ghost icon danger"
                  title="Remove this arrow"
                  onClick={() => apply((c) => removeArrow(c, a.id))}
                >
                  <Icon name="x" />
                </button>
              </div>
              <div className="arrow-line">
                <KindPicker
                  value={a.kind}
                  onChange={(kind) => {
                    apply((c) => updateArrow(c, a.id, { kind }));
                    p.select({ type: 'arrow', id: a.id });
                  }}
                />
                <input
                  className="label-input"
                  value={a.label}
                  placeholder="Label (optional)"
                  aria-label="Arrow label"
                  onFocus={() => p.select({ type: 'arrow', id: a.id })}
                  onChange={(e) => apply((c) => updateArrow(c, a.id, { label: e.target.value }), `label:${a.id}`)}
                />
                <TextPicker
                  items={p.texts.items}
                  used={p.texts.used}
                  what="label"
                  onPick={(t) => {
                    apply((c) => updateArrow(c, a.id, { label: t }));
                    p.select({ type: 'arrow', id: a.id });
                  }}
                />
              </div>
            </div>
          ))}
          {free.length > 0 && (
            <select
              className="add-arrow"
              value=""
              aria-label="Add an arrow from a box in the row above"
              onChange={(e) => {
                const from = e.target.value;
                if (from) apply((c) => addArrow(c, from, box.id));
              }}
            >
              <option value="">+ Add arrow from…</option>
              {free.map((b) => (
                <option key={b.id} value={b.id}>
                  {boxCaption(b)}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </article>
  );
}

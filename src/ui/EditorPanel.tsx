import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { indexChart, joinOf, otherEnd, type Join } from '../model/graph';
import {
  addArrow,
  addBoxToRow,
  addChildBox,
  addRow,
  addSideBox,
  addUpArrow,
  availableHigherBoxes,
  canMoveBox,
  insertRowAbove,
  moveBox,
  removeArrow,
  removeBox,
  removeJoin,
  removeRow,
  shiftSideBoxLevel,
  sideTree,
  updateArrow,
  updateBoxText,
  updateJoin,
  updateSideBoxKind,
} from '../model/ops';
import { boxKey } from '../model/nl';
import { duplicateTexts, joinSameText, termList } from '../model/terms';
import type { Arrow, Box, Chart, SideBox } from '../model/types';
import { boxCaption, DirectionPicker, Icon, KindPicker, LevelStepper, LineStylePicker, TextPicker, type Selection } from './controls';
import type { Apply } from './history';
import { TermSuggest, useTyping } from './TermSuggest';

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
  const terms = termList(chart);
  const texts = { items: terms.map((t) => t.text), used: new Set(terms.filter((t) => t.used).map((t) => t.text)) };
  const dups = new Set(duplicateTexts(chart).map((d) => d.key));
  const cardRefs = useRef(new Map<string, HTMLElement>());
  // A label box is edited in the card of its arrow's lower box.
  const selectedSide = selection?.type === 'box' ? chart.sideBoxes?.find((s) => s.id === selection.id) : undefined;
  const selectedArrowId = selection?.type === 'arrow' ? selection.id : selectedSide?.arrowId;
  const selectedBoxId =
    selection?.type === 'join'
      ? selection.id
      : selection?.type === 'box' && !selectedSide
        ? selection.id
        : chart.arrows.find((a) => a.id === selectedArrowId)?.to;
  // Where arrows join into a box, and which arrows run along a joined line.
  const joins = new Map<string, Join>();
  for (const id of idx.rowOf.keys()) {
    const j = joinOf(idx, id);
    if (j) joins.set(id, j);
  }
  const joined = new Set([...joins.values()].flatMap((j) => j.arrows.map((a) => a.id)));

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
                arrows={chart.arrows.filter((a) => a.to === box.id && idx.rowOf.has(a.from))}
                rowOf={idx.rowOf}
                join={joins.get(box.id) ?? null}
                joined={joined}
                joinSelected={selection?.type === 'join' && selection.id === box.id}
                texts={texts}
                dups={dups}
                apply={apply}
                selected={selectedBoxId === box.id}
                selfSelected={selection?.type === 'box' && selection.id === box.id}
                selectedArrow={selectedArrowId}
                select={select}
                onCreated={created}
                focusBox={focusBox}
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
  /** Arrows joining this box to a higher one, either way. */
  arrows: Arrow[];
  rowOf: Map<string, number>;
  /** Arrows that run together into this box, if any. */
  join: Join | null;
  /** Every arrow that runs along a joined line somewhere. */
  joined: Set<string>;
  joinSelected: boolean;
  /** The chart's terms, and which of them are already used. */
  texts: { items: string[]; used: Set<string> };
  /** Texts (as keys) used by more than one box. */
  dups: Set<string>;
  apply: Apply;
  /** This box, or one of its arrows or label boxes, is selected. */
  selected: boolean;
  /** This box itself is selected. */
  selfSelected: boolean;
  selectedArrow?: string;
  select: (s: Selection) => void;
  onCreated: (res: { chart: Chart; boxId: string }) => void;
  /** Box (or label box) whose text field should take focus. */
  focusBox: string | null;
  onFocused: () => void;
  cardRef: (el: HTMLElement | null) => void;
}

function BoxCard(p: CardProps) {
  const { chart, box, rowIndex, apply } = p;
  const textRef = useAutoText(box.text, p.focusBox === box.id, p.onFocused);
  const typing = useTyping();
  // Boxes in any higher row with no arrow yet down to this one, or up from it.
  const higher = availableHigherBoxes(chart, box.id);
  const higherUp = availableHigherBoxes(chart, box.id, true);
  // The arrow editors select their own arrow or label box.
  const selectSelf = (target: EventTarget) => {
    if (!p.selfSelected && !(target as Element).closest?.('.arrow-in, .join-in')) p.select({ type: 'box', id: box.id });
  };

  return (
    <article
      ref={p.cardRef}
      className={`card${p.selected ? ' selected' : ''}`}
      onFocusCapture={(e) => selectSelf(e.target)}
      onMouseDown={(e) => selectSelf(e.target)}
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
          onFocus={typing.onFocus}
          onBlur={typing.onBlur}
          onChange={(e) => apply((c) => updateBoxText(c, box.id, e.target.value), `text:${box.id}`)}
        />
        <TextPicker
          items={p.texts.items}
          used={p.texts.used}
          what="box text"
          onPick={(t) => apply((c) => updateBoxText(c, box.id, t))}
        />
      </div>
      {typing.typing && <TermSuggest chart={chart} typed={box.text} onPick={(t) => apply((c) => updateBoxText(c, box.id, t))} />}
      {p.dups.has(boxKey(box.text)) && (
        <div className="dup-note" role="status">
          <span className="hint">Another box has the same text. In Lines and for the AI they are one box.</span>
          <button type="button" className="small" onClick={() => apply(joinSameText)}>
            Join them
          </button>
        </div>
      )}
      {rowIndex > 0 && (
        <div className="arrows-in">
          {p.arrows.length === 0 && <div className="hint">No arrow joins this box to a row above.</div>}
          {p.arrows.map((a) => (
            <ArrowEditor key={a.id} {...p} arrow={a} />
          ))}
          {(higher.length > 0 || higherUp.length > 0) && (
            <div className="add-arrows">
              {higher.length > 0 && (
              <select
                className="add-arrow"
                value=""
                aria-label="Add an arrow from a box in a higher row"
                title="An arrow down from a higher box to this one; past the row above it runs around the chart"
                onChange={(e) => {
                  const from = e.target.value;
                  if (from) apply((c) => addArrow(c, from, box.id));
                }}
              >
                <option value="">↓ Add arrow from…</option>
                <UpOptions groups={higher} />
              </select>
              )}
              {higherUp.length > 0 && (
              <select
                className="add-arrow"
                value=""
                aria-label="Add an arrow pointing up to a box in a higher row"
                title="An arrow from this box up to a higher one; past the row above, or back beside an arrow down, it runs around the chart"
                onChange={(e) => {
                  const to = e.target.value;
                  if (to) apply((c) => addUpArrow(c, box.id, to));
                }}
              >
                <option value="">↑ Add arrow up to…</option>
                <UpOptions groups={higherUp} />
              </select>
              )}
            </div>
          )}
        </div>
      )}
      {p.join && <JoinEditor {...p} join={p.join} />}
    </article>
  );
}

/**
 * The line where two or more arrows run together into this box: its own
 * label and type, apart from each arrow's.
 */
function JoinEditor(p: CardProps & { join: Join }) {
  const { chart, box, apply, join } = p;
  const value = box.join ?? { label: '', kind: 'default' as const };
  const names = join.arrows.map((a) => boxCaption(chart.rows.flatMap((r) => r.boxes).find((b) => b.id === otherEnd(a, box.id)), 20));
  const selectJoin = () => p.select({ type: 'join', id: box.id });
  const typing = useTyping();
  return (
    <div className={`join-in${p.joinSelected ? ' selected' : ''}`}>
      <div className="join-title">
        <b>Joined line</b>: the arrows {join.edge === 'top' ? 'from' : 'up from'} {names.join(', ')} run together into this box
      </div>
      <div className="arrow-line">
        <KindPicker
          value={value.kind}
          label="Type of the joined line"
          onChange={(kind) => {
            apply((c) => updateJoin(c, box.id, { kind }));
            selectJoin();
          }}
        />
        <input
          className="label-input"
          value={value.label}
          placeholder="Label of the joined line"
          aria-label="Joined line label"
          onFocus={() => {
            selectJoin();
            typing.onFocus();
          }}
          onBlur={typing.onBlur}
          onChange={(e) => apply((c) => updateJoin(c, box.id, { label: e.target.value }), `join:${box.id}`)}
        />
        <TextPicker
          items={p.texts.items}
          used={p.texts.used}
          what="label"
          onPick={(t) => {
            apply((c) => updateJoin(c, box.id, { label: t }));
            selectJoin();
          }}
        />
        {box.join && (
          <button type="button" className="ghost icon danger" title="Clear the joined line's label and type" onClick={() => apply((c) => removeJoin(c, box.id))}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {typing.typing && <TermSuggest chart={chart} typed={value.label} onPick={(t) => apply((c) => updateJoin(c, box.id, { label: t }))} />}
    </div>
  );
}

/** Grows a text field to fit its text, and focuses it when asked to. */
function useAutoText(text: string, focus: boolean, onFocused: () => void) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [text]);
  useEffect(() => {
    if (focus && ref.current) {
      ref.current.focus();
      ref.current.select();
      onFocused();
    }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}

/** Boxes of the rows above, grouped by row, for picking the other end of an arrow. */
function UpOptions({ groups }: { groups: { row: number; boxes: Box[] }[] }) {
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g.row} label={`Row ${g.row + 1}`}>
          {g.boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {boxCaption(b)}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

/** One arrow into (or up out of) a box: direction, other box, type, label, label box. */
function ArrowEditor(p: CardProps & { arrow: Arrow }) {
  const { chart, box, rowIndex, apply, arrow: a } = p;
  // Boxes this arrow could join instead: not already joined to this box by another arrow the same way.
  const taken = new Set(chart.arrows.filter((x) => x.to === box.id && x.id !== a.id && !!x.up === !!a.up).map((x) => x.from));
  const groups = chart.rows
    .slice(0, rowIndex)
    .map((row, r) => ({ row: r, boxes: row.boxes.filter((b) => !taken.has(b.id)) }))
    .filter((g) => g.boxes.length > 0);
  const tree = sideTree(chart, a.id);
  const selectArrow = () => p.select({ type: 'arrow', id: a.id });
  const typing = useTyping();
  // The line's look is folded away until asked for, or while it is not the plain one.
  const [styleOpen, setStyleOpen] = useState(() => !!a.line);

  return (
    <div className={`arrow-in${p.selectedArrow === a.id ? ' selected' : ''}`}>
      <div className="arrow-line">
        <DirectionPicker
          up={!!a.up}
          twoWay={chart.arrows.some((o) => o.id !== a.id && o.from === a.from && o.to === a.to)}
          words={['From', 'To']}
          onChange={(up) => {
            apply((c) => updateArrow(c, a.id, { up }));
            selectArrow();
          }}
        />
        <select
          value={a.from}
          aria-label={a.up ? 'Arrow points up to' : 'Arrow comes from'}
          onChange={(e) => apply((c) => updateArrow(c, a.id, { from: e.target.value }))}
          onFocus={selectArrow}
        >
          <UpOptions groups={groups} />
        </select>
        <button type="button" className="ghost icon danger" title="Remove this arrow" onClick={() => apply((c) => removeArrow(c, a.id))}>
          <Icon name="x" />
        </button>
      </div>
      <div className="arrow-line">
        <KindPicker
          value={a.kind}
          onChange={(kind) => {
            apply((c) => updateArrow(c, a.id, { kind }));
            selectArrow();
          }}
        />
        <input
          className="label-input"
          value={a.label}
          placeholder={p.joined.has(a.id) ? 'This arrow only' : 'Label (optional)'}
          aria-label="Arrow label"
          onFocus={() => {
            selectArrow();
            typing.onFocus();
          }}
          onBlur={typing.onBlur}
          onChange={(e) => apply((c) => updateArrow(c, a.id, { label: e.target.value }), `label:${a.id}`)}
        />
        <TextPicker
          items={p.texts.items}
          used={p.texts.used}
          what="label"
          onPick={(t) => {
            apply((c) => updateArrow(c, a.id, { label: t }));
            selectArrow();
          }}
        />
        <button
          type="button"
          className={`ghost small style-toggle${styleOpen ? ' on' : ''}`}
          aria-expanded={styleOpen}
          title="Line style: dashed or dotted, and how thick"
          onClick={() => setStyleOpen(!styleOpen)}
        >
          Style
        </button>
      </div>
      {typing.typing && <TermSuggest chart={chart} typed={a.label} onPick={(t) => apply((c) => updateArrow(c, a.id, { label: t }))} />}
      {styleOpen && (
        <div className="arrow-line">
          <LineStylePicker
            kind={a.kind}
            line={a.line}
            onPreset={(kind, line) => {
              apply((c) => updateArrow(c, a.id, { kind, line }));
              selectArrow();
            }}
            onLine={(line) => {
              apply((c) => updateArrow(c, a.id, { line }));
              selectArrow();
            }}
          />
        </div>
      )}
      {p.joined.has(a.id) && (a.up ? a.from : a.to) !== box.id && (
        <button
          type="button"
          className="ghost small add-label-box"
          title="This arrow runs together with others into the box it points at; label that joined line"
          onClick={() => p.select({ type: 'join', id: a.up ? a.from : a.to })}
        >
          Joined line into “{boxCaption(chart.rows.flatMap((r) => r.boxes).find((b) => b.id === (a.up ? a.from : a.to)), 20)}”…
        </button>
      )}
      {tree.map((n) => (
        <LabelBoxEditor key={n.box.id} {...p} side={n.box} depth={n.depth} level={n.level} min={n.min} />
      ))}
      <button
        type="button"
        className="ghost small add-label-box"
        title="A box beside this arrow's label, with a short arrow pointing at it"
        onClick={() => p.onCreated(addSideBox(chart, a.id))}
      >
        <Icon name="plus" /> Box pointing to the label
      </button>
    </div>
  );
}

function LabelBoxEditor(p: CardProps & { arrow: Arrow; side: SideBox; depth: number; level: number; min: number }) {
  const { apply, side, chart } = p;
  const ref = useAutoText(side.text, p.focusBox === side.id, p.onFocused);
  const selectBox = () => p.select({ type: 'box', id: side.id });
  const target = side.target ? chart.sideBoxes?.find((s) => s.id === side.target) : undefined;
  return (
    <div className="label-box" style={{ marginLeft: p.depth * 16 }} onFocusCapture={selectBox}>
      <div className="arrow-line wrap">
        <span className="from-label">{target ? `→ “${boxCaption(target, 18)}”` : '→ the label'}</span>
        <KindPicker
          value={side.kind}
          label="Type of the label box's arrow"
          onChange={(kind) => {
            apply((c) => updateSideBoxKind(c, side.id, kind));
            selectBox();
          }}
        />
        <LevelStepper level={p.level} min={p.min} onShift={(d) => apply((c) => shiftSideBoxLevel(c, side.id, d))} />
        <span className="spacer" />
        <button type="button" className="ghost icon danger" title="Remove the label box" onClick={() => apply((c) => removeBox(c, side.id))}>
          <Icon name="x" />
        </button>
      </div>
      <div className="text-row">
        <textarea
          ref={ref}
          className="box-text"
          value={side.text}
          rows={1}
          placeholder="Text in the label box…"
          aria-label="Text of the label box"
          onChange={(e) => apply((c) => updateBoxText(c, side.id, e.target.value), `text:${side.id}`)}
        />
        <TextPicker
          items={p.texts.items}
          used={p.texts.used}
          what="label box text"
          onPick={(t) => apply((c) => updateBoxText(c, side.id, t))}
        />
      </div>
      <button
        type="button"
        className="ghost small add-label-box"
        title="Another box, further out, with a short arrow pointing at this one"
        onClick={() => p.onCreated(addSideBox(chart, side.arrowId, '', side.id))}
      >
        <Icon name="plus" /> Box pointing to this box
      </button>
    </div>
  );
}

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { setKeepCase } from '../model/capitals';
import { indexChart, joinOf } from '../model/graph';
import type { Marks } from '../model/marks';
import { boxKey } from '../model/nl';
import { addSideBox, canMoveBox, removeArrow, removeBox, sideTree, updateArrow, updateBoxText } from '../model/ops';
import {
  addBesideItem,
  addChildItem,
  addItemAfter,
  canAddBeside,
  canIndent,
  canOutdent,
  commitTyped,
  indentItem,
  linkTargets,
  moveItem,
  outdentItem,
  outline,
  parseOutlineText,
  pasteItems,
  removeItem,
  setOwnArrow,
  type OutlineItem,
  type OutlineLink,
  type Side,
} from '../model/outline';
import { isSampleText } from '../model/presets';
import { addSideChart, removeSideChart } from '../model/sideChart';
import { duplicateTexts, joinSameText } from '../model/terms';
import { ARROW_COLORS, ARROW_PALETTE, arrowColor, LINE_WIDTH, type Arrow, type ArrowKind, type Box, type Chart, type LineDash } from '../model/types';
import { CapsHint, useCapsField } from './CapsHint';
import { ArrowMark, boxCaption, Icon, usePopup, type IconName, type Selection } from './controls';
import type { Apply } from './history';
import { BoxLook, JoinLook } from './Look';
import { TermSuggest, useTyping } from './TermSuggest';

interface Props {
  chart: Chart;
  apply: Apply;
  selection: Selection;
  select: (s: Selection) => void;
  /** Box whose text field should take the focus (it was just made, or moved). */
  focusBox: string | null;
  setFocusBox: (id: string | null) => void;
  /** The box an arrow is being drawn from: the next box tapped is where it goes. */
  linking: string | null;
  setLinking: (id: string | null) => void;
  onLinkTo: (target: string) => void;
  /** Shown above the list (the notes to prepare the chart from). */
  top?: ReactNode;
  /** Opens the flow chart beside an arrow, to edit it (with the box to type in first); absent where none can be made. */
  onSideChart?: (arrowId: string, boxId?: string) => void;
  /** Goes up each time the chart's toolbar asks for the selected box's look (its All settings). */
  lookRequest?: number;
  /** What the AI's last answer changed: rows with those boxes or arrows are marked. */
  marks?: Marks;
}

/** How an arrow card opens the flow chart beside its arrow. */
const SideChartOpener = createContext<((arrowId: string, boxId?: string) => void) | undefined>(undefined);

/** Keeps the focus, and the iPad keyboard, in the field being typed in while a button is tapped. */
const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();

const KIND_WORDS: Record<ArrowKind, string> = { default: 'plain', positive: 'stimulates', negative: 'inhibits' };

/** The way an arrow points on the chart; sideways for one between a box and the box beside it. */
const pointing = (a: Arrow): 'down' | 'up' | 'left' | 'right' => (a.side ? ((a.side === 'right') !== !!a.up ? 'right' : 'left') : a.up ? 'up' : 'down');

function arrowWords(a: Arrow | undefined): string {
  if (!a || a.hidden) return 'No arrow';
  const parts = [a.side ? `Arrow to the ${pointing(a)}` : a.up ? 'Arrow up' : 'Arrow down'];
  if (a.kind !== 'default') parts.push(KIND_WORDS[a.kind]);
  if (a.line?.dash) parts.push(a.line.dash);
  return parts.join(', ');
}

const isThick = (a: Arrow) => (a.line?.width ?? LINE_WIDTH) > LINE_WIDTH + 0.01;

/** The colour an item or link row shows: its arrow's, when that is not plain black. */
function rowLook(a: Arrow | undefined): { style?: CSSProperties; cls: string } {
  if (!a || a.hidden) return { cls: a?.hidden ? ' no-arrow' : '' };
  const c = arrowColor(a);
  return {
    style: c === ARROW_COLORS.default ? undefined : ({ '--c': c } as CSSProperties),
    cls: `${c === ARROW_COLORS.default ? '' : ' tint'}${a.line?.dash ? ` ${a.line.dash}` : ''}${isThick(a) ? ' thick' : ''}`,
  };
}

/**
 * The chart as one multi-level list. An item is a box; an item under another
 * gets an arrow from it. The round button shows that arrow and opens its
 * settings, the field beside the text is its label, and the bar on top moves
 * the selected item between levels.
 */
export function ListPanel({ chart, apply, selection, select, focusBox, setFocusBox, linking, setLinking, onLinkTo, top, onSideChart, lookRequest, marks }: Props) {
  const marked = useMemo(() => new Set([...(marks?.boxes ?? []), ...(marks?.arrows ?? [])]), [marks]);
  const items = useMemo(() => outline(chart), [chart]);
  const dups = useMemo(() => new Set(duplicateTexts(chart).map((d) => d.key)), [chart]);
  const [look, setLook] = useState(false);
  /** An item with no arrow whose arrow card is open. */
  const [blank, setBlank] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());

  // What is selected, as the list sees it: an item, or one of its links.
  const side = selection?.type === 'box' ? chart.sideBoxes?.find((s) => s.id === selection.id) : undefined;
  const arrowId = selection?.type === 'arrow' ? selection.id : side?.arrowId;
  const owner = arrowId ? items.find((it) => it.arrow?.id === arrowId || it.links.some((l) => l.arrow.id === arrowId)) : undefined;
  const linkSel = owner && owner.arrow?.id !== arrowId ? arrowId : undefined;
  const selId = owner?.box.id ?? (selection && selection.type !== 'arrow' && !side ? selection.id : undefined);
  const selIndex = selId ? items.findIndex((it) => it.box.id === selId) : -1;
  const sel = selIndex >= 0 ? items[selIndex] : undefined;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the selected item in view when it was picked on the chart.
  useEffect(() => {
    if (!selId) return;
    const el = rowRefs.current.get(selId);
    if (el && !el.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selId, arrowId]);
  useEffect(() => {
    if (blank && blank !== selId) setBlank(null);
  }, [blank, selId]);
  useEffect(() => {
    if (lookRequest) setLook(true);
  }, [lookRequest]);

  const typingHere = () => !!document.activeElement?.closest?.('.li-row');
  /** The items typed in since their text was last read: only what was typed is read for arrows, labels and new items. */
  const typed = useRef(new Set<string>());
  const commit = (c: Chart, id: string) => (typed.current.delete(id) ? commitTyped(c, id) : { chart: c, boxId: id });
  const created = (res: { chart: Chart; boxId: string }) => {
    if (!res.boxId) return;
    apply(() => res.chart);
    select({ type: 'box', id: res.boxId });
    setFocusBox(res.boxId);
  };
  /** A change to an item that may move its row: the field being typed in keeps the focus. */
  const act = (id: string, fn: (c: Chart) => Chart) => {
    const typing = typingHere();
    apply(fn);
    if (typing) setFocusBox(id);
  };
  const level = (id: string, dir: -1 | 1) => act(id, (c) => (dir > 0 ? indentItem(c, id) : outdentItem(c, id)));
  const remove = (i: number) => {
    const it = items[i];
    if (!it || items.length <= 1) return;
    const next = items[i - 1] ?? items[i + 1];
    const typing = typingHere();
    apply((c) => removeItem(c, it.box.id));
    select({ type: 'box', id: next.box.id });
    if (typing) setFocusBox(next.box.id);
  };
  const enter = (it: OutlineItem) => {
    const id = it.box.id;
    // Enter on an empty item under another takes it a level up, as in a word processor's list.
    if (!it.box.text.trim() && it.parent && !items.some((x) => x.parent === id)) {
      act(id, (c) => outdentItem(c, id));
      return;
    }
    const read = commit(chart, id);
    created(addItemAfter(read.chart, read.boxId));
  };
  const paste = (it: OutlineItem, text: string): boolean => {
    const lines = parseOutlineText(text);
    if (lines.length < 2) return false;
    created(pasteItems(chart, it.box.id, lines));
    return true;
  };

  const targets = useMemo(() => (linking ? new Map(linkTargets(chart, linking).map((t) => [t.box.id, t])) : null), [chart, linking]);
  const lookBox = selection?.type === 'box' ? selection.id : selId;
  const lastTop = [...items].reverse().find((it) => it.depth === 0) ?? items[items.length - 1];
  const fresh = items.length <= 1 && !items[0]?.box.text.trim();

  return (
    <SideChartOpener.Provider value={onSideChart}>
    <div className="list-panel">
      <ListBar
        chart={chart}
        sel={sel}
        linkSel={linkSel}
        look={look}
        linking={!!linking}
        onLevel={(d) => sel && level(sel.box.id, d)}
        onMove={(d) => sel && act(sel.box.id, (c) => moveItem(c, sel.box.id, d))}
        onAddBelow={() => sel && created(addItemAfter(commit(chart, sel.box.id).chart, sel.box.id))}
        onAddUnder={() => sel && created(addChildItem(commit(chart, sel.box.id).chart, sel.box.id))}
        onAddBeside={(s) => sel && created(addBesideItem(commit(chart, sel.box.id).chart, sel.box.id, s))}
        onLink={() => sel && setLinking(linking ? null : sel.box.id)}
        onLook={() => setLook(!look)}
        onDelete={() => {
          if (linkSel) {
            apply((c) => removeArrow(c, linkSel));
            if (sel) select({ type: 'box', id: sel.box.id });
          } else remove(selIndex);
        }}
      />
      {linking && (
        <div className="list-banner" role="status">
          <span>
            Tap the box the arrow from <b>{boxCaption(sel?.box, 24)}</b> should go to, here or on the chart.
          </span>
          <button type="button" className="small" onClick={() => setLinking(null)}>
            Cancel
          </button>
        </div>
      )}
      {selection?.type === 'join' ? (
        <div className="look-panel">
          <div className="look-head">
            <b>Joined line</b>
            <span className="spacer" />
            <button type="button" className="ghost small" onClick={() => select({ type: 'box', id: selection.id })}>
              Done
            </button>
          </div>
          <JoinLook chart={chart} apply={apply} boxId={selection.id} />
        </div>
      ) : (
        look &&
        lookBox && (
          <div className="look-panel">
            <div className="look-head">
              <b>Look of {side ? 'the note box' : `“${boxCaption(sel?.box, 28)}”`}</b>
              <span className="spacer" />
              <button type="button" className="ghost small" onClick={() => setLook(false)}>
                Done
              </button>
            </div>
            <BoxLook chart={chart} apply={apply} boxId={lookBox} select={select} />
          </div>
        )
      )}
      <div className="list-scroll" ref={scroller}>
        {top}
        <div className={`list${linking ? ' picking' : ''}`} role="list" aria-label="The chart as a list">
          {items.map((it, i) => {
            const id = it.box.id;
            const selected = id === selId;
            const open = selected && !linkSel && (it.arrow ? it.arrow.id === arrowId : blank === id);
            return (
              <ItemRow
                key={id}
                chart={chart}
                apply={apply}
                select={select}
                it={it}
                width={width}
                first={i === 0}
                selected={selected}
                linkSel={selected ? linkSel : undefined}
                open={open}
                dup={dups.has(boxKey(it.box.text))}
                marked={marked}
                focus={focusBox === id}
                onFocused={() => setFocusBox(null)}
                pick={targets ? (id === linking ? 'from' : (targets.get(id) ?? { ok: false })) : undefined}
                onPick={() => onLinkTo(id)}
                onArrow={() => {
                  if (it.arrow) select(open ? { type: 'box', id } : { type: 'arrow', id: it.arrow.id });
                  else {
                    select({ type: 'box', id });
                    setBlank(open ? null : id);
                  }
                }}
                typed={typed.current}
                onEnter={() => enter(it)}
                onBackEmpty={() => remove(i)}
                onLevel={(d) => level(id, d)}
                onMove={(d) => act(id, (c) => moveItem(c, id, d))}
                onStep={(d) => {
                  const to = items[i + d];
                  if (to) setFocusBox(to.box.id);
                }}
                onPaste={(text) => paste(it, text)}
                rowRef={(el) => {
                  if (el) rowRefs.current.set(id, el);
                  else rowRefs.current.delete(id);
                }}
              />
            );
          })}
        </div>
        {!linking && lastTop && (
          <button type="button" className="add-item" onClick={() => created(addItemAfter(chart, lastTop.box.id))}>
            <Icon name="plus" /> Add an item
          </button>
        )}
        {fresh && (
          <ul className="list-tips">
            <li>
              Type a box and press <b>Enter</b> for the next one.
            </li>
            <li>
              <Icon name="indent" /> <b>Move in</b> (or Tab) puts an item under the one above it: it gets an arrow from it.{' '}
              <Icon name="outdent" /> <b>Move out</b> (or Shift+Tab) takes it back.
            </li>
            <li>
              <Icon name="plus" /> <b>Add</b> also puts a box to the left or right of the selected one, in the same row.
            </li>
            <li>The round button beside an item is its arrow: tap it for the direction, type, line and colour. The field on the right is the arrow’s label.</li>
            <li>
              While typing: start with <code>+ </code> or <code>- </code> for stimulates or inhibits, <code>(label)</code> for a label, and{' '}
              <code>A → B</code> (or <code>A → inhibits → B</code>) for a box under a box. A name already in the chart gets an arrow to that box.
            </li>
          </ul>
        )}
      </div>
    </div>
    </SideChartOpener.Provider>
  );
}

/* ---------- the bar ---------- */

function Tool({
  icon,
  label,
  title,
  on,
  disabled,
  danger,
  menu,
  onClick,
}: {
  icon: IconName;
  label: string;
  title: string;
  on?: boolean;
  disabled?: boolean;
  danger?: boolean;
  /** It opens a menu, and `on` says the menu is open. */
  menu?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`tool${on ? ' on' : ''}${danger ? ' danger' : ''}`}
      title={title}
      aria-label={title}
      {...(menu ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': !!on } : { 'aria-pressed': on })}
      disabled={disabled}
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      <Icon name={icon} size={18} />
      <span>{label}</span>
    </button>
  );
}

/**
 * The ways to add a box from the selected one, each with a picture and a line
 * saying where the box goes: one button in the bar instead of four.
 */
function AddMenu(p: { chart: Chart; sel: OutlineItem | undefined; onAddBelow: () => void; onAddUnder: () => void; onAddBeside: (side: Side) => void }) {
  const { open, setOpen, ref } = usePopup();
  const { chart, sel } = p;
  const id = sel?.box.id;
  const beside = (s: Side) => {
    const ok = !!id && canAddBeside(chart, id, s);
    const note = ok
      ? `A box on its ${s}, in the same row, with an arrow to it.`
      : sel?.side && sel.side !== s
        ? `The box it is beside is on its ${s}.`
        : `There is a box on its ${s} already.`;
    return { icon: `box-${s}` as IconName, label: `To the ${s}`, note, ok, run: () => p.onAddBeside(s) };
  };
  const choices = [
    { icon: 'plus' as IconName, label: 'Below', note: 'The next item at the same level. Enter does this too.', ok: true, run: p.onAddBelow },
    { icon: 'child' as IconName, label: 'Under', note: 'A box one level down, with an arrow from this one.', ok: true, run: p.onAddUnder },
    beside('left'),
    beside('right'),
  ];
  return (
    <div className="bar-menu" ref={ref}>
      <Tool icon="plus" label="Add" title="Add a box below, under or beside this one" menu on={open} disabled={!id} onClick={() => setOpen(!open)} />
      {open && id && (
        <div className="menu-list add-list" role="menu" aria-label="Add a box">
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              role="menuitem"
              className="menu-item pictured"
              disabled={!c.ok}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => {
                setOpen(false);
                c.run();
              }}
            >
              <Icon name={c.icon} size={22} />
              <span className="menu-words">
                <span className="menu-label">{c.label}</span>
                <span className="menu-note">{c.note}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ListBar(p: {
  chart: Chart;
  sel: OutlineItem | undefined;
  linkSel: string | undefined;
  look: boolean;
  linking: boolean;
  onLevel: (d: -1 | 1) => void;
  onMove: (d: -1 | 1) => void;
  onAddBelow: () => void;
  onAddUnder: () => void;
  onAddBeside: (side: Side) => void;
  onLink: () => void;
  onLook: () => void;
  onDelete: () => void;
}) {
  const { chart, sel } = p;
  const id = sel?.box.id;
  // The level and move buttons are for an item, not for one of its links.
  const item = id && !p.linkSel ? id : undefined;
  const only = chart.rows.reduce((n, r) => n + r.boxes.length, 0) <= 1;
  return (
    <div className="list-bar" role="toolbar" aria-label="Selected item">
      <Tool icon="outdent" label="Move out" title="Move out (Shift+Tab): after the box it is under" disabled={!item || !canOutdent(chart, item)} onClick={() => p.onLevel(-1)} />
      <Tool
        icon="indent"
        label="Move in"
        title="Move in (Tab): under the item above it, with an arrow from it"
        disabled={!item || !canIndent(chart, item)}
        onClick={() => p.onLevel(1)}
      />
      <Tool icon="up" label="Up" title="Move up among the items of its level" disabled={!item || !canMoveBox(chart, item, -1)} onClick={() => p.onMove(-1)} />
      <Tool icon="down" label="Down" title="Move down among the items of its level" disabled={!item || !canMoveBox(chart, item, 1)} onClick={() => p.onMove(1)} />
      <span className="bar-sep" />
      <AddMenu chart={chart} sel={sel} onAddBelow={p.onAddBelow} onAddUnder={p.onAddUnder} onAddBeside={p.onAddBeside} />
      <Tool icon="link" label="Link" title="Draw another arrow from this box to any other box" on={p.linking} disabled={!id || only} onClick={p.onLink} />
      <Tool icon="look" label="Look" title="Text size, colours and border of this box" on={p.look} disabled={!id} onClick={p.onLook} />
      <span className="bar-sep" />
      <Tool
        icon="trash"
        label="Delete"
        title={p.linkSel ? 'Remove this arrow' : 'Delete this item; the items under it move up a level'}
        danger
        disabled={!id || (!p.linkSel && only)}
        onClick={p.onDelete}
      />
    </div>
  );
}

/* ---------- one item ---------- */

interface RowProps {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  it: OutlineItem;
  /** The list's width, so the text field's height follows a resize. */
  width: number;
  first: boolean;
  selected: boolean;
  /** The link of this item that is selected, if one is. */
  linkSel: string | undefined;
  /** The arrow card of the item's own arrow is open. */
  open: boolean;
  dup: boolean;
  /** Ids of the boxes and arrows the AI's last answer changed. */
  marked: Set<string>;
  focus: boolean;
  /** The ids of the items typed in since their text was last read. */
  typed: Set<string>;
  onFocused: () => void;
  /** While an arrow is being drawn: where it starts, or whether it can go to this box. */
  pick: 'from' | { ok: boolean; why?: string } | undefined;
  onPick: () => void;
  onArrow: () => void;
  onEnter: () => void;
  onBackEmpty: () => void;
  onLevel: (d: -1 | 1) => void;
  onMove: (d: -1 | 1) => void;
  onStep: (d: -1 | 1) => void;
  onPaste: (text: string) => boolean;
  rowRef: (el: HTMLElement | null) => void;
}

function ItemRow(p: RowProps) {
  const { chart, apply, it } = p;
  const id = it.box.id;
  const a = it.arrow;
  const shown = !!a && !a.hidden;
  const ref = useRef<HTMLTextAreaElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const typing = useTyping();
  const labelTyping = useTyping();
  const caps = useCapsField(it.box.text, ref);
  const labelCaps = useCapsField(a?.label ?? '', labelRef);

  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 4}px`;
  }, [it.box.text, p.width, it.depth, shown, a?.label.length]);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!p.focus || !t) return;
    t.focus();
    if (isSampleText(id, t.value)) t.select();
    else t.setSelectionRange(t.value.length, t.value.length);
    t.scrollIntoView({ block: 'nearest' });
    p.onFocused();
  }, [p.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const look = rowLook(a);
  const selectMe = () => {
    if (!p.selected) p.select({ type: 'box', id });
  };
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      p.onEnter();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      p.onLevel(e.shiftKey ? -1 : 1);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      p.onMove(e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  const picking = p.pick !== undefined;
  const canPick = typeof p.pick === 'object' && p.pick.ok;

  return (
    <div className={`li${p.selected ? ' sel' : ''}`} role="listitem" ref={p.rowRef} style={{ '--d': it.depth } as CSSProperties}>
      <div
        className={`li-row${look.cls}${p.pick === 'from' ? ' from' : ''}${picking && !canPick && p.pick !== 'from' ? ' off' : ''}${
          p.marked.has(id) || (a && p.marked.has(a.id)) ? ' marked' : ''
        }`}
        style={look.style}
        onClick={(e) => {
          if (e.target === e.currentTarget) selectMe();
        }}
      >
        {typing.typing && !picking && (
          // While its text is typed in: Move out and Move in, as Shift+Tab and Tab, without taking the keyboard away.
          // They stay a moment after the field is left, so the row does not shift under a tap on it.
          <span className="li-levels">
            <button
              type="button"
              className="li-level"
              aria-label="Move out"
              title="Move out (Shift+Tab): after the box it is under"
              disabled={!canOutdent(chart, id)}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => p.onLevel(-1)}
            >
              <Icon name="outdent" />
            </button>
            <button
              type="button"
              className="li-level"
              aria-label="Move in"
              title="Move in (Tab): under the item above it, with an arrow from it"
              disabled={!canIndent(chart, id)}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => p.onLevel(1)}
            >
              <Icon name="indent" />
            </button>
          </span>
        )}
        {it.parent ? (
          <button
            type="button"
            className={`li-arrow${p.open ? ' open' : ''}`}
            aria-expanded={p.open}
            aria-label={`${arrowWords(a)}${it.side ? `, box on the ${it.side} of the one above` : ''}: change the arrow into “${boxCaption(it.box, 24)}”`}
            title={`${arrowWords(a)}. ${it.side ? `This box is on the ${it.side} of the one it is listed under, in the same row. ` : ''}Tap to change it.`}
            onClick={p.onArrow}
          >
            <ArrowMark
              dir={!shown ? 'none' : pointing(a)}
              kind={a?.kind}
              color={a ? arrowColor(a) : undefined}
              dash={a?.line?.dash}
              thick={!!a && isThick(a)}
            />
          </button>
        ) : (
          <span className="li-dot" aria-hidden>
            •
          </span>
        )}
        <textarea
          ref={ref}
          className="li-text"
          data-spot={`box:${id}`}
          value={it.box.text}
          rows={1}
          placeholder={p.first ? 'Type the first box…' : it.side ? `Box on the ${it.side}…` : it.parent ? 'Box under the one above…' : 'Box…'}
          aria-label={`Item ${boxCaption(it.box, 30)}, level ${it.depth + 1}`}
          enterKeyHint="next"
          readOnly={picking}
          onFocus={(e) => {
            typing.onFocus();
            caps.onFocus();
            selectMe();
            // A preset's sample text is there to be typed over: select it, once the tap has put its cursor down.
            const t = e.currentTarget;
            if (isSampleText(id, t.value)) setTimeout(() => document.activeElement === t && isSampleText(id, t.value) && t.select());
          }}
          onBlur={() => {
            typing.onBlur();
            caps.onBlur();
            if (p.typed.delete(id)) apply((c) => commitTyped(c, id).chart);
          }}
          onChange={(e) => {
            p.typed.add(id);
            caps.onTyped(e.currentTarget);
            apply((c) => updateBoxText(c, id, e.target.value), `text:${id}`);
          }}
          onKeyDown={(e) => {
            const t = e.currentTarget;
            if (e.key === 'Backspace' && !t.value) {
              e.preventDefault();
              // A held key stops once the item is empty: taking it away needs a press of its own.
              if (!e.repeat) p.onBackEmpty();
            } else if (e.key === 'ArrowUp' && !e.altKey && t.selectionStart === 0 && t.selectionEnd === 0) {
              e.preventDefault();
              p.onStep(-1);
            } else if (e.key === 'ArrowDown' && !e.altKey && t.selectionStart === t.value.length) {
              e.preventDefault();
              p.onStep(1);
            } else keys(e);
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text/plain');
            if (/\n/.test(text) && p.onPaste(text)) e.preventDefault();
          }}
        />
        {shown && (
          <input
            ref={labelRef}
            className={`li-label${a.label ? ' has' : ''}`}
            value={a.label}
            size={Math.max(5, Math.min(20, a.label.length + 1))}
            placeholder="label"
            data-label-of={a.id}
            data-spot={`label:${a.id}`}
            aria-label={`Label of the arrow into “${boxCaption(it.box, 24)}”`}
            title="The arrow's label"
            enterKeyHint="next"
            readOnly={picking}
            onFocus={() => {
              labelTyping.onFocus();
              labelCaps.onFocus();
              selectMe();
            }}
            onBlur={() => {
              labelTyping.onBlur();
              labelCaps.onBlur();
              // Leaving the field finishes the label: a one-word label gets its capital now.
              apply((c) => c);
            }}
            onChange={(e) => {
              labelCaps.onTyped(e.currentTarget);
              apply((c) => updateArrow(c, a.id, { label: e.target.value }), `label:${a.id}`);
            }}
            onKeyDown={keys}
          />
        )}
        {picking && p.pick !== 'from' && (
          <button
            type="button"
            className="li-pick"
            disabled={!canPick}
            aria-label={canPick ? `Arrow to “${boxCaption(it.box, 30)}”` : `No arrow can go to “${boxCaption(it.box, 30)}”`}
            onClick={p.onPick}
          >
            {!canPick && typeof p.pick === 'object' && p.pick.why && <span className="li-why">{p.pick.why}</span>}
          </button>
        )}
      </div>
      {typing.typing && !picking && <TermSuggest chart={chart} typed={it.box.text} onPick={(t) => apply((c) => updateBoxText(c, id, t))} className="li-under" />}
      {!picking && (
        <CapsHint
          typed={caps.typed}
          shown={it.box.text}
          className="li-under"
          onKeep={() => {
            apply((c) => setKeepCase(c, it.box.text, true, caps.typed));
            caps.forget();
          }}
        />
      )}
      {shown && !picking && (
        <CapsHint
          typed={labelCaps.typed}
          shown={a.label}
          className="li-under"
          onKeep={() => {
            apply((c) => setKeepCase(c, a.label, true, labelCaps.typed));
            labelCaps.forget();
          }}
        />
      )}
      {labelTyping.typing && shown && !picking && (
        <TermSuggest chart={chart} typed={a.label} onPick={(t) => apply((c) => updateArrow(c, a.id, { label: t }))} className="li-under" />
      )}
      {p.dup && p.selected && !picking && (
        <div className="dup-note li-under" role="status">
          <span className="hint">Another box has the same text.</span>
          <button type="button" className="small" onClick={() => apply(joinSameText)}>
            Make them one box
          </button>
        </div>
      )}
      {p.open && <ArrowCard chart={chart} apply={apply} select={p.select} it={it} arrow={a} own onClose={p.onArrow} />}
      {it.links.map((l) => (
        <LinkRow
          key={l.arrow.id}
          chart={chart}
          apply={apply}
          select={p.select}
          it={it}
          link={l}
          open={p.linkSel === l.arrow.id}
          picking={picking}
          marked={p.marked.has(l.arrow.id)}
        />
      ))}
    </div>
  );
}

/** Another arrow out of an item's box: where it goes, its label, and its settings. */
function LinkRow({
  chart,
  apply,
  select,
  it,
  link,
  open,
  picking,
  marked,
}: {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  it: OutlineItem;
  link: OutlineLink;
  open: boolean;
  picking: boolean;
  marked: boolean;
}) {
  const a = link.arrow;
  const look = rowLook(a);
  const typing = useTyping();
  const toggle = () => select(open ? { type: 'box', id: it.box.id } : { type: 'arrow', id: a.id });
  return (
    <>
      <div className={`li-row link${look.cls}${open ? ' open' : ''}${picking ? ' off' : ''}${marked ? ' marked' : ''}`} style={look.style}>
        <button
          type="button"
          className={`li-arrow${open ? ' open' : ''}`}
          aria-expanded={open}
          aria-label={`${arrowWords({ ...a, up: link.dir === 'up' ? true : undefined })} to “${boxCaption(link.other, 24)}”: change this arrow`}
          title="Another arrow from this box. Tap to change it."
          disabled={picking}
          onClick={toggle}
        >
          <ArrowMark dir={link.dir} kind={a.kind} color={arrowColor(a)} dash={a.line?.dash} thick={isThick(a)} />
        </button>
        <button type="button" className="li-link" disabled={picking} onClick={toggle} title="Another arrow from this box. Tap to change it.">
          <span className="hint">also to</span> {boxCaption(link.other, 40)}
        </button>
        <input
          className={`li-label${a.label ? ' has' : ''}`}
          value={a.label}
          size={Math.max(5, Math.min(20, a.label.length + 1))}
          placeholder="label"
          data-label-of={a.id}
          data-spot={`label:${a.id}`}
          aria-label={`Label of the arrow to “${boxCaption(link.other, 24)}”`}
          readOnly={picking}
          onFocus={typing.onFocus}
          onBlur={typing.onBlur}
          onChange={(e) => apply((c) => updateArrow(c, a.id, { label: e.target.value }), `label:${a.id}`)}
        />
      </div>
      {typing.typing && !picking && (
        <TermSuggest chart={chart} typed={a.label} onPick={(t) => apply((c) => updateArrow(c, a.id, { label: t }))} className="li-under link" />
      )}
      {open && <ArrowCard chart={chart} apply={apply} select={select} it={it} arrow={a} other={link.other} onClose={toggle} />}
    </>
  );
}

/** Makes, opens or takes away the flow chart beside an arrow. */
function BesideRow({ chart, apply, arrow, open }: { chart: Chart; apply: Apply; arrow: Arrow; open: (arrowId: string, boxId?: string) => void }) {
  const n = arrow.sideChart?.rows.reduce((k, r) => k + r.boxes.length, 0) ?? 0;
  return (
    <div className="ac-row beside">
      <span className="ac-name">Beside</span>
      {arrow.sideChart ? (
        <>
          <button type="button" className="small" title="Change the flow chart beside this arrow" onClick={() => open(arrow.id)}>
            <Icon name="pen" /> Flow chart beside it ({n} box{n === 1 ? '' : 'es'})
          </button>
          <button
            type="button"
            className="ghost icon danger"
            title="Remove the flow chart beside this arrow"
            aria-label="Remove the flow chart beside this arrow"
            onClick={() => apply((c) => removeSideChart(c, arrow.id))}
          >
            <Icon name="trash" />
          </button>
        </>
      ) : (
        <button
          type="button"
          className="ghost small"
          title="A small flow chart of its own, in a frame beside this arrow's label; its boxes can point into this chart"
          onClick={() => {
            const res = addSideChart(chart, arrow.id);
            if (!res.boxId) return;
            apply(() => res.chart);
            open(arrow.id, res.boxId);
          }}
        >
          <Icon name="plus" /> Flow chart beside this arrow
        </button>
      )}
    </div>
  );
}

/* ---------- an arrow's settings ---------- */

const DASHES: { dash: LineDash | undefined; title: string; da?: string }[] = [
  { dash: undefined, title: 'Solid line' },
  { dash: 'dashed', title: 'Dashed line', da: '5 3' },
  { dash: 'dotted', title: 'Dotted line', da: '0.1 4' },
];

function ArrowCard({
  chart,
  apply,
  select,
  it,
  arrow,
  own = false,
  other,
  onClose,
}: {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  it: OutlineItem;
  arrow: Arrow | undefined;
  /** The item's own arrow, from the box it is under. */
  own?: boolean;
  /** For a link: the box it goes to. */
  other?: Box;
  onClose: () => void;
}) {
  const id = it.box.id;
  const shown = !!arrow && !arrow.hidden;
  const openSideChart = useContext(SideChartOpener);
  const dir = !shown ? 'none' : arrow.up ? 'up' : 'down';
  const idx = useMemo(() => indexChart(chart), [chart]);
  const parent = it.parent ? idx.boxById.get(it.parent) : undefined;
  /** For the arrow of a box beside another: the side that box is on. */
  const side = own ? it.side : undefined;
  const there = `“${boxCaption(parent, 18)}”`;
  // "Down" is from the other box to this one, "up" the way back: sideways, that is towards this box's side or away from it.
  const dirs: readonly (readonly ['down' | 'up' | 'none', 'down' | 'up' | 'left' | 'right' | 'none', string, string])[] = side
    ? [
        [side === 'left' ? 'down' : 'up', 'left', 'Left', side === 'left' ? `Points left, from ${there} to this box` : `Points left, from this box to ${there}`],
        [side === 'left' ? 'up' : 'down', 'right', 'Right', side === 'left' ? `Points right, from this box to ${there}` : `Points right, from ${there} to this box`],
        ['none', 'none', 'No arrow', `No line is drawn; the box stays beside ${there}`],
      ]
    : [
        ['down', 'down', 'Down', 'Points down, from the box above to this one'],
        ['up', 'up', 'Up', 'Points up, from this box to the one above'],
        ['none', 'none', 'No arrow', 'No line is drawn; the box keeps its place under the one above'],
      ];
  const setDir = (d: 'down' | 'up' | 'none') => {
    const next = setOwnArrow(chart, id, { dir: d });
    if (next === chart) return;
    apply(() => next);
    if (!arrow) {
      const made = outline(next).find((x) => x.box.id === id)?.arrow;
      if (made) select({ type: 'arrow', id: made.id });
    }
  };
  const set = (patch: Parameters<typeof updateArrow>[2]) => arrow && apply((c) => updateArrow(c, arrow.id, patch));
  const head = arrow ? (arrow.up ? arrow.from : arrow.to) : undefined;
  const joined = !!arrow && !!head && !!joinOf(idx, head)?.arrows.some((x) => x.id === arrow.id);
  const notes = arrow ? sideTree(chart, arrow.id) : [];
  const color = arrow ? arrowColor(arrow) : ARROW_COLORS.default;
  const kinds: { kind: ArrowKind; text: string; title: string }[] = [
    { kind: 'default', text: 'Plain', title: 'A plain black arrow' },
    { kind: 'positive', text: 'Stimulates', title: 'Green arrow with ⊕' },
    { kind: 'negative', text: 'Inhibits', title: 'Red arrow with ⊖, ending in a flat bar' },
  ];

  return (
    <div className="arrow-card" role="group" aria-label="Arrow settings">
      <div className="ac-head">
        <b>
          {own
            ? dir === 'up'
              ? `Arrow from “${boxCaption(it.box, 18)}” ${side ? '' : 'up '}to ${there}`
              : `Arrow from ${there} to “${boxCaption(it.box, 18)}”`
            : `Arrow from “${boxCaption(it.box, 18)}” to “${boxCaption(other, 18)}”`}
        </b>
        <span className="spacer" />
        <button type="button" className="ghost small" onClick={onClose}>
          Done
        </button>
      </div>
      {own && (
        <div className="ac-row">
          <span className="ac-name">Direction</span>
          <div className="seg" role="radiogroup" aria-label="Arrow direction">
            {dirs.map(([d, mark, text, title]) => (
              <button key={d} type="button" role="radio" aria-checked={dir === d} className={dir === d ? 'on' : ''} title={title} onClick={() => setDir(d)}>
                <ArrowMark dir={mark} size={16} color="currentColor" /> {text}
              </button>
            ))}
          </div>
        </div>
      )}
      {shown ? (
        <>
          <div className="ac-row">
            <span className="ac-name">Type</span>
            <div className="seg" role="radiogroup" aria-label="Arrow type">
              {kinds.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  role="radio"
                  aria-checked={arrow.kind === k.kind}
                  className={arrow.kind === k.kind ? 'on' : ''}
                  title={k.title}
                  onClick={() => set({ kind: k.kind, color: undefined })}
                >
                  <ArrowMark dir={arrow.side ? pointing(arrow) : 'down'} kind={k.kind} color={ARROW_COLORS[k.kind]} size={16} /> {k.text}
                </button>
              ))}
            </div>
          </div>
          <div className="ac-row">
            <span className="ac-name">Line</span>
            <div className="seg" role="radiogroup" aria-label="Line pattern">
              {DASHES.map((d) => (
                <button
                  key={d.title}
                  type="button"
                  role="radio"
                  aria-checked={arrow.line?.dash === d.dash}
                  className={arrow.line?.dash === d.dash ? 'on' : ''}
                  title={d.title}
                  aria-label={d.title}
                  onClick={() => set({ line: { ...arrow.line, dash: d.dash } })}
                >
                  <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden>
                    <line x1="2" y1="5" x2="24" y2="5" stroke={color} strokeWidth="2" strokeDasharray={d.da} strokeLinecap={d.dash === 'dotted' ? 'round' : 'butt'} />
                  </svg>
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`toggle${isThick(arrow) ? ' on' : ''}`}
              aria-pressed={isThick(arrow)}
              title="A thicker line, for a main pathway or a strong effect"
              onClick={() => set({ line: { ...arrow.line, width: isThick(arrow) ? undefined : 2.6 } })}
            >
              <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden>
                <line x1="2" y1="5" x2="18" y2="5" stroke={color} strokeWidth="4" />
              </svg>
              Thick
            </button>
          </div>
          <div className="ac-row">
            <span className="ac-name">Colour</span>
            <div className="swatches" role="radiogroup" aria-label="Arrow colour">
              {ARROW_PALETTE.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  role="radio"
                  aria-checked={color === c.color}
                  aria-label={c.name}
                  title={c.name}
                  className={`swatch${color === c.color ? ' on' : ''}`}
                  style={{ background: c.color }}
                  onClick={() => set({ color: c.color })}
                />
              ))}
            </div>
          </div>
          {/* A sideways arrow has its label between its two boxes: no room for note boxes there. */}
          {!arrow.side && <div className="ac-row notes">
            <span className="ac-name">Notes</span>
            <div className="ac-notes">
              {notes.map((n) => (
                <div key={n.box.id} className="ac-note" style={{ marginLeft: n.depth * 14 }}>
                  <input
                    value={n.box.text}
                    data-spot={`side:${n.box.id}`}
                    placeholder="Text of the note box"
                    aria-label="Text of the note box beside the label"
                    onFocus={() => select({ type: 'box', id: n.box.id })}
                    onChange={(e) => apply((c) => updateBoxText(c, n.box.id, e.target.value), `text:${n.box.id}`)}
                  />
                  <button type="button" className="ghost icon danger" title="Remove this note box" aria-label="Remove this note box" onClick={() => apply((c) => removeBox(c, n.box.id))}>
                    <Icon name="x" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="ghost small"
                title="A small box beside this arrow's label, with a short arrow pointing at it"
                onClick={() => {
                  const res = addSideBox(chart, arrow.id);
                  if (res.boxId) apply(() => res.chart);
                }}
              >
                <Icon name="plus" /> Note box beside the label
              </button>
            </div>
          </div>}
          {!arrow.side && openSideChart && <BesideRow chart={chart} apply={apply} arrow={arrow} open={openSideChart} />}
        </>
      ) : (
        own && (
          <p className="hint ac-hint">
            {side
              ? `No line is drawn. The box stays on the ${side} of ${there}.`
              : arrow
                ? 'No line is drawn. The box keeps its place under the one above.'
                : 'This box has no arrow from the one above. Pick Down or Up to draw one.'}
          </p>
        )
      )}
      {(joined || !own) && (
        <div className="ac-row">
          {joined && head && (
            <button
              type="button"
              className="ghost small"
              title="This arrow runs together with others into the box it points at; that shared line can have its own label"
              onClick={() => select({ type: 'join', id: head })}
            >
              Label the joined line…
            </button>
          )}
          <span className="spacer" />
          {!own && arrow && (
            <button
              type="button"
              className="ghost small danger"
              onClick={() => {
                apply((c) => removeArrow(c, arrow.id));
                select({ type: 'box', id });
              }}
            >
              <Icon name="trash" /> Remove this arrow
            </button>
          )}
        </div>
      )}
    </div>
  );
}

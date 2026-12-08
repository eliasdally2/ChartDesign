import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { indexChart, joinOf } from '../../model/graph';
import { lostNotice } from '../../model/lost';
import type { Marks } from '../../model/marks';
import { boxKey } from '../../model/nl';
import {
  addItemAfter,
  canArrow,
  commitTyped,
  dropItem,
  indentItem,
  moveItem,
  outdentItem,
  outline,
  parseOutlineText,
  pasteItems,
  removeBranch,
  removeItem,
  type OutlineItem,
} from '../../model/outline';
import { findBox } from '../../model/ops';
import { duplicateTexts } from '../../model/terms';
import type { Chart } from '../../model/types';
import { SideChartOpener } from '../arrowParts';
import { boxCaption, Icon, type Linking, type Selection } from '../controls';
import type { Apply } from '../history';
import { BoxLook, JoinLook } from '../Look';
import { dropLine, type DropTarget, type ShownLine } from './drop';
import { blockEnd, levelFold, openAbove, shownItems, underCounts, type ShowLevel } from './fold';
import { ItemPanel } from './ItemPanel';
import { useDrag } from './useDrag';
import { WriteLine, type Pick } from './WriteLine';

export interface WriteProps {
  chart: Chart;
  apply: Apply;
  selection: Selection;
  /** Selects something; never the other end of the arrow being drawn, which only `onLinkTo` is. */
  select: (s: Selection) => void;
  /** Box whose text field should take the focus (it was just made, or moved). */
  focusBox: string | null;
  setFocusBox: (id: string | null) => void;
  /** The arrow being drawn: the next box tapped is its other end. */
  linking: Linking | null;
  setLinking: (l: Linking | null) => void;
  onLinkTo: (target: string) => void;
  /** Shown above the list (Ask AI). */
  top?: ReactNode;
  /** Opens the flow chart beside an arrow, to edit it (with the box to type in first); absent where none can be made. */
  onSideChart?: (arrowId: string, boxId?: string) => void;
  /** The box whose look the chart's toolbar asked for (its All settings), until it is shown. */
  lookRequest?: string | null;
  /** The look asked for is shown. */
  onLookShown?: () => void;
  /** What the AI's last answer changed: lines with those boxes or arrows are marked. */
  marks?: Marks;
  /** The items whose sub-items are hidden, by box id; kept while the app is open. */
  folded: ReadonlySet<string>;
  setFolded: (f: ReadonlySet<string>) => void;
  /** The Show level in force (null once an item was folded or opened by hand); kept next to `folded`. */
  level: ShowLevel | null;
  setLevel: (l: ShowLevel | null) => void;
  /** Says which arrows a change took away, with Undo. */
  onNotice?: (text: string) => void;
}

/** The item whose panel (⌄) is open: with its box's look open, or at the label of the arrow `label`. */
export type OpenPanel = { id: string; look?: boolean; label?: string };

/**
 * The chart written as a multi-level list: each line is a box, and a line one
 * level in hangs from the line above it, with an arrow from it. Every change
 * goes through the outline's operations, so the chart and the list stay one.
 */
export function WritePanel(p: WriteProps) {
  const { chart, apply, selection, select, setFocusBox, linking } = p;
  const marked = useMemo(() => new Set([...(p.marks?.boxes ?? []), ...(p.marks?.arrows ?? [])]), [p.marks]);
  const items = useMemo(() => outline(chart), [chart]);
  const at = useMemo(() => new Map(items.map((it, i) => [it.box.id, i])), [items]);
  const shown = useMemo(() => shownItems(items, p.folded), [items, p.folded]);
  const under = useMemo(() => underCounts(items), [items]);
  const dups = useMemo(() => new Set(duplicateTexts(chart).map((d) => d.key)), [chart]);
  const [panel, setPanel] = useState<OpenPanel | null>(null);
  /** The look of the selected note box is open at the top: a note box is not an item, so it has no panel. */
  const [noteLook, setNoteLook] = useState(false);
  const [width, setWidth] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const lineRefs = useRef(new Map<string, HTMLElement>());

  // The selected line: a box's own; for an arrow, or a note box beside an arrow's label, that of the box the arrow starts at.
  const note = selection?.type === 'box' ? chart.sideBoxes?.find((s) => s.id === selection.id) : undefined;
  const arrowId = selection?.type === 'arrow' ? selection.id : note?.arrowId;
  const arrow = arrowId ? chart.arrows.find((a) => a.id === arrowId) : undefined;
  const selId = arrow ? (arrow.up ? arrow.to : arrow.from) : selection && selection.type !== 'arrow' && !note ? selection.id : undefined;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A selected line is never left hidden: the items above it open when the selection changes or it moves under another item.
  const selParent = selId === undefined ? undefined : items[at.get(selId) ?? -1]?.parent;
  useEffect(() => {
    if (!selId) return;
    const next = openAbove(items, p.folded, selId);
    if (next === p.folded) return;
    p.setFolded(next);
    p.setLevel(null);
  }, [selId, selParent]); // eslint-disable-line react-hooks/exhaustive-deps
  const selShown = selId !== undefined && shown.some((it) => it.box.id === selId);

  // A panel goes with its item: deleted, or taken away by Undo or the chart's tools.
  useEffect(() => {
    if (panel && !at.has(panel.id)) setPanel(null);
  }, [panel, at]);
  // The chart's toolbar asked for a box's look (All settings), from this tab or another: an item's panel opens at it,
  // a note box's look opens at the top.
  useEffect(() => {
    const id = p.lookRequest;
    if (!id) return;
    p.onLookShown?.();
    if (at.has(id)) openPanel(id, { id, look: true });
    else if (id === note?.id) setNoteLook(true);
  }, [p.lookRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // The note box's look goes with the selection: it shows a note box made from it, and closes when something else is selected.
  const noteId = note?.id;
  useEffect(() => {
    if (!noteId) setNoteLook(false);
  }, [noteId]);
  /** A joined line selected on the chart: its label and type are at the top. */
  const joinHead = selection?.type === 'join' && joinOf(indexChart(chart), selection.id) ? selection.id : undefined;

  // Keep the selected line in view when it was picked on the chart.
  useEffect(() => {
    if (!selId) return;
    const el = lineRefs.current.get(selId);
    if (el && !el.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selId, arrowId, selShown]);

  /** Folds or opens one item by hand; a selected line that goes out of sight is replaced by the item. */
  const toggleFold = (id: string) => {
    const next = new Set(p.folded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    p.setFolded(next);
    p.setLevel(null);
    if (selId && !shownItems(items, next).some((it) => it.box.id === selId)) select({ type: 'box', id });
  };
  const showLevel = (l: ShowLevel) => {
    const next = levelFold(items, l);
    p.setFolded(next);
    p.setLevel(l);
    if (selId && !shownItems(items, next).some((it) => it.box.id === selId)) {
      // The selected line goes with its block: select the item that holds it.
      let top = items[at.get(selId) ?? -1];
      while (top && top.parent !== undefined && !shownItems(items, next).some((it) => it.box.id === top.box.id)) {
        top = items[at.get(top.parent) ?? -1];
      }
      if (top) select({ type: 'box', id: top.box.id });
    }
  };

  /** The text field of a line that has the focus, with that line's item. */
  const typingIn = (): { el: HTMLTextAreaElement; id: string } | undefined => {
    const el = document.activeElement;
    if (!(el instanceof HTMLTextAreaElement) || !el.matches('.wl-text')) return undefined;
    const id = el.closest<HTMLElement>('.wl')?.dataset.id;
    return id ? { el, id } : undefined;
  };
  /** Whether `other` is the item `id` or one of the items under it. */
  const holds = (id: string, other: string) => {
    const i = at.get(id) ?? -1;
    const j = at.get(other) ?? -1;
    return i >= 0 && j >= i && j <= i + (under.get(id) ?? 0);
  };
  /** A field to give the focus back to once a change is drawn, if moving the lines took it away: its cursor where it was. */
  const back = useRef<{ el: HTMLTextAreaElement; from: number; to: number } | null>(null);
  useLayoutEffect(() => {
    const b = back.current;
    back.current = null;
    if (!b || !b.el.isConnected || document.activeElement === b.el) return;
    b.el.focus({ preventScroll: true });
    b.el.setSelectionRange(b.from, b.to);
  });
  /** The items typed in since their text was last read: only what was typed is read for arrows, labels and new items. */
  const typed = useRef(new Set<string>());
  const commit = (c: Chart, id: string) => (typed.current.delete(id) ? commitTyped(c, id) : { chart: c, boxId: id });
  const created = (res: { chart: Chart; boxId: string }) => {
    if (!res.boxId) return;
    apply(() => res.chart);
    select({ type: 'box', id: res.boxId });
    setFocusBox(res.boxId);
  };
  /** Says which arrows went from `before` to `after`, if any did. */
  const tell = (before: Chart, after: Chart) => {
    const text = lostNotice(before, after);
    if (text) p.onNotice?.(text);
  };
  /**
   * A change to an item that may move its line, with the items under it. The items above it open in the same step, so
   * its line never leaves the list. The field being typed in keeps the focus: one in the item's block gives it to the
   * item's own line; one on another line keeps it. Arrows that went are told (unless `quiet`).
   */
  const act = (id: string, fn: (c: Chart) => Chart, quiet = false) => {
    const next = fn(chart);
    if (next === chart) return;
    const typing = typingIn();
    const open = openAbove(outline(next), p.folded, id);
    if (open !== p.folded) {
      p.setFolded(open);
      p.setLevel(null);
    }
    apply(() => next);
    if (typing && holds(id, typing.id)) setFocusBox(id);
    else if (typing) back.current = { el: typing.el, from: typing.el.selectionStart, to: typing.el.selectionEnd };
    if (!quiet) tell(chart, next);
  };
  const level = (id: string, dir: -1 | 1) => act(id, (c) => (dir > 0 ? indentItem(c, id) : outdentItem(c, id)));
  const remove = (it: OutlineItem) => {
    const i = shown.indexOf(it);
    if (i < 0 || items.length <= 1) return;
    const to = shown[i - 1] ?? shown[i + 1];
    const typing = !!typingIn();
    const next = removeItem(chart, it.box.id);
    apply(() => next);
    select({ type: 'box', id: to.box.id });
    if (typing) setFocusBox(to.box.id);
    tell(chart, next);
  };
  /**
   * Deletes an item from its panel, with everything under it when `branch`: the line before it, among those shown, is
   * selected. Sub-items that move up a level can land in the row of a box they had an arrow with: that arrow is told.
   */
  const del = (id: string, branch: boolean) => {
    const next = branch ? removeBranch(chart, id) : removeItem(chart, id);
    if (next === chart) return;
    const i = shown.findIndex((x) => x.box.id === id);
    const to = [...shown.slice(0, Math.max(i, 0)).reverse(), ...shown.slice(i + 1)].find((x) => findBox(next, x.box.id));
    apply(() => next);
    setPanel(null);
    if (to) select({ type: 'box', id: to.box.id });
    tell(chart, next);
  };
  const enter = (it: OutlineItem) => {
    const id = it.box.id;
    // Enter on an empty item under another takes it a level out, as in a word processor's list. That ends a
    // sub-list: the empty item's own arrow going is expected, so no notice (Undo still brings it back).
    if (!it.box.text.trim() && it.parent && !items.some((x) => x.parent === id)) {
      act(id, (c) => outdentItem(c, id), true);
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
  const openPanel = (id: string, open: OpenPanel | null) => {
    if (id !== selId) select({ type: 'box', id });
    setPanel(open);
  };

  /** The lines shown, in the scroller's own coordinates, for a drag. */
  const measure = (): ShownLine[] => {
    const el = scroller.current;
    if (!el) return [];
    const y0 = el.getBoundingClientRect().top + el.clientTop - el.scrollTop;
    return shown.flatMap((it) => {
      const id = it.box.id;
      const r = lineRefs.current.get(id)?.getBoundingClientRect();
      return r ? [{ id, depth: it.depth, top: r.top - y0, bottom: r.bottom - y0, folded: p.folded.has(id), end: blockEnd(items, id) }] : [];
    });
  };
  /**
   * A dragged item let go: it moves there with everything under it, in one step (a collapsed item it goes under opens),
   * and its line is selected; unless another line is being typed in, which stays the one worked on.
   */
  const drop = (id: string, t: DropTarget) => {
    const next = dropItem(chart, id, { after: t.after, depth: t.depth });
    if (next === chart) return;
    const typing = typingIn();
    act(id, () => next);
    if (!typing || holds(id, typing.id)) select({ type: 'box', id });
  };
  const { start, drag } = useDrag({ lines: measure, scroller, onDrop: drop });
  /** The lines a drag of the grip at `j` moves: it and those shown under it. */
  const blockAt = (j: number) => {
    const out = new Set([shown[j].box.id]);
    for (let k = j + 1; k < shown.length && shown[k].depth > shown[j].depth; k++) out.add(shown[k].box.id);
    return out;
  };
  const dragAt = drag ? shown.findIndex((it) => it.box.id === drag.id) : -1;
  const dragged = dragAt >= 0 ? blockAt(dragAt) : null;
  const dragUnder = drag ? (under.get(drag.id) ?? 0) : 0;
  /** The drop line and its tag, from where the item will really land: worked out again only when the gap or level changes. */
  const aim = drag?.target;
  const landing = useMemo(
    () => (drag && dragged ? dropLine(chart, drag.id, drag.target, measure(), dragged) : null),
    [chart, drag?.id, aim?.gap, aim?.depth, aim?.after, aim?.still], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** While an arrow is drawn: whether each other box can be its other end. */
  const targets = useMemo(() => {
    if (!linking) return null;
    const out = new Map<string, Pick>();
    for (const it of items) {
      const id = it.box.id;
      if (id !== linking.id) out.set(id, linking.way === 'out' ? canArrow(chart, linking.id, id) : canArrow(chart, id, linking.id));
    }
    return out;
  }, [chart, items, linking]);
  const linkFrom = linking ? boxCaption(items[at.get(linking.id) ?? -1]?.box, 24) : '';
  const lastTop = [...shown].reverse().find((it) => it.depth === 0) ?? shown[shown.length - 1];
  const fresh = items.length <= 1 && !items[0]?.box.text.trim();

  return (
    <SideChartOpener.Provider value={p.onSideChart}>
      <div className={`write${drag ? ' dragging' : ''}`}>
        {linking && (
          <div className="write-banner" role="status">
            <span>
              {linking.way === 'out' ? (
                <>
                  Tap the box the arrow from <b>{linkFrom}</b> should go to, here or on the chart.
                </>
              ) : (
                <>
                  Tap the box the arrow to <b>{linkFrom}</b> should come from, here or on the chart.
                </>
              )}
            </span>
            <button type="button" onClick={() => p.setLinking(null)}>
              Cancel
            </button>
          </div>
        )}
        {joinHead ? (
          <div className="look-panel" role="group" aria-label="Joined line">
            <div className="look-head">
              <b>Joined line</b>
              <span className="spacer" />
              <button type="button" className="ghost small" onClick={() => select({ type: 'box', id: joinHead })}>
                Done
              </button>
            </div>
            <JoinLook chart={chart} apply={apply} boxId={joinHead} />
          </div>
        ) : (
          noteLook &&
          note && (
            <div className="look-panel" role="group" aria-label="Look of the note box">
              <div className="look-head">
                <b>Look of the note box</b>
                <span className="spacer" />
                <button type="button" className="ghost small" onClick={() => setNoteLook(false)}>
                  Done
                </button>
              </div>
              <BoxLook chart={chart} apply={apply} boxId={note.id} select={select} />
            </div>
          )
        )}
        <div className="write-scroll" ref={scroller}>
          {p.top}
          <div className="write-show" role="group" aria-label="Show">
            <span className="write-show-label" aria-hidden>
              Show
            </span>
            {([1, 2, 3, 'all'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={p.level === l} onClick={() => showLevel(l)}>
                {l === 'all' ? 'All' : `Level ${l}`}
              </button>
            ))}
          </div>
          <div className={`write-list${linking ? ' picking' : ''}`} role="list" aria-label="The chart, written as a list">
            {shown.map((it, j) => {
              const id = it.box.id;
              return (
                <WriteLine
                  key={id}
                  chart={chart}
                  apply={apply}
                  select={select}
                  it={it}
                  width={width}
                  first={j === 0}
                  selected={id === selId}
                  dup={dups.has(boxKey(it.box.text))}
                  faded={!!dragged?.has(id)}
                  onGrip={(e) => start(e, id, it.depth, blockAt(j))}
                  marked={marked}
                  kids={under.get(id) ?? 0}
                  folded={p.folded.has(id)}
                  onFold={() => toggleFold(id)}
                  focus={p.focusBox === id}
                  typed={typed.current}
                  onFocused={() => setFocusBox(null)}
                  pick={targets ? (id === linking?.id ? 'from' : (targets.get(id) ?? { ok: false })) : undefined}
                  way={linking?.way ?? 'out'}
                  onPick={() => p.onLinkTo(id)}
                  open={panel?.id === id}
                  onOpen={() => openPanel(id, panel?.id === id ? null : { id })}
                  onLabel={() => openPanel(id, { id, label: it.arrow?.id })}
                  panel={
                    panel?.id === id && (
                      <ItemPanel
                        chart={chart}
                        apply={apply}
                        select={select}
                        it={it}
                        open={panel}
                        // Its label's field takes the focus once: a row drawn anew (Points moves it) does not take it again.
                        onLabelShown={() => setPanel((o) => (o?.label ? { id: o.id } : o))}
                        onClose={() => setPanel(null)}
                        change={(fn) => act(id, fn)}
                        onCreated={(res) => {
                          created(res);
                          tell(chart, res.chart);
                        }}
                        setLinking={p.setLinking}
                        under={under.get(id) ?? 0}
                        count={items.length}
                        onDelete={(branch) => del(id, branch)}
                      />
                    )
                  }
                  onEnter={() => enter(it)}
                  onBackEmpty={() => remove(it)}
                  onLevel={(d) => level(id, d)}
                  onMove={(d) => act(id, (c) => moveItem(c, id, d))}
                  onStep={(d) => {
                    const to = shown[j + d];
                    if (to) setFocusBox(to.box.id);
                  }}
                  onPaste={(text) => paste(it, text)}
                  lineRef={(el) => {
                    if (el) lineRefs.current.set(id, el);
                    else lineRefs.current.delete(id);
                  }}
                />
              );
            })}
          </div>
          {drag && landing && (
            <div className="wl-drop" style={{ top: landing.y, '--d': landing.depth } as CSSProperties}>
              <span className="wl-drop-tag">
                {`Level ${landing.depth + 1} · ${
                  landing.parent ? `under “${boxCaption(items[at.get(landing.parent) ?? -1]?.box, 30)}”` : 'top level'
                }`}
              </span>
            </div>
          )}
          {!linking && lastTop && (
            <button type="button" className="write-add" onClick={() => created(addItemAfter(chart, lastTop.box.id))}>
              <Icon name="plus" /> Add an item
            </button>
          )}
          {fresh && (
            <ul className="write-tips">
              <li>
                Type a box and press <b>Enter</b> for the next one.
              </li>
              <li>
                <b>→</b> puts an item under the one above it, with an arrow from it; <b>←</b> takes it back out (Tab and Shift+Tab on a keyboard).
              </li>
              <li>
                Hold <b>⠿</b> and drag to move an item with everything under it.
              </li>
              <li>
                <b>⌄</b> opens an item’s arrows, label, look and place.
              </li>
              <li>
                While typing: start with <code>+</code> or <code>-</code> for stimulates or inhibits, <code>(label)</code> for a label, and{' '}
                <code>A → B</code> for a box under a box. A name already in the chart gets an arrow to that box.
              </li>
            </ul>
          )}
        </div>
        {/* The card that follows the finger is in the page's body: inside the pane, a size container, it would be placed against the pane. */}
        {drag &&
          createPortal(
            <div className="wl-drag-card" style={{ left: drag.x, top: drag.y }} aria-hidden>
              <b>{boxCaption(items[at.get(drag.id) ?? -1]?.box, 40)}</b>
              {dragUnder > 0 && <span>{`+ ${dragUnder} sub-item${dragUnder === 1 ? '' : 's'}`}</span>}
            </div>,
            document.body,
          )}
      </div>
    </SideChartOpener.Provider>
  );
}

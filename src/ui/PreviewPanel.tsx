import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Layout } from '../layout/layout';
import { FONT_STACK, LINE_HEIGHT } from '../layout/text';
import { setKeepCase } from '../model/capitals';
import { findBox, updateArrow, updateBoxText } from '../model/ops';
import { addAboveItem, addBesideItem, addChildItem, addStepOnArrow, canAddStep, commitTyped } from '../model/outline';
import type { Marks } from '../model/marks';
import type { BoxStyle, Chart } from '../model/types';
import { buildScene, type Prim } from '../render/scene';
import { CapsHint, useCapsField } from './CapsHint';
import { LabelEditor, PlusButtons, SelectionBar, StepButton, type PlusWhere } from './ChartTools';
import { Icon, type Selection } from './controls';
import type { Apply } from './history';
import { TermSuggest } from './TermSuggest';

interface Props {
  chart: Chart;
  layout: Layout;
  apply: Apply;
  selection: Selection;
  select: (s: Selection) => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
  /** The editor on the left is hidden, so the chart has the whole width. */
  editorHidden: boolean;
  onToggleEditor: () => void;
  /** The arrow whose flow chart is being edited, to mark it on the chart. */
  besideOpen?: string;
  /** A tap on the flow chart beside an arrow: on one of its boxes or arrows (`part`), or anywhere in its frame. */
  onBeside?: (arrowId: string, part?: string) => void;
  /** The toolbar's All settings: the box's settings in the list. */
  onMore: (boxId: string) => void;
  /** The list waits for a tap on the box an arrow goes to: the chart shows no tools, so none covers a box. */
  picking?: boolean;
  /** What the AI's last answer changed: outlined on the chart. */
  marks?: Marks;
}

const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function renderPrim(p: Prim, key: number): ReactNode {
  const props: Record<string, string | number> = { key };
  for (const [k, v] of Object.entries(p.attrs)) props[camel(k)] = v;
  return createElement(p.tag, props, p.text);
}

/** Two taps (or clicks) on the same thing within this many ms count as a double tap. */
const DOUBLE_TAP_MS = 450;

export function PreviewPanel({ chart, layout, apply, selection, select, editing, setEditing, editorHidden, onToggleEditor, besideOpen, onBeside, onMore, picking, marks }: Props) {
  const scene = useMemo(() => buildScene(layout), [layout]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [avail, setAvail] = useState({ w: 800, h: 600 });
  const lastTap = useRef<{ id: string; t: number } | null>(null);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitScale = Math.max(0.25, Math.min(1.5, (avail.w - 80) / layout.width));
  const scale = zoom === 'fit' ? fitScale : zoom;
  const setScale = (s: number) => setZoom(Math.round(Math.max(0.25, Math.min(3, s)) * 100) / 100);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // A selection out of view (picked in the list, or just made) is brought into it.
  const selKey = selection ? `${selection.type}:${selection.id}` : '';
  useEffect(() => {
    const el = scrollRef.current;
    const holder = holderRef.current;
    if (!el || !holder || !selection) return;
    const L = layoutRef.current;
    const k = scaleRef.current;
    let r: { x: number; y: number; w: number; h: number } | undefined;
    if (selection.type === 'box') {
      const b = L.boxes.find((x) => x.id === selection.id);
      if (b) r = { x: b.x, y: b.y, w: b.width, h: b.height };
    } else {
      const pts = selection.type === 'arrow' ? L.arrows.find((a) => a.id === selection.id)?.points : L.joins.find((j) => j.boxId === selection.id)?.points;
      if (pts?.length) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      }
    }
    if (!r) return;
    const view = el.getBoundingClientRect();
    const h = holder.getBoundingClientRect();
    const [left, top] = [h.left + r.x * k, h.top + r.y * k];
    const [right, bottom] = [left + r.w * k, top + r.h * k];
    const outX = left < view.left || right > view.right;
    const outY = top < view.top || bottom > view.bottom;
    if (!outX && !outY) return;
    el.scrollBy({
      left: outX ? (left + right) / 2 - (view.left + view.right) / 2 : 0,
      top: outY ? (top + bottom) / 2 - (view.top + view.bottom) / 2 : 0,
      behavior: 'smooth',
    });
    // Only a new selection moves the chart, not every change to the chart while it stays selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);

  /** The arrow whose label is being typed on the chart. */
  const [labelEdit, setLabelEdit] = useState<string | null>(null);
  useEffect(() => {
    if (labelEdit && !(selection?.type === 'arrow' && selection.id === labelEdit)) setLabelEdit(null);
  }, [selection, labelEdit]);
  /** The box typed in on the chart since it was opened, so closing it reads arrows typed in it. */
  const typedOnChart = useRef<string | null>(null);
  // However the typing on the chart ends (leaving it, a tap elsewhere, Escape),
  // it is finished: arrows typed in a box are drawn, and capitals are given.
  const wasEditing = useRef<{ box: string | null; label: string | null }>({ box: null, label: null });
  useEffect(() => {
    const was = wasEditing.current;
    wasEditing.current = { box: editing, label: labelEdit };
    const box = was.box && was.box !== editing ? was.box : null;
    const label = was.label && was.label !== labelEdit;
    if (!box && !label) return;
    const changed = !!box && typedOnChart.current === box;
    if (changed) typedOnChart.current = null;
    apply((c) => (changed ? commitTyped(c, box).chart : c));
  }, [editing, labelEdit, apply]);

  // Pinch to zoom the chart (Safari gesture events on iPad and Mac trackpads;
  // Ctrl+wheel, which other browsers send for a trackpad pinch).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const clamp = (s: number) => Math.round(Math.max(0.25, Math.min(3, s)) * 100) / 100;
    let start = 1;
    const gStart = (e: Event) => {
      e.preventDefault();
      start = scaleRef.current;
    };
    const gChange = (e: Event) => {
      e.preventDefault();
      setZoom(clamp(start * (e as Event & { scale: number }).scale));
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(clamp(scaleRef.current * Math.exp(-e.deltaY / 200)));
    };
    el.addEventListener('gesturestart', gStart);
    el.addEventListener('gesturechange', gChange);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('gesturestart', gStart);
      el.removeEventListener('gesturechange', gChange);
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  /** True when this tap on `id` follows a tap on the same thing just before. */
  const isDoubleTap = (id: string) => {
    const now = Date.now();
    const prev = lastTap.current;
    const dbl = !!prev && prev.id === id && now - prev.t < DOUBLE_TAP_MS;
    lastTap.current = dbl ? null : { id, t: now };
    return dbl;
  };

  const deselect = () => {
    select(null);
    setEditing(null);
    setLabelEdit(null);
    // A tap on empty space in between: the next tap on a box is a first tap again.
    lastTap.current = null;
  };

  const lines = scene.groups.find((g) => g.key === 'lines');
  const legend = scene.groups.find((g) => g.key === 'legend');
  const labelGroups = scene.groups.filter((g) => g.ref?.type === 'arrow');
  const joinGroups = scene.groups.filter((g) => g.ref?.type === 'join');
  const boxGroups = scene.groups.filter((g) => g.ref?.type === 'box');
  const frameGroups = scene.groups.filter((g) => g.under);
  const besideGroups = scene.groups.filter((g) => g.ref?.type === 'beside' && !g.under);
  const openFrame = besideOpen ? layout.sideCharts.find((s) => s.arrowId === besideOpen)?.frame : undefined;
  /** A group of the flow chart beside an arrow: a tap opens it, at the box or arrow tapped. */
  const besideGroup = (g: (typeof scene.groups)[number]) => {
    const ref = g.ref as { type: 'beside'; id: string; part?: string };
    return (
      <g
        key={g.key}
        className="hit-group"
        data-beside={ref.id}
        data-part={ref.part}
        onClick={(e) => {
          e.stopPropagation();
          setEditing(null);
          onBeside?.(ref.id, ref.part);
        }}
      >
        {g.prims.map(renderPrim)}
      </g>
    );
  };
  const selBox = selection?.type === 'box' ? layout.boxes.find((b) => b.id === selection.id) : undefined;
  const selArrow = selection?.type === 'arrow' ? layout.arrows.find((a) => a.id === selection.id) : undefined;
  const selJoin = selection?.type === 'join' ? layout.joins.find((j) => j.boxId === selection.id) : undefined;
  const selectJoin = (boxId: string) => {
    setEditing(null);
    select({ type: 'join', id: boxId });
    if (isDoubleTap(`join:${boxId}`)) focusLabelInput();
  };
  const editBox = editing ? layout.boxes.find((b) => b.id === editing) : undefined;
  const labelArrow = labelEdit && selArrow?.id === labelEdit ? selArrow : undefined;
  const typing = !!editBox || !!labelArrow;
  /** The chart's tools show while nothing is typed on it and the list is not waiting for a box to be tapped. */
  const tools = !typing && !picking;
  /** The box with + buttons round it: a box of the chart's rows, selected. */
  const plusBox = tools && selBox && selBox.row >= 0 ? selBox : undefined;
  const stepArrow = tools && selArrow && canAddStep(chart, selArrow.id) ? selArrow : undefined;
  /** A new box, selected and open for typing. */
  const made = (res: { chart: Chart; boxId: string }) => {
    if (!res.boxId) return;
    apply(() => res.chart);
    select({ type: 'box', id: res.boxId });
    setEditing(res.boxId);
  };
  const addBox = (where: PlusWhere) => {
    if (!plusBox) return;
    const id = plusBox.id;
    made(where === 'below' ? addChildItem(chart, id) : where === 'above' ? addAboveItem(chart, id) : addBesideItem(chart, id, where));
  };
  const addStep = () => stepArrow && made(addStepOnArrow(chart, stepArrow.id));

  // Selection happens on click (a tap on a touch screen), so starting a
  // scroll with a finger on the chart does not change the selection.
  return (
    <div className="preview">
      <div
        className="canvas-scroll"
        ref={scrollRef}
        onClick={(e) => {
          const t = e.target as HTMLElement;
          if (t === e.currentTarget || t.classList.contains('canvas-inner')) deselect();
        }}
      >
        <div className="canvas-inner">
          <div className="chart-holder" ref={holderRef} style={{ width: layout.width * scale, height: layout.height * scale }}>
            <svg
              className="chart-svg"
              width={layout.width * scale}
              height={layout.height * scale}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              style={{ '--k': scale } as CSSProperties}
              role="img"
              aria-label={`Flowchart: ${chart.name}`}
            >
              <rect x={0} y={0} width={layout.width} height={layout.height} fill="#ffffff" onClick={deselect} />
              {frameGroups.map(besideGroup)}
              {/* Under the lines and boxes: a glow round what the AI changed. */}
              {marks && (
                <g className="ai-marks" pointerEvents="none">
                  {layout.arrows
                    .filter((a) => marks.arrows.includes(a.id))
                    .map((a) => (
                      <polyline key={a.id} className="ai-mark" data-mark-arrow={a.id} points={a.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" />
                    ))}
                  {layout.boxes
                    .filter((b) => marks.boxes.includes(b.id))
                    .map((b) => (
                      <rect key={b.id} className="ai-mark" data-mark-box={b.id} x={b.x - 5} y={b.y - 5} width={b.width + 10} height={b.height + 10} rx={11} fill="none" />
                    ))}
                </g>
              )}
              {lines && <g>{lines.prims.map(renderPrim)}</g>}
              {legend && (
                <g className="legend" pointerEvents="none">
                  {legend.prims.map(renderPrim)}
                </g>
              )}
              {(selArrow ?? selJoin) && (
                <polyline
                  className="sel-arrow"
                  points={(selArrow ?? selJoin)!.points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                />
              )}
              {layout.arrows.map((a) => (
                <polyline
                  key={`hit-${a.id}`}
                  className="hit"
                  data-arrow={a.id}
                  points={a.points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={12}
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditing(null);
                    select({ type: 'arrow', id: a.id });
                  }}
                >
                  <title>Arrow: tap to change it</title>
                </polyline>
              ))}
              {layout.joins.map((j) => (
                <polyline
                  key={`hit-join-${j.boxId}`}
                  className="hit-join"
                  data-join={j.boxId}
                  points={j.points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={12}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectJoin(j.boxId);
                  }}
                >
                  <title>Joined line: tap to label it</title>
                </polyline>
              ))}
              {joinGroups.map((g) => {
                const lb = layout.joins.find((j) => j.boxId === g.ref!.id)!.label!;
                return (
                  <g
                    key={g.key}
                    className="hit-group"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectJoin(g.ref!.id);
                    }}
                  >
                    <rect x={lb.x - 3} y={lb.y - 3} width={lb.width + 6} height={lb.height + 6} fill="transparent" />
                    {g.prims.map(renderPrim)}
                  </g>
                );
              })}
              {labelGroups.map((g) => {
                const a = layout.arrows.find((x) => x.id === g.ref!.id)!;
                const lb = a.label!;
                return (
                  <g
                    key={g.key}
                    className="hit-group"
                    data-label={a.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      // A tap on the label of the selected arrow types over it.
                      const was = selection?.type === 'arrow' && selection.id === a.id;
                      setEditing(null);
                      select({ type: 'arrow', id: a.id });
                      if (was) setLabelEdit(a.id);
                    }}
                  >
                    <rect x={lb.x - 3} y={lb.y - 3} width={lb.width + 6} height={lb.height + 6} fill="transparent" />
                    {g.prims.map(renderPrim)}
                  </g>
                );
              })}
              {boxGroups.map((g) => {
                const id = g.ref!.id;
                return (
                  <g
                    key={g.key}
                    className="hit-group"
                    data-box={id}
                    onClick={(e) => {
                      e.stopPropagation();
                      // A tap on the selected box, or a double tap, opens it for typing.
                      const was = selection?.type === 'box' && selection.id === id;
                      select({ type: 'box', id });
                      if (isDoubleTap(`box:${id}`) || was) setEditing(id);
                      else if (editing !== id) setEditing(null);
                    }}
                  >
                    {g.prims.map(renderPrim)}
                  </g>
                );
              })}
              {besideGroups.map(besideGroup)}
              {openFrame && (
                <rect
                  className="sel-box"
                  x={openFrame.x - 4}
                  y={openFrame.y - 4}
                  width={openFrame.width + 8}
                  height={openFrame.height + 8}
                  rx={14}
                  fill="none"
                  pointerEvents="none"
                />
              )}
              {selBox && !editBox && (
                <rect
                  className="sel-box"
                  x={selBox.x - 4}
                  y={selBox.y - 4}
                  width={selBox.width + 8}
                  height={selBox.height + 8}
                  rx={10}
                  fill="none"
                  pointerEvents="none"
                />
              )}
            </svg>
            {editBox && (
              <InlineEditor
                key={editBox.id}
                chart={chart}
                text={findBox(chart, editBox.id)?.text ?? ''}
                style={editBox.style}
                scale={scale}
                rect={editBox}
                padTop={Math.max(0, editBox.textTop - editBox.y)}
                onChange={(t) => {
                  typedOnChart.current = editBox.id;
                  apply((c) => updateBoxText(c, editBox.id, t), `text:${editBox.id}`);
                }}
                onKeep={(t, form) => apply((c) => setKeepCase(c, t, true, form))}
                onDone={() => setEditing(null)}
              />
            )}
            {plusBox && <PlusButtons box={plusBox} scale={scale} chart={chart} onAdd={addBox} />}
            {stepArrow && <StepButton arrow={stepArrow} scale={scale} onAdd={addStep} />}
            {tools && (selBox || selArrow) && (
              <SelectionBar
                chart={chart}
                layout={layout}
                selection={selection}
                scale={scale}
                apply={apply}
                select={select}
                onEditText={(id) => setEditing(id)}
                onEditLabel={(id) => setLabelEdit(id)}
                onMore={onMore}
              />
            )}
            {labelArrow && (
              <LabelEditor
                key={labelArrow.id}
                arrow={labelArrow}
                text={chart.arrows.find((a) => a.id === labelArrow.id)?.label ?? ''}
                scale={scale}
                onChange={(t) => apply((c) => updateArrow(c, labelArrow.id, { label: t }), `label:${labelArrow.id}`)}
                onKeep={(t, form) => apply((c) => setKeepCase(c, t, true, form))}
                onDone={() => setLabelEdit(null)}
              />
            )}
          </div>
        </div>
      </div>
      <div className="zoom" role="group" aria-label="View">
        <button
          type="button"
          className={`ghost small${editorHidden ? ' on' : ''}`}
          title={editorHidden ? 'Show the editor beside the chart' : 'Hide the editor, so the chart has the whole width'}
          aria-pressed={editorHidden}
          onClick={onToggleEditor}
        >
          <Icon name="panel" /> {editorHidden ? 'Show editor' : 'Full width'}
        </button>
        <span className="zoom-sep" />
        <button type="button" className="ghost icon" title="Zoom out" aria-label="Zoom out" onClick={() => setScale(scale / 1.2)}>
          <Icon name="zoom-out" />
        </button>
        <span className="zoom-value">{Math.round(scale * 100)}%</span>
        <button type="button" className="ghost icon" title="Zoom in" aria-label="Zoom in" onClick={() => setScale(scale * 1.2)}>
          <Icon name="zoom-in" />
        </button>
        <button
          type="button"
          className={`ghost icon${zoom === 'fit' ? ' on' : ''}`}
          title="Fit to width"
          aria-label="Fit to width"
          onClick={() => setZoom('fit')}
        >
          <Icon name="fit" />
        </button>
      </div>
    </div>
  );
}

/** Puts the cursor in a label's field in the list: an arrow's by its id, or the joined line's. */
function focusLabelInput(arrowId?: string) {
  const el = document.querySelector<HTMLInputElement>(arrowId ? `[data-label-of="${arrowId}"]` : '.look-panel .label-input');
  el?.focus();
  el?.select();
}

/**
 * Text editor laid over a box on the chart. It is plain HTML on top of the
 * SVG (not inside it), which keeps the on-screen keyboard and caret
 * behaving on iPad Safari.
 */
function InlineEditor(props: {
  chart: Chart;
  text: string;
  style: BoxStyle;
  scale: number;
  rect: { x: number; y: number; width: number; height: number };
  padTop: number;
  onChange: (t: string) => void;
  onKeep: (t: string, form: string) => void;
  onDone: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const caps = useCapsField(props.text, ref);
  // Focus in a layout effect, still inside the tap that opened the editor:
  // iPad Safari only shows the keyboard for focus given during a user action.
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  // Leaving the editor closes it a moment later, so a tap on a term under it
  // still lands if Safari takes the focus first; the tap brings the focus back.
  const closing = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closing.current), []);
  const onBlur = () => {
    caps.onBlur();
    window.clearTimeout(closing.current);
    closing.current = window.setTimeout(props.onDone, 250);
  };
  const pick = (t: string) => {
    window.clearTimeout(closing.current);
    props.onChange(t);
    ref.current?.focus();
  };
  const { style: s, scale: k, rect } = props;
  const height = Math.max(rect.height * k, s.fontSize * LINE_HEIGHT * k + 8);
  return (
    <>
      <textarea
        ref={ref}
        className="inline-editor"
        value={props.text}
        aria-label="Box text"
        spellCheck
        style={{
          left: rect.x * k,
          top: rect.y * k,
          width: rect.width * k,
          height,
          fontFamily: FONT_STACK,
          fontSize: s.fontSize * k,
          lineHeight: LINE_HEIGHT,
          fontWeight: s.bold ? 'bold' : 'normal',
          fontStyle: s.italic ? 'italic' : 'normal',
          color: s.textColor,
          background: s.fill,
          paddingTop: props.padTop * k,
          paddingLeft: 10 * k,
          paddingRight: 10 * k,
          borderRadius: s.shape === 'rounded' ? 8 * k : 0,
        }}
        onChange={(e) => {
          caps.onTyped(e.currentTarget);
          props.onChange(e.target.value);
        }}
        onFocus={() => {
          caps.onFocus();
          window.clearTimeout(closing.current);
        }}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            props.onDone();
          }
        }}
      />
      {/* Above the box, so it does not cover the terms under it. */}
      <CapsHint
        typed={caps.typed}
        shown={props.text}
        onKeep={() => {
          window.clearTimeout(closing.current);
          props.onKeep(props.text, caps.typed);
          caps.forget();
          ref.current?.focus();
        }}
        className="floating"
        style={{ left: (rect.x + rect.width / 2) * k, top: rect.y * k - 6 }}
      />
      {/* Terms to tap under the box; a tap keeps the editor open and its focus. */}
      <TermSuggest
        chart={props.chart}
        typed={props.text}
        onPick={pick}
        className="floating"
        style={{ left: (rect.x + rect.width / 2) * k, top: rect.y * k + height + 6 }}
      />
    </>
  );
}

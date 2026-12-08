import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Layout } from '../layout/layout';
import { FONT_STACK, LINE_HEIGHT } from '../layout/text';
import { setKeepCase } from '../model/capitals';
import { findBox, updateBoxText } from '../model/ops';
import type { BoxStyle, Chart } from '../model/types';
import { buildScene, type Prim } from '../render/scene';
import { CapsHint, useCapsField } from './CapsHint';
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
}

const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function renderPrim(p: Prim, key: number): ReactNode {
  const props: Record<string, string | number> = { key };
  for (const [k, v] of Object.entries(p.attrs)) props[camel(k)] = v;
  return createElement(p.tag, props, p.text);
}

/** Two taps (or clicks) on the same thing within this many ms count as a double tap. */
const DOUBLE_TAP_MS = 450;

export function PreviewPanel({ chart, layout, apply, selection, select, editing, setEditing, editorHidden, onToggleEditor, besideOpen, onBeside }: Props) {
  const scene = useMemo(() => buildScene(layout), [layout]);
  const scrollRef = useRef<HTMLDivElement>(null);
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

  const fitScale = Math.max(0.25, Math.min(1.5, (avail.w - 48) / layout.width));
  const scale = zoom === 'fit' ? fitScale : zoom;
  const setScale = (s: number) => setZoom(Math.round(Math.max(0.25, Math.min(3, s)) * 100) / 100);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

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
          <div className="chart-holder" style={{ width: layout.width * scale, height: layout.height * scale }}>
            <svg
              className="chart-svg"
              width={layout.width * scale}
              height={layout.height * scale}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              role="img"
              aria-label={`Flowchart: ${chart.name}`}
            >
              <rect x={0} y={0} width={layout.width} height={layout.height} fill="#ffffff" onClick={deselect} />
              {frameGroups.map(besideGroup)}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing(null);
                      select({ type: 'arrow', id: a.id });
                      if (isDoubleTap(`label:${a.id}`)) focusLabelInput(a.id);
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
                      select({ type: 'box', id });
                      if (isDoubleTap(`box:${id}`)) setEditing(id);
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
                onChange={(t) => apply((c) => updateBoxText(c, editBox.id, t), `text:${editBox.id}`)}
                onKeep={(t) => apply((c) => setKeepCase(c, t, true))}
                onDone={() => {
                  setEditing(null);
                  // Leaving the text finishes it: a single word gets its capital now.
                  apply((c) => c);
                }}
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
  onKeep: (t: string) => void;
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
          props.onKeep(props.text);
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

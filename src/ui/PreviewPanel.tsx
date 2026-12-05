import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Layout } from '../layout/layout';
import { FONT_STACK, LINE_HEIGHT } from '../layout/text';
import { indexChart, joinOf, otherEnd } from '../model/graph';
import {
  addSideBox,
  applyStyleToAll,
  findBox,
  removeArrow,
  removeBox,
  removeJoin,
  resetBoxStyle,
  setBoxCategory,
  shiftSideBoxLevel,
  sideTree,
  updateArrow,
  updateBoxStyle,
  updateBoxText,
  updateDefaultBoxStyle,
  updateJoin,
  updateSettings,
  updateSideBoxKind,
} from '../model/ops';
import { resolveBoxStyle, type BoxStyle, type Chart } from '../model/types';
import { buildScene, type Prim } from '../render/scene';
import { termList } from '../model/terms';
import { boxCaption, ColorField, DirectionPicker, Icon, KindPicker, LevelStepper, LineStylePicker, TextPicker, type Selection } from './controls';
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
}

const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function renderPrim(p: Prim, key: number): ReactNode {
  const props: Record<string, string | number> = { key };
  for (const [k, v] of Object.entries(p.attrs)) props[camel(k)] = v;
  return createElement(p.tag, props, p.text);
}

/** Two taps (or clicks) on the same thing within this many ms count as a double tap. */
const DOUBLE_TAP_MS = 450;

export function PreviewPanel({ chart, layout, apply, selection, select, editing, setEditing, editorHidden, onToggleEditor }: Props) {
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
      <Inspector chart={chart} apply={apply} selection={selection} select={select} setEditing={setEditing} />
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
                  <title>Arrow: tap to change its type or label</title>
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
                      if (isDoubleTap(`label:${a.id}`)) focusLabelInput();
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
                onDone={() => setEditing(null)}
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

function focusLabelInput() {
  const el = document.querySelector<HTMLInputElement>('.inspector .label-input');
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
  onDone: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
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
        onChange={(e) => props.onChange(e.target.value)}
        onFocus={() => window.clearTimeout(closing.current)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            props.onDone();
          }
        }}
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

const FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32];

function stepSize(cur: number, dir: 1 | -1) {
  if (dir > 0) return FONT_SIZES.find((s) => s > cur) ?? cur;
  return [...FONT_SIZES].reverse().find((s) => s < cur) ?? cur;
}

function SizeStepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="stepper" title={label}>
      <span className="field-label">{label}</span>
      <button type="button" className="ghost icon" aria-label={`Smaller ${label.toLowerCase()}`} onClick={() => onChange(stepSize(value, -1))}>
        −
      </button>
      <span className="stepper-value">{value}</span>
      <button type="button" className="ghost icon" aria-label={`Larger ${label.toLowerCase()}`} onClick={() => onChange(stepSize(value, 1))}>
        +
      </button>
    </div>
  );
}

function Inspector({
  chart,
  apply,
  selection,
  select,
  setEditing,
}: {
  chart: Chart;
  apply: Apply;
  selection: Selection;
  select: (s: Selection) => void;
  setEditing: (id: string | null) => void;
}) {
  const box = selection?.type === 'box' ? findBox(chart, selection.id) : undefined;
  const sideBox = selection?.type === 'box' ? chart.sideBoxes?.find((sb) => sb.id === selection.id) : undefined;
  const arrow = selection?.type === 'arrow' ? chart.arrows.find((a) => a.id === selection.id) : undefined;
  const terms = termList(chart);
  const items = terms.map((t) => t.text);
  const used = new Set(terms.filter((t) => t.used).map((t) => t.text));
  const idx = indexChart(chart);

  const join = selection?.type === 'join' ? joinOf(idx, selection.id) : null;
  const joinBox = join ? idx.boxById.get(selection!.id) : undefined;
  if (join && joinBox) {
    const value = joinBox.join ?? { label: '', kind: 'default' as const };
    const names = join.arrows.map((a) => boxCaption(idx.boxById.get(otherEnd(a, joinBox.id)), 18)).join(', ');
    return (
      <div className="inspector" aria-label="Joined line">
        <span className="insp-title" title={`The arrows from ${names} run together into “${boxCaption(joinBox)}”`}>
          Joined line
        </span>
        <KindPicker
          value={value.kind}
          label="Type of the joined line"
          onChange={(kind) => apply((c) => updateJoin(c, joinBox.id, { kind }))}
        />
        <input
          className="label-input wide"
          value={value.label}
          placeholder="Label of the joined line"
          aria-label="Joined line label"
          onChange={(e) => apply((c) => updateJoin(c, joinBox.id, { label: e.target.value }), `join:${joinBox.id}`)}
        />
        <TextPicker items={items} used={used} what="label" onPick={(t) => apply((c) => updateJoin(c, joinBox.id, { label: t }))} />
        <span className="hint">
          {join.arrows.length} arrows run together here: {names}
        </span>
        <span className="spacer" />
        <button
          type="button"
          className="ghost small danger"
          disabled={!joinBox.join}
          onClick={() => apply((c) => removeJoin(c, joinBox.id))}
          title="Clear the joined line's label and type"
        >
          <Icon name="trash" /> Clear
        </button>
      </div>
    );
  }

  if (box) {
    const s = resolveBoxStyle(box, chart.settings, chart.categories);
    const sideNode = sideBox ? sideTree(chart, sideBox.arrowId).find((n) => n.box.id === sideBox.id) : undefined;
    const cat = chart.categories?.find((k) => k.id === box.category);
    const set = (patch: Partial<BoxStyle>) => apply((c) => updateBoxStyle(c, box.id, patch));
    const custom = Object.keys(box.style).length > 0;
    return (
      <div className="inspector" aria-label="Box style">
        <span className="insp-title">{sideBox ? 'Label box' : 'Box'}</span>
        {sideBox && (
          <KindPicker
            value={sideBox.kind}
            label="Type of the label box's arrow"
            onChange={(kind) => apply((c) => updateSideBoxKind(c, sideBox.id, kind))}
          />
        )}
        {sideNode && (
          <LevelStepper level={sideNode.level} min={sideNode.min} onShift={(d) => apply((c) => shiftSideBoxLevel(c, sideNode.box.id, d))} />
        )}
        <SizeStepper label="Text" value={s.fontSize} onChange={(fontSize) => set({ fontSize })} />
        <div className="seg">
          <button type="button" className={s.bold ? 'on' : ''} aria-pressed={s.bold} title="Bold" aria-label="Bold" onClick={() => set({ bold: !s.bold })}>
            <b>B</b>
          </button>
          <button type="button" className={s.italic ? 'on' : ''} aria-pressed={s.italic} title="Italic" aria-label="Italic" onClick={() => set({ italic: !s.italic })}>
            <i>I</i>
          </button>
        </div>
        <ColorField label="Text" value={s.textColor} onChange={(textColor) => set({ textColor })} />
        {cat ? (
          <span className="color-field" title={`The box takes the colour of its category, “${cat.name || 'Unnamed category'}”`}>
            <span className="color-swatch" style={{ background: cat.color }} />
            <span className="color-label">Fill: category</span>
          </span>
        ) : (
          <ColorField label="Fill" value={s.fill} onChange={(fill) => set({ fill })} />
        )}
        <ColorField label="Border" value={s.stroke} onChange={(stroke) => set({ stroke })} />
        <label className="select-field" title="Border thickness">
          <span className="field-label">Line</span>
          <select value={s.strokeWidth} onChange={(e) => set({ strokeWidth: Number(e.target.value) })}>
            {[0, 0.75, 1, 1.5, 2, 3].map((w) => (
              <option key={w} value={w}>
                {w === 0 ? 'none' : `${w}px`}
              </option>
            ))}
          </select>
        </label>
        <div className="seg" role="radiogroup" aria-label="Corners">
          <button type="button" className={s.shape === 'rounded' ? 'on' : ''} title="Rounded corners" onClick={() => set({ shape: 'rounded' })}>
            ▢ Round
          </button>
          <button type="button" className={s.shape === 'rect' ? 'on' : ''} title="Square corners" onClick={() => set({ shape: 'rect' })}>
            □ Square
          </button>
        </div>
        {(chart.categories?.length ?? 0) > 0 && (
          <label className="select-field" title="The main part of the chart this box belongs to">
            <span className="field-label">Category</span>
            <select
              aria-label="Category of the box"
              value={cat?.id ?? ''}
              onChange={(e) => apply((c) => setBoxCategory(setBoxCategory(c, box.id, null), box.id, e.target.value || null))}
            >
              <option value="">None</option>
              {chart.categories!.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name.trim() || 'Unnamed category'}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="spacer" />
        <TextPicker items={items} used={used} what="box text" onPick={(t) => apply((c) => updateBoxText(c, box.id, t))} />
        <button type="button" className="ghost small" onClick={() => setEditing(box.id)} title="Edit the text here (or double-tap the box)">
          Edit text
        </button>
        <button type="button" className="ghost small" disabled={!custom} onClick={() => apply((c) => resetBoxStyle(c, box.id))} title="Back to the chart's default look">
          Reset
        </button>
        <button type="button" className="ghost small" onClick={() => apply((c) => applyStyleToAll(c, box.id))} title="Give every box this look">
          Use for all boxes
        </button>
        {sideBox && (
          <button
            type="button"
            className="ghost small"
            title="Another box, further out, with a short arrow pointing at this one"
            onClick={() => {
              const res = addSideBox(chart, sideBox.arrowId, '', sideBox.id);
              apply(() => res.chart);
              select({ type: 'box', id: res.boxId });
              setEditing(res.boxId);
            }}
          >
            <Icon name="plus" /> Box pointing here
          </button>
        )}
        {sideBox && (
          <button
            type="button"
            className="ghost small danger"
            onClick={() => {
              apply((c) => removeBox(c, box.id));
              select(null);
            }}
          >
            <Icon name="trash" /> Delete
          </button>
        )}
      </div>
    );
  }

  if (arrow) {
    const rowOf = (id: string) => chart.rows.findIndex((r) => r.boxes.some((b) => b.id === id));
    const loop = !!arrow.up && rowOf(arrow.to) - rowOf(arrow.from) > 1;
    const side = chart.sideBoxes?.find((sb) => sb.arrowId === arrow.id);
    const head = arrow.up ? arrow.from : arrow.to;
    const joined = !!joinOf(idx, head)?.arrows.some((a) => a.id === arrow.id);
    return (
      <div className="inspector" aria-label="Arrow">
        <span className="insp-title">{loop ? 'Loop' : 'Arrow'}</span>
        <DirectionPicker
          up={!!arrow.up}
          twoWay={chart.arrows.some((o) => o.id !== arrow.id && o.from === arrow.from && o.to === arrow.to)}
          onChange={(up) => apply((c) => updateArrow(c, arrow.id, { up }))}
        />
        <KindPicker value={arrow.kind} onChange={(kind) => apply((c) => updateArrow(c, arrow.id, { kind }))} />
        <LineStylePicker
          kind={arrow.kind}
          line={arrow.line}
          onPreset={(kind, line) => apply((c) => updateArrow(c, arrow.id, { kind, line }))}
          onLine={(line) => apply((c) => updateArrow(c, arrow.id, { line }))}
        />
        <input
          className="label-input wide"
          value={arrow.label}
          placeholder={joined ? 'This arrow only' : 'Label (optional)'}
          aria-label="Arrow label"
          onChange={(e) => apply((c) => updateArrow(c, arrow.id, { label: e.target.value }), `label:${arrow.id}`)}
        />
        <TextPicker items={items} used={used} what="label" onPick={(t) => apply((c) => updateArrow(c, arrow.id, { label: t }))} />
        {joined && (
          <button
            type="button"
            className="ghost small"
            title="This arrow runs together with others into the box it points at; label that joined line"
            onClick={() => select({ type: 'join', id: head })}
          >
            Joined line…
          </button>
        )}
        <span className="spacer" />
        {side && (
          <button type="button" className="ghost small" title="Select the first box beside the label" onClick={() => select({ type: 'box', id: side.id })}>
            Label box…
          </button>
        )}
        <button
          type="button"
          className="ghost small"
          title="A box beside the label, with a short arrow pointing at it"
          onClick={() => {
            const res = addSideBox(chart, arrow.id);
            apply(() => res.chart);
            select({ type: 'box', id: res.boxId });
            setEditing(res.boxId);
          }}
        >
          <Icon name="plus" /> Label box
        </button>
        <button
          type="button"
          className="ghost small danger"
          onClick={() => {
            apply((c) => removeArrow(c, arrow.id));
            select(null);
          }}
        >
          <Icon name="trash" /> Delete arrow
        </button>
      </div>
    );
  }

  const st = chart.settings;
  return (
    <div className="inspector" aria-label="Chart settings">
      <span className="insp-title">Whole chart</span>
      <SizeStepper
        label="Box text"
        value={st.boxStyle.fontSize}
        onChange={(fontSize) => apply((c) => updateDefaultBoxStyle(c, { fontSize }))}
      />
      <SizeStepper
        label="Labels"
        value={st.labelFontSize}
        onChange={(labelFontSize) => apply((c) => updateSettings(c, { labelFontSize }))}
      />
      <label className="range-field" title="Text in a box wraps onto a new line past this width">
        <span className="field-label">Wrap at</span>
        <input
          type="range"
          min={90}
          max={420}
          step={10}
          value={st.maxTextWidth}
          onChange={(e) => apply((c) => updateSettings(c, { maxTextWidth: Number(e.target.value) }), 'wrap')}
        />
        <span className="stepper-value">{st.maxTextWidth}px</span>
      </label>
      <span className="spacer" />
      <span className="hint">
        <span className="for-mouse">Click a box or arrow to style it · double-click a box to edit its text</span>
        <span className="for-touch">Tap a box or arrow to style it · double-tap a box to edit its text · pinch to zoom</span>
      </span>
    </div>
  );
}

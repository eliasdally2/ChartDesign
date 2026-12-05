import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Layout } from '../layout/layout';
import { FONT_STACK, LINE_HEIGHT } from '../layout/text';
import {
  applyStyleToAll,
  removeArrow,
  resetBoxStyle,
  updateArrow,
  updateBoxStyle,
  updateBoxText,
  updateDefaultBoxStyle,
  updateSettings,
} from '../model/ops';
import { resolveBoxStyle, type BoxStyle, type Chart } from '../model/types';
import { buildScene, type Prim } from '../render/scene';
import { ColorField, Icon, KindPicker, type Selection } from './controls';
import type { Apply } from './history';

interface Props {
  chart: Chart;
  layout: Layout;
  apply: Apply;
  selection: Selection;
  select: (s: Selection) => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
}

const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function renderPrim(p: Prim, key: number): ReactNode {
  const props: Record<string, string | number> = { key };
  for (const [k, v] of Object.entries(p.attrs)) props[camel(k)] = v;
  return createElement(p.tag, props, p.text);
}

export function PreviewPanel({ chart, layout, apply, selection, select, editing, setEditing }: Props) {
  const scene = useMemo(() => buildScene(layout), [layout]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [avail, setAvail] = useState({ w: 800, h: 600 });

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

  const lines = scene.groups.find((g) => g.key === 'lines');
  const labelGroups = scene.groups.filter((g) => g.ref?.type === 'arrow');
  const boxGroups = scene.groups.filter((g) => g.ref?.type === 'box');
  const selBox = selection?.type === 'box' ? layout.boxes.find((b) => b.id === selection.id) : undefined;
  const selArrow = selection?.type === 'arrow' ? layout.arrows.find((a) => a.id === selection.id) : undefined;
  const editBox = editing ? layout.boxes.find((b) => b.id === editing) : undefined;

  return (
    <div className="preview">
      <Inspector chart={chart} apply={apply} selection={selection} select={select} setEditing={setEditing} />
      <div
        className="canvas-scroll"
        ref={scrollRef}
        onMouseDown={(e) => {
          const t = e.target as HTMLElement;
          if (t === e.currentTarget || t.classList.contains('canvas-inner')) {
            select(null);
            setEditing(null);
          }
        }}
      >
        <div className="canvas-inner">
          <svg
            className="chart-svg"
            width={layout.width * scale}
            height={layout.height * scale}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            role="img"
            aria-label={`Flowchart: ${chart.name}`}
          >
            <rect
              x={0}
              y={0}
              width={layout.width}
              height={layout.height}
              fill="#ffffff"
              onMouseDown={() => {
                select(null);
                setEditing(null);
              }}
            />
            {lines && <g>{lines.prims.map(renderPrim)}</g>}
            {selArrow && (
              <polyline
                className="sel-arrow"
                points={selArrow.points.map((p) => `${p.x},${p.y}`).join(' ')}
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
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setEditing(null);
                  select({ type: 'arrow', id: a.id });
                }}
              >
                <title>Arrow — click to change its type or label</title>
              </polyline>
            ))}
            {labelGroups.map((g) => {
              const a = layout.arrows.find((x) => x.id === g.ref!.id)!;
              const lb = a.label!;
              return (
                <g
                  key={g.key}
                  className="hit-group"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setEditing(null);
                    select({ type: 'arrow', id: a.id });
                  }}
                  onDoubleClick={() => focusLabelInput()}
                >
                  <rect x={lb.x - 3} y={lb.y - 3} width={lb.width + 6} height={lb.height + 6} fill="transparent" />
                  {g.prims.map(renderPrim)}
                </g>
              );
            })}
            {boxGroups.map((g) => (
              <g
                key={g.key}
                className="hit-group"
                data-box={g.ref!.id}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  if (editing !== g.ref!.id) setEditing(null);
                  select({ type: 'box', id: g.ref!.id });
                }}
                onDoubleClick={() => setEditing(g.ref!.id)}
              >
                {g.prims.map(renderPrim)}
              </g>
            ))}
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
            {editBox && (
              <foreignObject x={editBox.x} y={editBox.y} width={editBox.width} height={editBox.height}>
                <InlineEditor
                  key={editBox.id}
                  text={chart.rows.flatMap((r) => r.boxes).find((b) => b.id === editBox.id)?.text ?? ''}
                  style={editBox.style}
                  padTop={Math.max(0, editBox.textTop - editBox.y)}
                  onChange={(t) => apply((c) => updateBoxText(c, editBox.id, t), `text:${editBox.id}`)}
                  onDone={() => setEditing(null)}
                />
              </foreignObject>
            )}
          </svg>
        </div>
      </div>
      <div className="zoom" role="group" aria-label="Zoom">
        <button type="button" className="ghost icon" title="Zoom out" onClick={() => setScale(scale / 1.2)}>
          <Icon name="zoom-out" />
        </button>
        <span className="zoom-value">{Math.round(scale * 100)}%</span>
        <button type="button" className="ghost icon" title="Zoom in" onClick={() => setScale(scale * 1.2)}>
          <Icon name="zoom-in" />
        </button>
        <button
          type="button"
          className={`ghost icon${zoom === 'fit' ? ' on' : ''}`}
          title="Fit to width"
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

function InlineEditor(props: {
  text: string;
  style: BoxStyle;
  padTop: number;
  onChange: (t: string) => void;
  onDone: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const s = props.style;
  return (
    <textarea
      ref={ref}
      className="inline-editor"
      value={props.text}
      aria-label="Box text"
      spellCheck
      style={{
        fontFamily: FONT_STACK,
        fontSize: s.fontSize,
        lineHeight: LINE_HEIGHT,
        fontWeight: s.bold ? 'bold' : 'normal',
        fontStyle: s.italic ? 'italic' : 'normal',
        color: s.textColor,
        background: s.fill,
        paddingTop: props.padTop,
        borderRadius: s.shape === 'rounded' ? 8 : 0,
      }}
      onChange={(e) => props.onChange(e.target.value)}
      onBlur={props.onDone}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          props.onDone();
        }
      }}
    />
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
  const box = selection?.type === 'box' ? chart.rows.flatMap((r) => r.boxes).find((b) => b.id === selection.id) : undefined;
  const arrow = selection?.type === 'arrow' ? chart.arrows.find((a) => a.id === selection.id) : undefined;

  if (box) {
    const s = resolveBoxStyle(box, chart.settings);
    const set = (patch: Partial<BoxStyle>) => apply((c) => updateBoxStyle(c, box.id, patch));
    const custom = Object.keys(box.style).length > 0;
    return (
      <div className="inspector" aria-label="Box style">
        <span className="insp-title">Box</span>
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
        <ColorField label="Fill" value={s.fill} onChange={(fill) => set({ fill })} />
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
        <span className="spacer" />
        <button type="button" className="ghost small" onClick={() => setEditing(box.id)} title="Edit the text here (or double-click the box)">
          Edit text
        </button>
        <button type="button" className="ghost small" disabled={!custom} onClick={() => apply((c) => resetBoxStyle(c, box.id))} title="Back to the chart's default look">
          Reset
        </button>
        <button type="button" className="ghost small" onClick={() => apply((c) => applyStyleToAll(c, box.id))} title="Give every box this look">
          Use for all boxes
        </button>
      </div>
    );
  }

  if (arrow) {
    return (
      <div className="inspector" aria-label="Arrow">
        <span className="insp-title">Arrow</span>
        <KindPicker value={arrow.kind} onChange={(kind) => apply((c) => updateArrow(c, arrow.id, { kind }))} />
        <input
          className="label-input wide"
          value={arrow.label}
          placeholder="Label (optional)"
          aria-label="Arrow label"
          onChange={(e) => apply((c) => updateArrow(c, arrow.id, { label: e.target.value }), `label:${arrow.id}`)}
        />
        <span className="spacer" />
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
      <span className="hint">Click a box or arrow to style it · double-click a box to edit its text</span>
    </div>
  );
}

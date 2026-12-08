import { setKeepCase } from '../model/capitals';
import { indexChart, joinOf, meetingOf, otherEnd } from '../model/graph';
import { boxKey } from '../model/nl';
import {
  addSideBox,
  applyStyleToAll,
  findBox,
  removeBox,
  removeJoin,
  resetBoxStyle,
  setApart,
  setBoxCategory,
  setJoined,
  shiftSideBoxLevel,
  sideTree,
  updateBoxStyle,
  updateDefaultBoxStyle,
  updateJoin,
  updateSettings,
  updateSideBoxKind,
} from '../model/ops';
import { APART_GAP, resolveBoxStyle, type Box, type BoxStyle, type Chart } from '../model/types';
import { boxCaption, ColorField, Icon, KindPicker, LevelStepper, type Selection } from './controls';
import type { Apply } from './history';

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

/**
 * Where two or more arrows point at a box: apart, meeting the box an even gap
 * from each other either side of its middle, or joined into one line.
 */
function ApartField({ chart, apply, box }: { chart: Chart; apply: Apply; box: Box }) {
  const meeting = meetingOf(indexChart(chart), box.id);
  if (!meeting) return null;
  const n = meeting.arrows.length;
  const joined = !!box.joined;
  const gap = box.apart ?? APART_GAP.start;
  return (
    <div className="look look-wide apart-field" aria-label="Arrows into the box">
      <span className="field-label">{n} arrows in</span>
      <div className="seg" role="group" aria-label={`The ${n} arrows into the box`}>
        <button
          type="button"
          className={joined ? '' : 'on'}
          aria-pressed={!joined}
          title="Each comes into the box on its own, the same gap from the next"
          onClick={() => apply((c) => setJoined(c, box.id, false))}
        >
          Apart
        </button>
        <button type="button" className={joined ? 'on' : ''} aria-pressed={joined} title="They run together into one line" onClick={() => apply((c) => setJoined(c, box.id, true))}>
          Joined
        </button>
      </div>
      {!joined && (
        <label className="range-field" title="Space between each two arrows where they meet the box, either side of its middle">
          <span className="field-label">Gap</span>
          <input
            type="range"
            min={APART_GAP.min}
            max={APART_GAP.max}
            step={2}
            value={gap}
            aria-label="Gap between the arrows into the box"
            onChange={(e) => apply((c) => setApart(c, box.id, Number(e.target.value)), `apart:${box.id}`)}
          />
          <span className="stepper-value">{gap}px</span>
        </label>
      )}
    </div>
  );
}

/** How one box looks: its text, colours, border and category. Also a label box's own arrow and place. */
export function BoxLook({ chart, apply, boxId, select }: { chart: Chart; apply: Apply; boxId: string; select: (s: Selection) => void }) {
  const box = findBox(chart, boxId);
  if (!box) return null;
  const sideBox = chart.sideBoxes?.find((sb) => sb.id === boxId);
  const s = resolveBoxStyle(box, chart.settings, chart.categories);
  const sideNode = sideBox ? sideTree(chart, sideBox.arrowId).find((n) => n.box.id === sideBox.id) : undefined;
  const cat = chart.categories?.find((k) => k.id === box.category);
  const set = (patch: Partial<BoxStyle>) => apply((c) => updateBoxStyle(c, box.id, patch));
  const custom = Object.keys(box.style).length > 0;
  const kept = !!chart.keepCase?.includes(boxKey(box.text));
  return (
    <div className="look" aria-label="Box look">
      {sideBox && (
        <KindPicker value={sideBox.kind} label="Type of the note box's arrow" onChange={(kind) => apply((c) => updateSideBoxKind(c, sideBox.id, kind))} />
      )}
      {sideNode && <LevelStepper level={sideNode.level} min={sideNode.min} onShift={(d) => apply((c) => shiftSideBoxLevel(c, sideNode.box.id, d))} />}
      {!sideBox && <ApartField chart={chart} apply={apply} box={box} />}
      <SizeStepper label="Text" value={s.fontSize} onChange={(fontSize) => set({ fontSize })} />
      <div className="seg">
        <button type="button" className={s.bold ? 'on' : ''} aria-pressed={s.bold} title="Bold" aria-label="Bold" onClick={() => set({ bold: !s.bold })}>
          <b>B</b>
        </button>
        <button type="button" className={s.italic ? 'on' : ''} aria-pressed={s.italic} title="Italic" aria-label="Italic" onClick={() => set({ italic: !s.italic })}>
          <i>I</i>
        </button>
      </div>
      <button
        type="button"
        className={`small${kept ? ' on' : ''}`}
        aria-pressed={kept}
        disabled={!box.text.trim()}
        title="Keep this text as you typed it: the app does not give it a capital letter, here or wherever it is used"
        onClick={() => apply((c) => setKeepCase(c, box.text, !kept))}
      >
        Keep as typed (don't capitalize)
      </button>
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
        <span className="field-label">Width</span>
        <select aria-label="Border thickness" value={s.strokeWidth} onChange={(e) => set({ strokeWidth: Number(e.target.value) })}>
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
      <button type="button" className="ghost small" disabled={!custom} onClick={() => apply((c) => resetBoxStyle(c, box.id))} title="Back to the chart's own look">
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
            select({ type: 'arrow', id: sideBox.arrowId });
          }}
        >
          <Icon name="trash" /> Delete
        </button>
      )}
    </div>
  );
}

/** The line where two or more arrows run together into a box: its own label and type. */
export function JoinLook({ chart, apply, boxId }: { chart: Chart; apply: Apply; boxId: string }) {
  const idx = indexChart(chart);
  const join = joinOf(idx, boxId);
  const box = idx.boxById.get(boxId);
  if (!join || !box) return null;
  const value = box.join ?? { label: '', kind: 'default' as const };
  const names = join.arrows.map((a) => boxCaption(idx.boxById.get(otherEnd(a, box.id)), 18)).join(', ');
  return (
    <div className="look" aria-label="Joined line">
      <span className="hint look-wide">
        {join.arrows.length} arrows run together into “{boxCaption(box, 24)}”: {names}. This labels the line they share.
      </span>
      <KindPicker value={value.kind} label="Type of the joined line" onChange={(kind) => apply((c) => updateJoin(c, box.id, { kind }))} />
      <input
        className="label-input wide"
        value={value.label}
        placeholder="Label of the joined line"
        aria-label="Joined line label"
        data-spot={`join:${box.id}`}
        onChange={(e) => apply((c) => updateJoin(c, box.id, { label: e.target.value }), `join:${box.id}`)}
      />
      <button type="button" className="ghost small danger" disabled={!box.join} onClick={() => apply((c) => removeJoin(c, box.id))} title="Clear the joined line's label and type">
        <Icon name="trash" /> Clear
      </button>
    </div>
  );
}

/** The look every box and label starts from. */
export function ChartLook({ chart, apply }: { chart: Chart; apply: Apply }) {
  const st = chart.settings;
  return (
    <div className="look" aria-label="Chart look">
      <SizeStepper label="Box text" value={st.boxStyle.fontSize} onChange={(fontSize) => apply((c) => updateDefaultBoxStyle(c, { fontSize }))} />
      <SizeStepper label="Labels" value={st.labelFontSize} onChange={(labelFontSize) => apply((c) => updateSettings(c, { labelFontSize }))} />
      <label className="range-field" title="Text in a box wraps onto a new line past this width">
        <span className="field-label">Wrap at</span>
        <input
          type="range"
          min={90}
          max={420}
          step={10}
          value={st.maxTextWidth}
          aria-label="Width at which box text wraps"
          onChange={(e) => apply((c) => updateSettings(c, { maxTextWidth: Number(e.target.value) }), 'wrap')}
        />
        <span className="stepper-value">{st.maxTextWidth}px</span>
      </label>
    </div>
  );
}

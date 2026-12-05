import type { ReactNode } from 'react';
import {
  ARROW_COLORS,
  ARROW_PRESETS,
  LINE_WIDTH,
  LINE_WIDTHS,
  presetOf,
  type ArrowKind,
  type Box,
  type LineDash,
  type LineStyle,
} from '../model/types';

/** A box, an arrow, or the joined line into a box (by the box's id). */
export type Selection = { type: 'box'; id: string } | { type: 'arrow'; id: string } | { type: 'join'; id: string } | null;

/** Three-way switch between the arrow presets. */
export function KindPicker({
  value,
  onChange,
  label = 'Arrow type',
}: {
  value: ArrowKind;
  onChange: (k: ArrowKind) => void;
  label?: string;
}) {
  const opts: { kind: ArrowKind; label: ReactNode; title: string }[] = [
    { kind: 'default', label: <ArrowGlyph color={ARROW_COLORS.default} />, title: 'Black arrow' },
    { kind: 'positive', label: <span style={{ color: ARROW_COLORS.positive }}>⊕</span>, title: 'Green arrow with ⊕' },
    { kind: 'negative', label: <span style={{ color: ARROW_COLORS.negative }}>⊖</span>, title: 'Red inhibiting arrow with ⊖, ending in a flat bar' },
  ];
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {opts.map((o) => (
        <button
          key={o.kind}
          type="button"
          role="radio"
          aria-checked={value === o.kind}
          className={value === o.kind ? 'on' : ''}
          title={o.title}
          aria-label={o.title}
          onClick={() => onChange(o.kind)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * An arrow's look: a ready-made preset (type and line together), or the line
 * on its own, solid, dashed or dotted, and how thick.
 */
export function LineStylePicker({
  kind,
  line,
  onPreset,
  onLine,
}: {
  kind: ArrowKind;
  line: LineStyle | undefined;
  onPreset: (kind: ArrowKind, line: LineStyle) => void;
  onLine: (line: LineStyle) => void;
}) {
  const preset = presetOf(kind, line);
  const dash = line?.dash;
  const width = line?.width ?? LINE_WIDTH;
  const dashes: { dash: LineDash | undefined; title: string; da?: string }[] = [
    { dash: undefined, title: 'Solid line' },
    { dash: 'dashed', title: 'Dashed line', da: '4 2.5' },
    { dash: 'dotted', title: 'Dotted line', da: '0.1 3' },
  ];
  return (
    <div className="line-style">
      <label className="select-field" title="Ready-made arrow looks">
        <span className="field-label">Style</span>
        <select
          aria-label="Arrow style preset"
          value={preset?.id ?? ''}
          onChange={(e) => {
            const p = ARROW_PRESETS.find((x) => x.id === e.target.value);
            if (p) onPreset(p.kind, p.line);
          }}
        >
          {!preset && <option value="">Custom</option>}
          {ARROW_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <div className="seg" role="radiogroup" aria-label="Line pattern">
        {dashes.map((d) => (
          <button
            key={d.title}
            type="button"
            role="radio"
            aria-checked={dash === d.dash}
            className={dash === d.dash ? 'on' : ''}
            title={d.title}
            aria-label={d.title}
            onClick={() => onLine({ ...line, dash: d.dash })}
          >
            <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden>
              <line
                x1="2"
                y1="5"
                x2="20"
                y2="5"
                stroke={ARROW_COLORS[kind]}
                strokeWidth="2"
                strokeDasharray={d.da}
                strokeLinecap={d.dash === 'dotted' ? 'round' : 'butt'}
              />
            </svg>
          </button>
        ))}
      </div>
      <label className="select-field" title="How thick the line is">
        <span className="field-label">Width</span>
        <select aria-label="Line thickness" value={String(width)} onChange={(e) => onLine({ ...line, width: Number(e.target.value) })}>
          {!LINE_WIDTHS.some((w) => Math.abs(w.width - width) < 0.01) && <option value={String(width)}>{width}px</option>}
          {LINE_WIDTHS.map((w) => (
            <option key={w.width} value={String(w.width)}>
              {w.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** A label box's column out from its label: nearer (−) or further out (+). */
export function LevelStepper({ level, min, onShift }: { level: number; min: number; onShift: (delta: number) => void }) {
  return (
    <span className="stepper" title="Column out from the label. Boxes pointing at this one move with it.">
      <span className="field-label">Level</span>
      <button type="button" className="ghost icon" aria-label="Move nearer the label" disabled={level <= min} onClick={() => onShift(-1)}>
        −
      </button>
      <span className="stepper-value" aria-label="Level">
        {level}
      </span>
      <button type="button" className="ghost icon" aria-label="Move further out from the label" onClick={() => onShift(1)}>
        +
      </button>
    </span>
  );
}

/**
 * Down or up. `words` name the two ways as seen from where the switch sits.
 */
export function DirectionPicker({
  up,
  onChange,
  words = ['Down', 'Up'],
  twoWay = false,
}: {
  up: boolean;
  onChange: (up: boolean) => void;
  words?: [string, string];
  /** Another arrow joins the same two boxes the other way, so this one cannot turn round. */
  twoWay?: boolean;
}) {
  const locked = 'Another arrow already joins these two boxes the other way';
  return (
    <div className="seg dir-seg" role="radiogroup" aria-label="Arrow direction">
      <button
        type="button"
        role="radio"
        aria-checked={!up}
        className={up ? '' : 'on'}
        title={twoWay && up ? locked : 'Points down, from the higher box to the lower one'}
        disabled={twoWay && up}
        onClick={() => onChange(false)}
      >
        ↓ {words[0]}
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={up}
        className={up ? 'on' : ''}
        title={twoWay && !up ? locked : 'Points up, from the lower box to the higher one'}
        disabled={twoWay && !up}
        onClick={() => onChange(true)}
      >
        ↑ {words[1]}
      </button>
    </div>
  );
}

function ArrowGlyph({ color }: { color: string }) {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden>
      <line x1="5" y1="0" x2="5" y2="9" stroke={color} strokeWidth="1.6" />
      <path d="M1 8 L5 14 L9 8 Z" fill={color} />
    </svg>
  );
}

/** <input type=color> only takes #rrggbb; turn #rgb and names into that. */
export function toHex6(c: string | undefined, fallback = '#000000'): string {
  if (!c) return fallback;
  const s = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map((ch) => ch + ch).join('');
  if (typeof document !== 'undefined') {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#010203';
      ctx.fillStyle = s;
      const v = String(ctx.fillStyle);
      if (/^#[0-9a-f]{6}$/.test(v) && !(v === '#010203' && s !== '#010203')) return v;
    }
  }
  return fallback;
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="color-field" title={label}>
      <span className="color-swatch" style={{ background: value }} />
      <span className="color-label">{label}</span>
      <input type="color" value={toHex6(value)} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/**
 * A small list button that opens the text list as a dropdown (the phone or
 * tablet's own picker on touch screens). Nothing shows while the list is empty.
 */
export function TextPicker({
  items,
  used,
  what,
  onPick,
}: {
  items: string[];
  used: Set<string>;
  /** What is being picked, e.g. "box text" or "label". */
  what: string;
  onPick: (text: string) => void;
}) {
  if (!items.length) return null;
  return (
    <label className="text-picker" title={`Pick the ${what} from your text list`}>
      <Icon name="list" />
      <select
        value=""
        aria-label={`Pick the ${what} from the text list`}
        onChange={(e) => {
          if (e.target.value !== '') onPick(items[Number(e.target.value)]);
        }}
      >
        <option value="">Pick the {what} from your text list…</option>
        {items.map((t, i) => (
          <option key={i} value={i}>
            {used.has(t) ? '✓ ' : ''}
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}

export function boxCaption(box: Box | undefined, max = 32): string {
  if (!box) return '(missing box)';
  const t = box.text.replace(/\s+/g, ' ').trim();
  if (!t) return '(empty box)';
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

export type IconName =
  | 'left'
  | 'right'
  | 'trash'
  | 'plus'
  | 'child'
  | 'undo'
  | 'redo'
  | 'download'
  | 'open'
  | 'new'
  | 'x'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'
  | 'insert-above'
  | 'list'
  | 'check'
  | 'sparkle'
  | 'build'
  | 'lines'
  | 'tag'
  | 'pen'
  | 'more'
  | 'panel'
  | 'key'
  | 'stop'
  | 'copy'
  | 'code'
  | 'chevron';

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'check':
      return <svg {...p}><path d="M3 8.5l3.2 3L13 4.5" /></svg>;
    case 'left':
      return <svg {...p}><path d="M10 3 L5 8 L10 13" /></svg>;
    case 'right':
      return <svg {...p}><path d="M6 3 L11 8 L6 13" /></svg>;
    case 'trash':
      return <svg {...p}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" /></svg>;
    case 'plus':
      return <svg {...p}><path d="M8 3v10M3 8h10" /></svg>;
    case 'child':
      return <svg {...p}><rect x="4" y="1.5" width="8" height="4" rx="1" /><path d="M8 5.5v4" /><path d="M6 8l2 2 2-2" /><rect x="4" y="10.5" width="8" height="4" rx="1" strokeDasharray="2 1.5" /></svg>;
    case 'insert-above':
      return <svg {...p}><path d="M3 3h10" /><path d="M8 13V6" /><path d="M5.5 8.5 8 6l2.5 2.5" /></svg>;
    case 'undo':
      return <svg {...p}><path d="M5.5 3.5 2.5 6.5l3 3" /><path d="M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7" /></svg>;
    case 'redo':
      return <svg {...p}><path d="M10.5 3.5l3 3-3 3" /><path d="M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3" /></svg>;
    case 'download':
      return <svg {...p}><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></svg>;
    case 'open':
      return <svg {...p}><path d="M2 4.5V12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1H8L6.5 3.5H3a1 1 0 0 0-1 1z" /></svg>;
    case 'new':
      return <svg {...p}><path d="M4 1.5h5.5L12.5 4.5V14a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z" /><path d="M8 7v5M5.5 9.5h5" /></svg>;
    case 'x':
      return <svg {...p}><path d="M4 4l8 8M12 4l-8 8" /></svg>;
    case 'zoom-in':
      return <svg {...p}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14M5 7h4M7 5v4" /></svg>;
    case 'zoom-out':
      return <svg {...p}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14M5 7h4" /></svg>;
    case 'list':
      return <svg {...p}><path d="M5.5 4h8M5.5 8h8M5.5 12h8" /><circle cx="2.5" cy="4" r=".6" fill="currentColor" /><circle cx="2.5" cy="8" r=".6" fill="currentColor" /><circle cx="2.5" cy="12" r=".6" fill="currentColor" /></svg>;
    case 'fit':
      return <svg {...p}><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></svg>;
    case 'sparkle':
      return <svg {...p}><path d="M7 1.5l1.3 3.7L12 6.5 8.3 7.8 7 11.5 5.7 7.8 2 6.5l3.7-1.3z" /><path d="M12.5 10.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" /></svg>;
    case 'build':
      return <svg {...p}><rect x="4.5" y="1.5" width="7" height="3.5" rx="1" /><rect x="1.5" y="11" width="5.5" height="3.5" rx="1" /><rect x="9" y="11" width="5.5" height="3.5" rx="1" /><path d="M8 5v3M4.2 11V8h7.6v3" /></svg>;
    case 'lines':
      return <svg {...p}><path d="M2 4h4.5M9.5 4H14M2 8h3M8 8h6M2 12h6M11 12h3" /><path d="M6.5 2.8 7.8 4 6.5 5.2M5 6.8 6.3 8 5 9.2M8 10.8 9.3 12 8 13.2" /></svg>;
    case 'tag':
      return <svg {...p}><path d="M2 2.5h5.5l6.5 6.5-5 5L2.5 7.5z" /><circle cx="5.3" cy="5.5" r="1" /></svg>;
    case 'pen':
      return <svg {...p}><path d="M10.5 2.5l3 3-8 8H2.5v-3z" /><path d="M9 4l3 3" /></svg>;
    case 'more':
      return <svg {...p}><circle cx="3.5" cy="8" r=".9" fill="currentColor" /><circle cx="8" cy="8" r=".9" fill="currentColor" /><circle cx="12.5" cy="8" r=".9" fill="currentColor" /></svg>;
    case 'panel':
      return <svg {...p}><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M6 2.5v11" /></svg>;
    case 'key':
      return <svg {...p}><circle cx="5" cy="10.5" r="3" /><path d="M7.2 8.3 13.5 2M11 4.5l2 2M9.5 6l1.5 1.5" /></svg>;
    case 'stop':
      return <svg {...p}><rect x="4" y="4" width="8" height="8" rx="1" /></svg>;
    case 'copy':
      return <svg {...p}><rect x="5" y="5" width="8.5" height="8.5" rx="1.2" /><path d="M11 5V3.2A.7.7 0 0 0 10.3 2.5H3.2a.7.7 0 0 0-.7.7v7.1a.7.7 0 0 0 .7.7H5" /></svg>;
    case 'code':
      return <svg {...p}><path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4" /></svg>;
    case 'chevron':
      return <svg {...p}><path d="M4 6l4 4 4-4" /></svg>;
  }
}

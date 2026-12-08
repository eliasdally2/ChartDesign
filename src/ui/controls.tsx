import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ARROW_COLORS, type ArrowKind, type Box, type LineDash } from '../model/types';

/** A box, an arrow, or the joined line into a box (by the box's id). */
export type Selection = { type: 'box'; id: string } | { type: 'arrow'; id: string } | { type: 'join'; id: string } | null;

/** An arrow being drawn: the box it starts at (`out`) or ends at (`in`); the next box tapped is its other end. */
export type Linking = { id: string; way: 'out' | 'in' };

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
    { kind: 'default', label: <DownArrow color={ARROW_COLORS.default} />, title: 'Black arrow' },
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

function DownArrow({ color }: { color: string }) {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden>
      <line x1="5" y1="0" x2="5" y2="9" stroke={color} strokeWidth="1.6" />
      <path d="M1 8 L5 14 L9 8 Z" fill={color} />
    </svg>
  );
}

/**
 * An arrow as a small picture: which way it points, its colour, its line, a
 * flat end for one that inhibits and a + or − for its type. "none" is a box
 * with no arrow.
 */
export function ArrowMark({
  dir,
  kind = 'default',
  color = ARROW_COLORS.default,
  dash,
  thick,
  size = 22,
}: {
  dir: 'down' | 'up' | 'left' | 'right' | 'none';
  kind?: ArrowKind;
  color?: string;
  dash?: LineDash;
  thick?: boolean;
  size?: number;
}) {
  if (dir === 'none') {
    return (
      <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden>
        <circle cx="11" cy="11" r="6.5" fill="none" stroke="#9aa3ad" strokeWidth="1.6" strokeDasharray="2.6 2.2" />
        <line x1="6.4" y1="15.6" x2="15.6" y2="6.4" stroke="#9aa3ad" strokeWidth="1.6" />
      </svg>
    );
  }
  const turn = { down: 0, up: 180, left: 90, right: -90 }[dir];
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden>
      <g transform={`rotate(${turn} 11 11)`} stroke={color} fill={color}>
        <line
          x1="11"
          y1="2.5"
          x2="11"
          y2={kind === 'negative' ? 17.5 : 13}
          strokeWidth={thick ? 3.2 : 1.9}
          strokeDasharray={dash === 'dashed' ? '3.4 2.2' : dash === 'dotted' ? '0.1 3.3' : undefined}
          strokeLinecap={dash === 'dotted' ? 'round' : 'butt'}
        />
        {kind === 'negative' ? (
          <line x1="5.5" y1="18.6" x2="16.5" y2="18.6" strokeWidth="2.6" strokeLinecap="round" />
        ) : (
          <path d="M6.5 12.5 L11 19.5 L15.5 12.5 Z" stroke="none" />
        )}
      </g>
      {kind !== 'default' && (
        <path d={kind === 'positive' ? 'M15.6 4.2h5M18.1 1.7v5' : 'M15.6 4.2h5'} stroke={color} strokeWidth="1.7" strokeLinecap="round" fill="none" />
      )}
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
  | 'notes'
  | 'stop'
  | 'copy'
  | 'code'
  | 'chevron'
  | 'outdent'
  | 'indent'
  | 'up'
  | 'down'
  | 'link'
  | 'look'
  | 'box-left'
  | 'box-right'
  | 'picture';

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
    case 'notes':
      return <svg {...p}><path d="M3.5 1.5h6.2L12.5 4.3v10.2h-9z" /><path d="M9.5 1.5v3h3M5.5 7.5h5M5.5 10h5M5.5 12.3h3" /></svg>;
    case 'stop':
      return <svg {...p}><rect x="4" y="4" width="8" height="8" rx="1" /></svg>;
    case 'copy':
      return <svg {...p}><rect x="5" y="5" width="8.5" height="8.5" rx="1.2" /><path d="M11 5V3.2A.7.7 0 0 0 10.3 2.5H3.2a.7.7 0 0 0-.7.7v7.1a.7.7 0 0 0 .7.7H5" /></svg>;
    case 'code':
      return <svg {...p}><path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4" /></svg>;
    case 'chevron':
      return <svg {...p}><path d="M4 6l4 4 4-4" /></svg>;
    case 'outdent':
      return <svg {...p}><path d="M2 3h12M8 6.5h6M8 9.5h6M2 13h12M5.5 5.8 3 8l2.5 2.2" /></svg>;
    case 'indent':
      return <svg {...p}><path d="M2 3h12M8 6.5h6M8 9.5h6M2 13h12M3 5.8 5.5 8 3 10.2" /></svg>;
    case 'up':
      return <svg {...p}><path d="M8 13V3M4 7l4-4 4 4" /></svg>;
    case 'down':
      return <svg {...p}><path d="M8 3v10M4 9l4 4 4-4" /></svg>;
    case 'link':
      return <svg {...p}><rect x="1.5" y="9.5" width="5" height="4" rx="1" /><rect x="9.5" y="2.5" width="5" height="4" rx="1" /><path d="M4 9.5V7.5a3 3 0 0 1 3-3h2.5" /><path d="M8 2.8 9.7 4.5 8 6.2" /></svg>;
    case 'look':
      return <svg {...p}><path d="M2.5 4.5h5.5M12.5 4.5h1M2.5 11.5h1M8 11.5h5.5" /><circle cx="10.2" cy="4.5" r="1.8" /><circle cx="5.8" cy="11.5" r="1.8" /></svg>;
    case 'box-left':
      // The box that is there, filled; the new one on its left, dashed, with a plus.
      return <svg {...p}><rect x="9.5" y="4.5" width="5.5" height="7" rx="1" fill="currentColor" fillOpacity="0.22" /><rect x="1" y="4.5" width="5.5" height="7" rx="1" strokeDasharray="2 1.4" /><path d="M3.75 6.6v2.8M2.35 8h2.8" /><path d="M9.5 8H6.5" /></svg>;
    case 'box-right':
      return <svg {...p}><rect x="1" y="4.5" width="5.5" height="7" rx="1" fill="currentColor" fillOpacity="0.22" /><rect x="9.5" y="4.5" width="5.5" height="7" rx="1" strokeDasharray="2 1.4" /><path d="M12.25 6.6v2.8M10.85 8h2.8" /><path d="M6.5 8h3" /></svg>;
    case 'picture':
      return <svg {...p}><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><circle cx="5.2" cy="6" r="1.2" /><path d="M2 12l3.6-3.4 2.4 2.2 2.6-3 3.4 3.8" /></svg>;
  }
}

/** A menu or popover that closes on a tap outside it and on Escape. */
export function usePopup() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, ref };
}

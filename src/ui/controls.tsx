import type { ReactNode } from 'react';
import { ARROW_COLORS, type ArrowKind, type Box } from '../model/types';

export type Selection = { type: 'box'; id: string } | { type: 'arrow'; id: string } | null;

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
    { kind: 'negative', label: <span style={{ color: ARROW_COLORS.negative }}>⊖</span>, title: 'Red arrow with ⊖' },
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
 * Down or up. An arrow that skips rows (a feedback loop) can only point up.
 * `words` name the two ways as seen from where the switch sits.
 */
export function DirectionPicker({
  up,
  canPointDown,
  onChange,
  words = ['Down', 'Up'],
}: {
  up: boolean;
  canPointDown: boolean;
  onChange: (up: boolean) => void;
  words?: [string, string];
}) {
  return (
    <div className="seg dir-seg" role="radiogroup" aria-label="Arrow direction">
      <button
        type="button"
        role="radio"
        aria-checked={!up}
        className={up ? '' : 'on'}
        disabled={!canPointDown}
        title={canPointDown ? 'Points down, from the higher box to the lower one' : 'An arrow that skips rows can only point up'}
        onClick={() => onChange(false)}
      >
        ↓ {words[0]}
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={up}
        className={up ? 'on' : ''}
        title="Points up, from the lower box to the higher one"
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

export function Icon({ name }: { name: 'left' | 'right' | 'trash' | 'plus' | 'child' | 'undo' | 'redo' | 'download' | 'open' | 'new' | 'x' | 'zoom-in' | 'zoom-out' | 'fit' | 'insert-above' | 'list' }) {
  const p = {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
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
  }
}

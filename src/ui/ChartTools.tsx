/**
 * Controls laid over the chart, in HTML on top of the SVG (as the box editor
 * is): the + buttons round a selected box, the + on a selected arrow, and the
 * field for typing an arrow's label where it is drawn. Positions are the
 * layout's, times the chart's scale.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { LaidArrow, LaidBox, Pt } from '../layout/layout';
import { canAddAbove, canAddBeside } from '../model/outline';
import type { Chart } from '../model/types';
import { CapsHint, useCapsField } from './CapsHint';
import { Icon } from './controls';

/** Size of a button laid over the chart, and its gap from what it belongs to. */
const SIZE = 44;
const GAP = 6;

export type PlusWhere = 'below' | 'left' | 'right' | 'above';

const PLUS_LABEL: Record<PlusWhere, string> = {
  below: 'Add a box below',
  left: 'Add a box on the left',
  right: 'Add a box on the right',
  above: 'Add a box above',
};

/** The + buttons round a selected box: below it, on its two sides, and above it; each where a box can go. */
export function PlusButtons({ box, scale: k, chart, onAdd }: { box: LaidBox; scale: number; chart: Chart; onAdd: (where: PlusWhere) => void }) {
  const offer = useMemo(
    () => ({ below: true, left: canAddBeside(chart, box.id, 'left'), right: canAddBeside(chart, box.id, 'right'), above: canAddAbove(chart, box.id) }),
    [chart, box.id],
  );
  const cx = box.cx * k;
  const cy = (box.y + box.height / 2) * k;
  const at: Record<PlusWhere, { left: number; top: number }> = {
    below: { left: cx - SIZE / 2, top: (box.y + box.height) * k + GAP },
    above: { left: cx - SIZE / 2, top: box.y * k - GAP - SIZE },
    left: { left: box.x * k - GAP - SIZE, top: cy - SIZE / 2 },
    right: { left: (box.x + box.width) * k + GAP, top: cy - SIZE / 2 },
  };
  return (
    <>
      {(Object.keys(PLUS_LABEL) as PlusWhere[])
        .filter((w) => offer[w])
        .map((w) => (
          <button key={w} type="button" className="plus-btn" data-where={w} aria-label={PLUS_LABEL[w]} title={PLUS_LABEL[w]} style={at[w]} onClick={() => onAdd(w)}>
            <Icon name="plus" size={22} />
          </button>
        ))}
    </>
  );
}

/** The middle of the longest stretch of a line, and whether that stretch runs across rather than down. */
export function lineMiddle(points: Pt[]): { x: number; y: number; across: boolean } {
  let best = { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0, across: false };
  let len = -1;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > len) {
      len = l;
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, across: Math.abs(b.x - a.x) > Math.abs(b.y - a.y) };
    }
  }
  return best;
}

/** The + on a selected arrow, at the middle of its longest stretch; off the line, away from the label, if it would cover it. */
export function StepButton({ arrow, scale: k, onAdd }: { arrow: LaidArrow; scale: number; onAdd: () => void }) {
  const mid = lineMiddle(arrow.points);
  let left = mid.x * k - SIZE / 2;
  let top = mid.y * k - SIZE / 2;
  const lb = arrow.label;
  if (lb) {
    const [lx, ly, lw, lh] = [lb.x * k, lb.y * k, lb.width * k, lb.height * k];
    const covers = left < lx + lw && left + SIZE > lx && top < ly + lh && top + SIZE > ly;
    if (covers && !mid.across) left = lb.side === 'right' ? Math.min(left, lx - GAP - SIZE) : Math.max(left, lx + lw + GAP);
    else if (covers) top = ly + lh / 2 > mid.y * k ? Math.min(top, ly - GAP - SIZE) : Math.max(top, ly + lh + GAP);
  }
  return (
    <button type="button" className="plus-btn step" aria-label="Add a box on this arrow" title="Add a box on this arrow" style={{ left, top }} onClick={onAdd}>
      <Icon name="plus" size={22} />
    </button>
  );
}

/**
 * The field for an arrow's label, over the label, or at the middle of the
 * arrow when it has none. Enter, Escape or leaving it finishes.
 */
export function LabelEditor({
  arrow,
  text,
  scale: k,
  onChange,
  onKeep,
  onDone,
}: {
  arrow: LaidArrow;
  text: string;
  scale: number;
  onChange: (t: string) => void;
  onKeep: (t: string) => void;
  onDone: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const caps = useCapsField(text, ref);
  // Focus while still inside the tap that opened it, so the iPad shows its keyboard.
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  // Leaving it finishes a moment later, so a tap on "Don't capitalize this" still lands.
  const closing = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closing.current), []);
  const lb = arrow.label;
  const mid = lineMiddle(arrow.points);
  const width = Math.max(160, (lb?.width ?? 0) * k + 24);
  const height = Math.max(40, (lb?.height ?? 0) * k + 8);
  const left = lb ? lb.x * k - 6 : mid.x * k - width / 2;
  const top = lb ? lb.y * k - 4 : mid.y * k - height / 2;
  return (
    <>
      <input
        ref={ref}
        className="label-editor"
        value={text}
        aria-label="Arrow label"
        spellCheck
        style={{ left, top, width, height, fontSize: Math.max(16, (lb?.fontSize ?? 13) * k) }}
        onChange={(e) => {
          caps.onTyped(e.currentTarget);
          onChange(e.target.value);
        }}
        onFocus={() => {
          caps.onFocus();
          window.clearTimeout(closing.current);
        }}
        onBlur={() => {
          caps.onBlur();
          window.clearTimeout(closing.current);
          closing.current = window.setTimeout(onDone, 250);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            window.clearTimeout(closing.current);
            onDone();
          }
        }}
      />
      <CapsHint
        typed={caps.typed}
        shown={text}
        onKeep={() => {
          window.clearTimeout(closing.current);
          onKeep(text);
          caps.forget();
          ref.current?.focus();
        }}
        className="floating"
        style={{ left: left + width / 2, top: top - 6 }}
      />
    </>
  );
}

/**
 * Controls laid over the chart, in HTML on top of the SVG (as the box editor
 * is): the + buttons round a selected box, the + on a selected arrow, and the
 * field for typing an arrow's label where it is drawn. Positions are the
 * layout's, times the chart's scale.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LaidArrow, LaidBox, Layout, Pt } from '../layout/layout';
import { boxKey } from '../model/nl';
import { setKeepCase } from '../model/capitals';
import { addSideBox, findBox, isSideBox, removeArrow, removeBox, setBoxCategory, updateArrow } from '../model/ops';
import { canAddAbove, canAddBeside, canIndent, canOutdent, indentItem, outdentItem, outline, removeItem, setOwnArrow } from '../model/outline';
import { ARROW_PALETTE, arrowColor, type ArrowKind, type Chart } from '../model/types';
import { CapsHint, useCapsField } from './CapsHint';
import { Icon, type IconName, type Selection } from './controls';
import type { Apply } from './history';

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

const KINDS: { kind: ArrowKind; label: string; glyph: string }[] = [
  { kind: 'default', label: 'Plain', glyph: '↓' },
  { kind: 'positive', label: 'Stimulates', glyph: '⊕' },
  { kind: 'negative', label: 'Inhibits', glyph: '⊖' },
];

/** One button of the toolbar: an icon or a glyph, its name for touch and screen readers, and pressed where it is a switch. */
function Tool(p: { label: string; icon?: IconName; pressed?: boolean; disabled?: boolean; className?: string; onClick: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      className={`sel-tool${p.pressed ? ' on' : ''}${p.className ? ` ${p.className}` : ''}`}
      aria-label={p.label}
      title={p.label}
      aria-pressed={p.pressed}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      {p.children ?? (p.icon && <Icon name={p.icon} size={18} />)}
    </button>
  );
}

const Sep = () => <span className="sel-sep" aria-hidden="true" />;

/** A list of colours to pick one from, under the toolbar. */
function ColourMenu({ label, options, value, onPick }: { label: string; options: { key: string; name: string; color?: string }[]; value: string; onPick: (key: string) => void }) {
  return (
    <div className="sel-menu" role="menu" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" role="menuitemradio" aria-checked={o.key === value} onClick={() => onPick(o.key)}>
          <span className={`swatch${o.color ? '' : ' none'}`} style={o.color ? { background: o.color } : undefined} />
          {o.name}
        </button>
      ))}
    </div>
  );
}

/**
 * The toolbar by the selected box or arrow, with what is done to it most:
 * above it (over its + above), or below it where there is no room above in
 * the part of the chart in view, and never over it.
 */
export function SelectionBar({
  chart,
  layout,
  selection,
  scale: k,
  apply,
  select,
  onEditText,
  onEditLabel,
  onMore,
}: {
  chart: Chart;
  layout: Layout;
  selection: Selection;
  scale: number;
  apply: Apply;
  select: (s: Selection) => void;
  onEditText: (boxId: string) => void;
  onEditLabel: (arrowId: string) => void;
  onMore: (boxId: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<'category' | 'colour' | null>(null);
  const selKey = selection ? `${selection.type}:${selection.id}` : '';
  useEffect(() => setMenu(null), [selKey]);
  const items = useMemo(() => outline(chart), [chart]);

  const laidBox = selection?.type === 'box' ? layout.boxes.find((b) => b.id === selection.id) : undefined;
  const laidArrow = selection?.type === 'arrow' ? layout.arrows.find((a) => a.id === selection.id) : undefined;
  // What it must not cover, in the layout's units, and the room the + buttons take above and below it.
  let rect: { x: number; y: number; w: number; h: number } | undefined;
  let plusAbove = false;
  let plusBelow = false;
  if (laidBox) {
    rect = { x: laidBox.x, y: laidBox.y, w: laidBox.width, h: laidBox.height };
    plusBelow = laidBox.row >= 0;
    plusAbove = plusBelow && canAddAbove(chart, laidBox.id);
  } else if (laidArrow) {
    const xs = laidArrow.points.map((p) => p.x);
    const ys = laidArrow.points.map((p) => p.y);
    const lb = laidArrow.label;
    if (lb) xs.push(lb.x, lb.x + lb.width), ys.push(lb.y, lb.y + lb.height);
    rect = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  useLayoutEffect(() => {
    const el = ref.current;
    const holder = el?.parentElement;
    const scroller = el?.closest('.canvas-scroll');
    if (!el || !holder || !scroller || !rect) return;
    const view = scroller.getBoundingClientRect();
    const h = holder.getBoundingClientRect();
    const [vx0, vx1, vy0] = [view.left - h.left, view.right - h.left, view.top - h.top];
    // As wide as the part of the chart in view at most: past that it goes on in a second row.
    el.style.maxWidth = `${Math.max(SIZE + 8, vx1 - vx0 - 16)}px`;
    const [bw, bh] = [el.offsetWidth, el.offsetHeight];
    const above = rect.y * k - (plusAbove ? GAP + SIZE : 0) - GAP - bh;
    const below = (rect.y + rect.h) * k + (plusBelow ? GAP + SIZE : 0) + GAP;
    const left = Math.max(vx0 + 8, Math.min((rect.x + rect.w / 2) * k - bw / 2, vx1 - 8 - bw));
    el.style.left = `${left}px`;
    el.style.top = `${above >= vy0 + 4 ? above : below}px`;
  });
  if (!rect || !selection) return null;

  const done = (fn: (c: Chart) => Chart) => {
    setMenu(null);
    apply(fn);
  };
  let tools: ReactNode;
  if (laidBox) {
    const id = laidBox.id;
    const box = findBox(chart, id);
    const side = isSideBox(chart, id);
    const it = items.find((x) => x.box.id === id);
    const own = it?.arrow;
    const kept = !!box && !!chart.keepCase?.includes(boxKey(box.text));
    const cat = chart.categories?.find((c) => c.id === box?.category);
    tools = (
      <>
        <Tool label="Edit text" icon="pen" onClick={() => onEditText(id)} />
        {!side && (
          <>
            <Sep />
            {KINDS.map((t) => (
              <Tool
                key={t.kind}
                label={t.label}
                className={`kind ${t.kind}`}
                pressed={!!own && !own.hidden && own.kind === t.kind}
                disabled={!it?.parent}
                onClick={() => done((c) => setOwnArrow(c, id, { kind: t.kind }))}
              >
                {t.glyph}
              </Tool>
            ))}
            <Sep />
            <Tool label="Category colour" pressed={menu === 'category'} onClick={() => setMenu(menu === 'category' ? null : 'category')}>
              <span className={`swatch${cat ? '' : ' none'}`} style={cat ? { background: cat.color } : undefined} />
            </Tool>
            <Tool
              label="Note box"
              icon="notes"
              disabled={!own || !!own.side || !!own.hidden}
              onClick={() => {
                if (!own) return;
                const res = addSideBox(chart, own.id, '');
                if (!res.boxId) return;
                done(() => res.chart);
                select({ type: 'box', id: res.boxId });
                onEditText(res.boxId);
              }}
            />
            <Sep />
            <Tool label="Move out" icon="outdent" disabled={!canOutdent(chart, id)} onClick={() => done((c) => outdentItem(c, id))} />
            <Tool label="Move in" icon="indent" disabled={!canIndent(chart, id)} onClick={() => done((c) => indentItem(c, id))} />
          </>
        )}
        <Sep />
        <Tool label="Keep as typed" pressed={kept} disabled={!box?.text.trim()} onClick={() => box && done((c) => setKeepCase(c, box.text, !kept))}>
          <span className="sel-glyph">Aa</span>
        </Tool>
        <Tool
          label="Delete"
          icon="trash"
          className="danger"
          onClick={() => {
            done((c) => (isSideBox(c, id) ? removeBox(c, id) : removeItem(c, id)));
            select(null);
          }}
        />
        <Tool label="All settings" icon="more" onClick={() => onMore(id)} />
        {menu === 'category' && (
          <ColourMenu
            label="Category colour"
            options={[...(chart.categories ?? []).map((c) => ({ key: c.id, name: c.name.trim() || 'Unnamed category', color: c.color })), { key: '', name: 'None' }]}
            value={cat?.id ?? ''}
            onPick={(to) => done((c) => setBoxCategory(setBoxCategory(c, id, null), id, to || null))}
          />
        )}
      </>
    );
  } else {
    const id = selection.id;
    const a = chart.arrows.find((x) => x.id === id);
    if (!a) return null;
    const owner = items.find((x) => x.arrow?.id === id);
    // An item's own arrow turns as the list turns it; a sideways one points left or right.
    const dirs: { label: string; icon: IconName; on: boolean; dir: 'up' | 'down' }[] = a.side
      ? [
          { label: 'Points left', icon: 'left', on: (a.side === 'right') === !!a.up, dir: a.side === 'left' ? 'down' : 'up' },
          { label: 'Points right', icon: 'right', on: (a.side === 'right') !== !!a.up, dir: a.side === 'left' ? 'up' : 'down' },
        ]
      : [
          { label: 'Points down', icon: 'down', on: !a.up, dir: 'down' },
          { label: 'Points up', icon: 'up', on: !!a.up, dir: 'up' },
        ];
    const turn = (dir: 'up' | 'down') => done((c) => (owner ? setOwnArrow(c, owner.box.id, { dir }) : updateArrow(c, id, { up: dir === 'up' })));
    tools = (
      <>
        {KINDS.map((t) => (
          <Tool key={t.kind} label={t.label} className={`kind ${t.kind}`} pressed={a.kind === t.kind} onClick={() => done((c) => updateArrow(c, id, { kind: t.kind }))}>
            {t.glyph}
          </Tool>
        ))}
        <Sep />
        <Tool label="Label" icon="tag" disabled={!!a.side} onClick={() => onEditLabel(id)} />
        <Tool label="Colour" pressed={menu === 'colour'} onClick={() => setMenu(menu === 'colour' ? null : 'colour')}>
          <span className="swatch" style={{ background: arrowColor(a) }} />
        </Tool>
        <Tool label="Solid line" pressed={!a.line?.dash} onClick={() => done((c) => updateArrow(c, id, { line: { ...a.line, dash: undefined } }))}>
          <span className="sel-line" />
        </Tool>
        <Tool label="Dashed line" pressed={a.line?.dash === 'dashed'} onClick={() => done((c) => updateArrow(c, id, { line: { ...a.line, dash: 'dashed' } }))}>
          <span className="sel-line dashed" />
        </Tool>
        <Sep />
        {dirs.map((d) => (
          <Tool key={d.label} label={d.label} icon={d.icon} pressed={d.on} onClick={() => turn(d.dir)} />
        ))}
        <Sep />
        <Tool
          label="Delete"
          icon="trash"
          className="danger"
          onClick={() => {
            done((c) => removeArrow(c, id));
            select(null);
          }}
        />
        {menu === 'colour' && (
          <ColourMenu
            label="Colour"
            options={ARROW_PALETTE.map((p) => ({ key: p.color, ...p }))}
            value={arrowColor(a)}
            onPick={(color) => done((c) => updateArrow(c, id, { color }))}
          />
        )}
      </>
    );
  }
  return (
    <div ref={ref} className="sel-bar" role="toolbar" aria-label={laidBox ? 'Box tools' : 'Arrow tools'} onKeyDown={(e) => e.key === 'Escape' && setMenu(null)}>
      {tools}
    </div>
  );
}

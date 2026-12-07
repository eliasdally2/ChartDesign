/**
 * Turns a layout into drawing primitives. The live preview (React) and every
 * export (SVG, PNG, PDF, Markdown) draw from the same primitives, so what you
 * see is exactly what you download.
 */
import { headSize, type LaidLabel, type Layout } from '../layout/layout';
import { baselineOffset, FONT_STACK } from '../layout/text';

export type Attrs = Record<string, string | number>;

export interface Prim {
  tag: 'rect' | 'line' | 'path' | 'circle' | 'text';
  attrs: Attrs;
  text?: string;
}

export interface SceneGroup {
  key: string;
  /**
   * What a tap selects: a box, an arrow, or the joined line into a box (by the
   * box's id); or the flow chart beside an arrow (by the arrow's id), with the
   * id of its own box or arrow that was tapped.
   */
  ref?: { type: 'box' | 'arrow' | 'join'; id: string } | { type: 'beside'; id: string; part?: string };
  /** Drawn beneath the chart's lines: the frame of a flow chart beside an arrow. */
  under?: true;
  prims: Prim[];
}

/** The frame around a flow chart beside an arrow. */
export const FRAME_LOOK = { fill: '#f6f8fa', stroke: '#8c959f', dash: '5 3', radius: 10 };

export interface Scene {
  width: number;
  height: number;
  groups: SceneGroup[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function buildScene(layout: Layout, fontFamily = FONT_STACK): Scene {
  const groups: SceneGroup[] = [];

  for (const sc of layout.sideCharts) {
    const f = sc.frame;
    groups.push({
      key: `frame-${sc.arrowId}`,
      ref: { type: 'beside', id: sc.arrowId },
      under: true,
      prims: [
        {
          tag: 'rect',
          attrs: {
            x: r2(f.x),
            y: r2(f.y),
            width: r2(f.width),
            height: r2(f.height),
            rx: FRAME_LOOK.radius,
            ry: FRAME_LOOK.radius,
            fill: FRAME_LOOK.fill,
            stroke: FRAME_LOOK.stroke,
            'stroke-width': 1,
            'stroke-dasharray': FRAME_LOOK.dash,
          },
        },
      ],
    });
  }

  // Lines first, then arrowheads, so heads sit on top.
  const lines: Prim[] = layout.segments.map((s) => {
    const w = s.width ?? layout.stroke;
    const attrs: Attrs = {
      x1: r2(s.x1),
      y1: r2(s.y1),
      x2: r2(s.x2),
      y2: r2(s.y2),
      stroke: s.color,
      'stroke-width': w,
      'stroke-linecap': 'square',
    };
    if (s.dash === 'dashed') {
      attrs['stroke-dasharray'] = `${r2(4 * w)} ${r2(2.6 * w)}`;
      attrs['stroke-linecap'] = 'butt';
    } else if (s.dash === 'dotted') {
      attrs['stroke-dasharray'] = `0.01 ${r2(2.4 * w)}`;
      attrs['stroke-linecap'] = 'round';
    }
    return { tag: 'line', attrs };
  });
  for (const h of layout.heads) {
    const { len, half, stroke } = headSize(h.shape, h.width);
    // Unit vector the way the end points, and across it.
    const [dx, dy] = { down: [0, 1], up: [0, -1], right: [1, 0], left: [-1, 0] }[h.dir];
    const [ax, ay] = [dy, dx];
    if (h.shape === 'bar') {
      // A flat bar across the line, just short of the box: ⊣
      const cx = h.x - dx * len;
      const cy = h.y - dy * len;
      lines.push({
        tag: 'line',
        attrs: {
          x1: r2(cx - ax * half),
          y1: r2(cy - ay * half),
          x2: r2(cx + ax * half),
          y2: r2(cy + ay * half),
          stroke: h.color,
          'stroke-width': r2(stroke),
          'stroke-linecap': 'butt',
        },
      });
      continue;
    }
    const bx = h.x - dx * len;
    const by = h.y - dy * len;
    const p1 = `${r2(bx - ax * half)} ${r2(by - ay * half)}`;
    const p2 = `${r2(bx + ax * half)} ${r2(by + ay * half)}`;
    lines.push({
      tag: 'path',
      attrs: {
        d: `M ${p1} L ${r2(h.x)} ${r2(h.y)} L ${p2} Z`,
        fill: h.color,
        stroke: h.color,
        'stroke-width': stroke,
        'stroke-linejoin': 'miter',
      },
    });
  }
  groups.push({ key: 'lines', prims: lines });

  const labelPrims = (lb: LaidLabel): Prim[] => {
    const prims: Prim[] = [];
    if (lb.symbol) {
      const { cx, cy, r } = lb.symbol;
      const arm = r - 3;
      prims.push({
        tag: 'circle',
        attrs: { cx: r2(cx), cy: r2(cy), r, fill: '#ffffff', stroke: lb.color, 'stroke-width': 1.4 },
      });
      prims.push({
        tag: 'line',
        attrs: { x1: r2(cx - arm), y1: r2(cy), x2: r2(cx + arm), y2: r2(cy), stroke: lb.color, 'stroke-width': 1.6 },
      });
      if (lb.symbol.kind === 'positive') {
        prims.push({
          tag: 'line',
          attrs: { x1: r2(cx), y1: r2(cy - arm), x2: r2(cx), y2: r2(cy + arm), stroke: lb.color, 'stroke-width': 1.6 },
        });
      }
    }
    lb.lines.forEach((line, i) => {
      prims.push({
        tag: 'text',
        attrs: {
          x: r2(lb.textX),
          y: r2(lb.textTop + i * lb.lineHeight + baselineOffset(lb.fontSize)),
          'font-family': fontFamily,
          'font-size': lb.fontSize,
          fill: lb.color,
          'text-anchor': lb.textAnchor,
        },
        text: line,
      });
    });
    return prims;
  };
  for (const a of layout.arrows) {
    if (a.label) groups.push({ key: `label-${a.id}`, ref: { type: 'arrow', id: a.id }, prims: labelPrims(a.label) });
  }
  for (const j of layout.joins) {
    if (j.label) groups.push({ key: `join-${j.boxId}`, ref: { type: 'join', id: j.boxId }, prims: labelPrims(j.label) });
  }

  if (layout.legend) {
    const lg = layout.legend;
    const prims: Prim[] = [];
    for (const it of lg.items) {
      prims.push({
        tag: 'rect',
        attrs: { x: r2(it.x), y: r2(it.y), width: it.size, height: it.size, rx: 3, ry: 3, fill: it.color, stroke: lg.stroke, 'stroke-width': 1 },
      });
      prims.push({
        tag: 'text',
        attrs: {
          x: r2(it.textX),
          y: r2(it.textTop + baselineOffset(lg.fontSize)),
          'font-family': fontFamily,
          'font-size': lg.fontSize,
          fill: '#333333',
        },
        text: it.name,
      });
    }
    groups.push({ key: 'legend', prims });
  }

  for (const b of layout.boxes) {
    const s = b.style;
    const prims: Prim[] = [
      {
        tag: 'rect',
        attrs: {
          x: r2(b.x),
          y: r2(b.y),
          width: r2(b.width),
          height: r2(b.height),
          rx: s.shape === 'rounded' ? 8 : 0,
          ry: s.shape === 'rounded' ? 8 : 0,
          fill: s.fill,
          stroke: s.stroke,
          'stroke-width': s.strokeWidth,
        },
      },
    ];
    b.lines.forEach((line, i) => {
      if (!line) return;
      const attrs: Attrs = {
        x: r2(b.cx),
        y: r2(b.textTop + i * b.lineHeight + baselineOffset(s.fontSize)),
        'font-family': fontFamily,
        'font-size': s.fontSize,
        fill: s.textColor,
        'text-anchor': 'middle',
      };
      if (s.bold) attrs['font-weight'] = 'bold';
      if (s.italic) attrs['font-style'] = 'italic';
      prims.push({ tag: 'text', attrs, text: line });
    });
    groups.push({ key: `box-${b.id}`, ref: { type: 'box', id: b.id }, prims });
  }

  // Each flow chart beside an arrow, drawn as a chart of its own inside its frame.
  for (const sc of layout.sideCharts) {
    for (const g of buildScene(sc.layout, fontFamily).groups) {
      const part = g.ref && g.ref.type !== 'beside' ? g.ref.id : undefined;
      groups.push({ key: `beside-${sc.arrowId}-${g.key}`, ref: { type: 'beside', id: sc.arrowId, ...(part ? { part } : {}) }, prims: g.prims });
    }
  }

  return { width: layout.width, height: layout.height, groups };
}

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

export interface SvgOptions {
  /** Background colour, or null for transparent. */
  background?: string | null;
  /** Extra CSS placed in a <style> element (e.g. embedded @font-face rules). */
  css?: string;
  title?: string;
}

export function sceneToSvg(scene: Scene, opts: SvgOptions = {}): string {
  const { width, height } = scene;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
  );
  if (opts.title) out.push(`<title>${escapeXml(opts.title)}</title>`);
  if (opts.css) out.push(`<style>${opts.css}</style>`);
  if (opts.background !== null) {
    out.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${opts.background ?? '#ffffff'}"/>`);
  }
  for (const g of scene.groups) {
    out.push('<g>');
    for (const p of g.prims) {
      const attrs = Object.entries(p.attrs)
        .map(([k, v]) => `${k}="${escapeXml(String(v))}"`)
        .join(' ');
      if (p.tag === 'text') out.push(`<text ${attrs}>${escapeXml(p.text ?? '')}</text>`);
      else out.push(`<${p.tag} ${attrs}/>`);
    }
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}

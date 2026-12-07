/**
 * A flow chart beside an arrow: a small chart of its own, drawn in a frame
 * beside the arrow's label with a short arrow pointing at the label. Its boxes
 * can point into boxes or arrows of the main chart. It is edited as a chart
 * of its own (a view with the main chart's settings and colours) and written
 * back into its arrow.
 */
import type { ArrowKind, Chart, SideChart, SideLink } from './types';

const PREFIX = 's:';

/** The id a box of an arrow's flow chart has on the drawing, apart from the main chart's boxes. */
export const subId = (arrowId: string, id: string) => `${PREFIX}${arrowId}:${id}`;

/** The arrow and the box (or arrow) of its flow chart that a drawing id names; null for the main chart's own. */
export function parseSubId(id: string): { arrowId: string; id: string } | null {
  if (!id.startsWith(PREFIX)) return null;
  const cut = id.lastIndexOf(':');
  if (cut <= PREFIX.length) return null;
  return { arrowId: id.slice(PREFIX.length, cut), id: id.slice(cut + 1) };
}

const arrowWith = (chart: Chart, arrowId: string) => chart.arrows.find((a) => a.id === arrowId);

const setSideChart = (chart: Chart, arrowId: string, sc: SideChart | undefined): Chart => ({
  ...chart,
  arrows: chart.arrows.map((a) => {
    if (a.id !== arrowId) return a;
    const { sideChart: _old, ...rest } = a;
    return sc ? { ...rest, sideChart: sc } : rest;
  }),
});

/** Gives an arrow a flow chart beside it, with one empty box to type in. Not for a sideways arrow. */
export function addSideChart(chart: Chart, arrowId: string): { chart: Chart; boxId: string } {
  const a = arrowWith(chart, arrowId);
  if (!a || a.side || a.sideChart) return { chart, boxId: '' };
  const boxId = 'n1';
  return { chart: setSideChart(chart, arrowId, { rows: [{ id: 'r1', boxes: [{ id: boxId, text: '', style: {} }] }], arrows: [] }), boxId };
}

export const removeSideChart = (chart: Chart, arrowId: string): Chart =>
  arrowWith(chart, arrowId)?.sideChart ? setSideChart(chart, arrowId, undefined) : chart;

/** An arrow's flow chart as a chart of its own, to edit with the main chart's settings and colours; null when it has none. */
export function sideChartView(chart: Chart, arrowId: string): Chart | null {
  const sc = arrowWith(chart, arrowId)?.sideChart;
  if (!sc) return null;
  return {
    version: 1,
    name: chart.name,
    rows: sc.rows,
    arrows: sc.arrows,
    settings: chart.settings,
    ...(sc.sideBoxes ? { sideBoxes: sc.sideBoxes } : {}),
    ...(chart.categories ? { categories: chart.categories } : {}),
    ...(chart.terms ? { terms: chart.terms } : {}),
  };
}

/** Writes an edited view back into its arrow; its arrows get no flow charts of their own. */
export function withSideChartView(chart: Chart, arrowId: string, view: Chart): Chart {
  const sc = arrowWith(chart, arrowId)?.sideChart;
  if (!sc) return chart;
  const arrows = view.arrows.map((a) => {
    if (!a.sideChart) return a;
    const { sideChart: _nested, ...rest } = a;
    return rest;
  });
  // Arrows into the main chart from a box taken out go with it.
  const boxes = new Set(view.rows.flatMap((r) => r.boxes.map((b) => b.id)));
  const links = (sc.links ?? []).filter((l) => boxes.has(l.from));
  return setSideChart(chart, arrowId, {
    rows: view.rows,
    arrows,
    ...(view.sideBoxes?.length ? { sideBoxes: view.sideBoxes } : {}),
    ...(links.length ? { links } : {}),
  });
}

/** Adds an arrow from a box of the flow chart into a box (or arrow) of the main chart; the chart as it was when either is missing. */
export function addSideLink(chart: Chart, arrowId: string, link: { from: string; to: string; toArrow?: boolean; kind: ArrowKind }): Chart {
  const sc = arrowWith(chart, arrowId)?.sideChart;
  if (!sc || !sc.rows.some((r) => r.boxes.some((b) => b.id === link.from))) return chart;
  const there = link.toArrow ? chart.arrows.some((a) => a.id === link.to) : chart.rows.some((r) => r.boxes.some((b) => b.id === link.to));
  if (!there) return chart;
  const links = sc.links ?? [];
  if (links.some((l) => l.from === link.from && l.to === link.to && !!l.toArrow === !!link.toArrow)) return chart;
  let n = links.length + 1;
  while (links.some((l) => l.id === `k${n}`)) n++;
  const made: SideLink = { id: `k${n}`, from: link.from, to: link.to, ...(link.toArrow ? { toArrow: true as const } : {}), kind: link.kind };
  return setSideChart(chart, arrowId, { ...sc, links: [...links, made] });
}

export function removeSideLink(chart: Chart, arrowId: string, linkId: string): Chart {
  const sc = arrowWith(chart, arrowId)?.sideChart;
  if (!sc?.links?.some((l) => l.id === linkId)) return chart;
  const links = sc.links.filter((l) => l.id !== linkId);
  const { links: _old, ...rest } = sc;
  return setSideChart(chart, arrowId, links.length ? { ...rest, links } : rest);
}

/** Changes the type of an arrow from the flow chart into the main chart. */
export function setSideLinkKind(chart: Chart, arrowId: string, linkId: string, kind: ArrowKind): Chart {
  const sc = arrowWith(chart, arrowId)?.sideChart;
  if (!sc?.links?.some((l) => l.id === linkId)) return chart;
  return setSideChart(chart, arrowId, { ...sc, links: sc.links.map((l) => (l.id === linkId ? { ...l, kind } : l)) });
}

/**
 * The chart's name, made by the AI: once a chart has boxes of its own and
 * still has the name every new chart starts with, a small request names it
 * after what it shows. The name is the file name of every download. A name
 * the user typed is never replaced.
 */
import { chartToNL } from '../model/nl';
import { emptyChart, isDefaultName } from '../model/ops';
import { isSampleText } from '../model/presets';
import type { Chart } from '../model/types';

export const DEFAULT_NAME = emptyChart().name;

/** Whether the chart has a name of its own: one typed, or made by Prepare or by the AI. */
export function hasOwnName(chart: Chart): boolean {
  const name = chart.name.trim();
  return !!name && !isDefaultName(name);
}

/** Whether the AI may name the chart: it has no name of its own, and at least `min` boxes written by the user. */
export function isNamable(chart: Chart, min: number): boolean {
  if (hasOwnName(chart)) return false;
  let own = 0;
  for (const r of chart.rows) for (const b of r.boxes) if (b.text.trim() && !isSampleText(b.id, b.text)) own++;
  return own >= Math.max(1, min);
}

export const NAME_PROMPT = `You name a flowchart from a student's medical or biological revision notes. Give it a short, specific title of 2 to 6 words that says what the chart shows: the process, mechanism, pathway, condition or decision it is about ("HPA axis stress response", "Renin–angiotensin system", "Causes of hypercalcaemia", "Management of acute asthma"). Use the chart's own terms and notation as written. Write it in sentence case: a capital first letter, abbreviations kept as written. No quotes, no full stop, and no words like "Flowchart of" or "Diagram". The title becomes the chart's file name. If the boxes hold only placeholder text, return an empty title.`;

export const NAME_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string', description: 'The title, 2 to 6 words; empty when the chart has nothing to name it by.' } },
  required: ['title'],
  additionalProperties: false,
};

const MAX_LINES = 4000;
const MAX_NOTES = 1200;

/** The chart as lines, and the start of its notes when it has any. */
export function nameMessage(chart: Chart): string {
  const lines = chartToNL(chart).nl.text.slice(0, MAX_LINES);
  const notes = chart.notes?.trim().slice(0, MAX_NOTES);
  return `<chart>\n${lines}\n</chart>${notes ? `\n\n<notes>\n${notes}\n</notes>` : ''}\n\nReturn the chart's title.`;
}

/**
 * What to do with a name the AI gave for the chart `asked`, now that the
 * chart is `now`: use it; drop it and ask again later, since the chart no
 * longer shows what was sent (an undo, a new box, a new chart); or drop it
 * for good, the chart having a name of its own or the AI none to give.
 */
export function nameAnswer(name: string, asked: Chart, now: Chart): 'use' | 'ask again' | 'done' {
  if (hasOwnName(now)) return 'done';
  if (now !== asked && nameMessage(now) !== nameMessage(asked)) return 'ask again';
  return name ? 'use' : 'done';
}

const MAX_NAME = 60;

/** The title in an answer as a plain name: no quotes, no full stop, no "Flowchart:", nothing a file name cannot hold. */
export function readName(raw: unknown): string {
  const title = (raw as { title?: unknown } | null)?.title;
  if (typeof title !== 'string') return '';
  let name = title
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '')
    .replace(/[.:;,!]+$/, '')
    .replace(/^(?:flow ?chart|diagram|chart)\s*(?:of|:|-|–)\s*/i, '')
    .replace(/\s*[/\\|]\s*/g, '-')
    .replace(/\s*:\s*/g, ' - ')
    .replace(/[*?"<>]/g, '')
    .trim();
  if (name.length > MAX_NAME) {
    const cut = name.slice(0, MAX_NAME + 1);
    name = cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : MAX_NAME).trim();
  }
  return isDefaultName(name) ? '' : name;
}

import type { SyntheticEvent } from 'react';
import { LINE_WIDTH, type Arrow, type ArrowKind } from '../model/types';

/** Keeps the focus, and the iPad keyboard, in the field being typed in while a button is tapped. */
export const keepFocus = (e: SyntheticEvent) => e.preventDefault();

export const KIND_WORDS: Record<ArrowKind, string> = { default: 'plain', positive: 'stimulates', negative: 'inhibits' };

/** The way an arrow points on the chart; sideways for one between a box and the box beside it. */
export const pointing = (a: Arrow): 'down' | 'up' | 'left' | 'right' => (a.side ? ((a.side === 'right') !== !!a.up ? 'right' : 'left') : a.up ? 'up' : 'down');

export function arrowWords(a: Arrow | undefined): string {
  if (!a || a.hidden) return 'No arrow';
  const parts = [a.side ? `Arrow to the ${pointing(a)}` : a.up ? 'Arrow up' : 'Arrow down'];
  if (a.kind !== 'default') parts.push(KIND_WORDS[a.kind]);
  if (a.line?.dash) parts.push(a.line.dash);
  return parts.join(', ');
}

export const isThick = (a: Arrow) => (a.line?.width ?? LINE_WIDTH) > LINE_WIDTH + 0.01;

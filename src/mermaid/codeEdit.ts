/**
 * Reading the code typed in the Mermaid code window (Save → Mermaid code…).
 * Each change there that reads changes the chart, so code that is only half
 * typed must not: a missing flowchart line, or a `%% cd:` line that cannot be
 * read, is refused with a reason, and the chart stays as it was. Opening a
 * file is more lenient (it skips what it cannot read and says so).
 */
import type { Chart } from '../model/types';
import { CD_LINE, fromMermaid, hasFlowchartHeader, UNREAD_SETTINGS } from './mermaid';

export interface CodeEdit {
  /** The chart the code says; undefined when it is refused. */
  chart?: Chart;
  /** Why the code was refused. */
  error?: string;
  /** What was skipped in code that was read. */
  warnings: string[];
}

const UNREAD_LINE = 'A “%% cd:” line is not complete, so the chart’s name, notes and settings could not be read.';

export function readCodeEdit(code: string): CodeEdit {
  if (!hasFlowchartHeader(code)) return { error: 'The code must start with “flowchart TD” or “graph TD”.', warnings: [] };
  if (code.split('\n').some((line) => /^\s*%%\s*cd:/.test(line) && !CD_LINE.test(line))) return { error: UNREAD_LINE, warnings: [] };
  try {
    const res = fromMermaid(code);
    if (res.warnings.includes(UNREAD_SETTINGS)) return { error: UNREAD_LINE, warnings: [] };
    return { chart: res.chart, warnings: res.warnings };
  } catch (e) {
    return { error: (e as Error).message, warnings: [] };
  }
}

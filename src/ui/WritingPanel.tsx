import { checkChart, fixAll, fixIssues, type TextItem, type WritingIssue } from '../model/writing';
import type { Chart } from '../model/types';
import { Icon, type Selection } from './controls';
import type { Apply } from './history';
import { useWritingIgnore } from './writingIgnore';

/** The text around an issue, with the issue marked; long text is cut to the part that matters. */
function Context({ issue }: { issue: WritingIssue }) {
  const text = issue.item.text;
  const [s, e] = issue.mark ?? [issue.start, issue.end];
  const from = Math.max(0, s - 32);
  const to = Math.min(text.length, e + 32);
  const shown = text.slice(s, e);
  return (
    <span className="writing-context">
      {from > 0 && '…'}
      {text.slice(from, s)}
      <mark className={shown.trim() ? '' : 'gap'}>{shown.trim() ? shown : ' '}</mark>
      {text.slice(e, to)}
      {to < text.length && '…'}
    </span>
  );
}

const selectionOf = (item: TextItem): Selection =>
  item.where.type === 'box' || item.where.type === 'arrow' || item.where.type === 'join' ? { type: item.where.type, id: item.where.id } : null;

/**
 * Checks the chart's text (boxes, labels, label boxes, categories, title and
 * text list, so the natural language lines and the Mermaid code too) and
 * offers a fix for each slip.
 */
export function WritingPanel({ chart, apply, select }: { chart: Chart; apply: Apply; select: (s: Selection) => void }) {
  const { ignored, ignore, clear } = useWritingIgnore();
  const issues = checkChart(chart, ignored);
  const groups: { item: TextItem; issues: WritingIssue[] }[] = [];
  for (const i of issues) {
    const last = groups[groups.length - 1];
    if (last && last.item.where === i.item.where) last.issues.push(i);
    else groups.push({ item: i.item, issues: [i] });
  }
  return (
    <div className="writing-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Writing check</span>
          <span className="row-meta">{issues.length ? `${issues.length} to look at` : 'All clear'}</span>
        </header>
        <p className="hint">
          Checks the text of boxes, labels, label boxes, categories, the title and the terms you added, and so the natural language
          lines and the Mermaid code too. It looks for capitals, spacing, repeated words, brackets, symbols typed with keys (→ ≥ ±
          µ CO₂) and the spelling of common and medical words. It is built in: nothing is sent anywhere.
        </p>
        <div className="writing-actions">
          <button type="button" className="primary" disabled={!issues.length} onClick={() => apply((c) => fixAll(c, ignored))}>
            <Icon name="check" /> Fix all{issues.length ? ` (${issues.length})` : ''}
          </button>
          {ignored.size > 0 && (
            <button type="button" className="ghost small" onClick={clear} title="Show again everything you chose to ignore">
              Check ignored again ({ignored.size})
            </button>
          )}
        </div>
      </section>
      {!issues.length && <p className="writing-ok">Nothing to fix.</p>}
      {groups.map((g) => {
        const sel = selectionOf(g.item);
        return (
          <section key={g.issues[0].key} className="panel-section writing-item" aria-label={`${g.item.place}: ${g.item.text}`}>
            <header className="writing-place">
              {sel ? (
                <button type="button" className="link" title="Select it on the chart" onClick={() => select(sel)}>
                  {g.item.place}
                </button>
              ) : (
                <span>{g.item.place}</span>
              )}
            </header>
            <ul className="writing-issues">
              {g.issues.map((i) => (
                <li key={i.key} className="writing-issue">
                  <Context issue={i} />
                  <span className="writing-msg">{i.message}</span>
                  <span className="writing-btns">
                    <button type="button" className="small primary" aria-label={`Fix: ${i.label}`} onClick={() => apply((c) => fixIssues(c, [i]))}>
                      Fix: {i.label}
                    </button>
                    <button type="button" className="ghost small" title="Don't flag this again" onClick={() => ignore(i.ignore)}>
                      Ignore
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

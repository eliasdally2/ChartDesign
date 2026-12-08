import { acceptAll, acceptChanges, listChanges, type Change, type NotationAnswers } from '../model/checks';
import type { Chart } from '../model/types';
import type { TextItem } from '../model/writing';
import { Icon, type Selection } from './controls';
import type { Apply } from './history';
import { useWritingIgnore } from './writingIgnore';

/** What `useNotation` gives: the AI's notation answers and how asking for them goes. */
export interface NotationState {
  answers: NotationAnswers;
  pending: boolean;
  error: string | null;
  noKey: boolean;
}

/** The text with a stretch marked; a long text is cut to the part around it. */
function Marked({ text, mark, className }: { text: string; mark: [number, number]; className: string }) {
  const [s, e] = mark;
  const from = Math.max(0, s - 32);
  const to = Math.min(text.length, e + 32);
  const shown = text.slice(s, e);
  return (
    <span className={`change-text ${className}`}>
      {from > 0 && '…'}
      {text.slice(from, s)}
      <mark className={shown.trim() ? '' : 'gap'}>{shown.trim() ? shown : ' '}</mark>
      {text.slice(e, to)}
      {to < text.length && '…'}
    </span>
  );
}

/** The stretch of the text as it is that the change replaces: the text around it is the same before and after. */
const wasMark = (c: Change): [number, number] => [c.mark[0], Math.max(c.mark[0], c.mark[1] - (c.to.length - c.item.text.length))];

/** The box, arrow or join a text is on, to select on the chart. */
const selectionOf = (item: TextItem): Selection =>
  item.where.type === 'box' || item.where.type === 'arrow' || item.where.type === 'join' ? { type: item.where.type, id: item.where.id } : null;

/**
 * The changes the checks offer for the chart's texts (the writing check's,
 * built in, and the AI's notation corrections), each to accept or skip, and
 * all at once. Skip is kept on this device: the change is not offered again.
 */
export function ChangeList({
  chart,
  apply,
  notation,
  onSettings,
  select,
}: {
  chart: Chart;
  apply: Apply;
  notation: NotationState;
  onSettings: () => void;
  /** Given where the chart is in sight: a change's place selects its box, arrow or join. */
  select?: (s: Selection) => void;
}) {
  const { ignored, ignore } = useWritingIgnore();
  const changes = listChanges(chart, ignored, notation.answers);
  return (
    <div className="change-list">
      {notation.pending && (
        <p className="change-status" role="status">
          <span className="spinner" aria-hidden="true" /> Checking notation…
        </p>
      )}
      {notation.noKey && (
        <p className="change-status">
          <span>The notation check needs an OpenAI key; the writing check’s changes are below.</span>
          <button type="button" className="small" onClick={onSettings}>
            <Icon name="key" /> AI settings
          </button>
        </p>
      )}
      {notation.error && !notation.pending && <p className="change-status error">The notation check could not run: {notation.error}</p>}
      {changes.length > 1 && (
        <div className="change-all">
          <button type="button" className="primary" onClick={() => apply((c) => acceptAll(c, ignored, notation.answers))}>
            <Icon name="check" /> Accept all ({changes.length})
          </button>
        </div>
      )}
      {!changes.length && !notation.pending && <p className="change-ok">All good: nothing to change.</p>}
      {changes.length > 0 && (
        <ul className="change-rows">
          {changes.map((c) => {
            const sel = select && selectionOf(c.item);
            return (
              <li key={c.key} className="change-row" aria-label={`${c.item.place}: ${c.item.text}`}>
                {sel ? (
                  <button type="button" className="link change-place" title="Select it on the chart" onClick={() => select(sel)}>
                    {c.item.place}
                  </button>
                ) : (
                  <span className="change-place">{c.item.place}</span>
                )}
                <span className="change-msg">{c.message}</span>
                <span className="change-texts">
                  <Marked text={c.item.text} mark={wasMark(c)} className="was" />
                  <span className="change-arrow" aria-label="becomes">
                    →
                  </span>
                  <Marked text={c.to} mark={c.mark} className="will" />
                </span>
                <span className="change-btns">
                  <button type="button" className="primary" onClick={() => apply((ch) => acceptChanges(ch, [c]))}>
                    Accept
                  </button>
                  <button type="button" className="ghost" title="Leave it as it is, and don’t offer this again" onClick={() => ignore(c.skip)}>
                    Skip
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

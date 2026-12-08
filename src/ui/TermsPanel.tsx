import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes, type RefObject } from 'react';
import { setKeepCase } from '../model/capitals';
import { boxKey } from '../model/nl';
import { addTerms, deleteTerm, finishRename, setTermInfo, setTermText, termList, termRefs, type TermEntry, type TermRef } from '../model/terms';
import { sameText } from '../model/textList';
import type { Chart } from '../model/types';
import { CapsHint, useCapsField } from './CapsHint';
import { Icon } from './controls';
import type { Apply } from './history';

/**
 * The chart's terms: every word it uses, listed as boxes and labels are
 * typed, plus terms added here. Each can say what it stands for and give
 * other names; the AI is given them so it uses the same words.
 */
export function TermsPanel({ chart, apply }: { chart: Chart; apply: Apply }) {
  const terms = useMemo(() => termList(chart), [chart]);
  const used = terms.filter((t) => t.used).length;
  const [name, setName] = useState('');
  const [paste, setPaste] = useState('');
  const [note, setNote] = useState('');

  const addOne = () => {
    const text = sameText(name);
    if (!text) return;
    const have = terms.find((t) => t.key === boxKey(text));
    if (have) setNote(`“${have.text}” is already a term.`);
    else {
      apply((c) => addTerms(c, text));
      setNote('');
    }
    setName('');
  };

  return (
    <div className="terms-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Terms</span>
          <span className="row-meta">
            {terms.length} term{terms.length === 1 ? '' : 's'}
            {terms.length > 0 && ` · ${used} used`}
          </span>
        </header>
        <p className="hint">
          Every word in the chart is a term: box texts, arrow labels and note boxes, listed here as you type them.{' '}
          <b>Prepare</b> fills in what each term <b>stands for</b> and its <b>other names</b>, and you can change them.
          Renaming a term here renames it everywhere. Terms you add before they are used are offered while you type in
          the list.
        </p>
        <form
          className="cat-add"
          onSubmit={(e) => {
            e.preventDefault();
            addOne();
          }}
        >
          <input
            value={name}
            placeholder="Add a term, e.g. Cortisol"
            aria-label="New term"
            enterKeyHint="done"
            onChange={(e) => {
              setName(e.target.value);
              setNote('');
            }}
          />
          <button type="submit" className="primary" disabled={!sameText(name)}>
            <Icon name="plus" /> Add term
          </button>
        </form>
        {note && (
          <p className="hint" role="status">
            {note}
          </p>
        )}
        <details className="terms-paste">
          <summary>Paste a list</summary>
          <div className="terms-paste-body">
            <textarea
              value={paste}
              spellCheck
              aria-label="Terms to add, one per line"
              placeholder={'One term per line, e.g.\nACTH\nCortisol\nNegative feedback'}
              onChange={(e) => setPaste(e.target.value)}
            />
            <span className="hint">Bullets and numbers at the start of a line are left out, and terms already here are skipped.</span>
            <button
              type="button"
              className="primary"
              disabled={!paste.trim()}
              onClick={() => {
                apply((c) => addTerms(c, paste));
                setPaste('');
              }}
            >
              <Icon name="plus" /> Add these terms
            </button>
          </div>
        </details>
      </section>
      {terms.length > 0 ? (
        <ul className="term-list" aria-label="Terms">
          {terms.map((t, i) => (
            // Keyed by place, so the name being typed keeps its field while its text changes.
            <TermRow key={i} chart={chart} term={t} apply={apply} />
          ))}
        </ul>
      ) : (
        <p className="hint">No terms yet. Type the list, let Prepare make it from your notes, or add terms above.</p>
      )}
    </div>
  );
}

/** A term's meaning and other names as stored now, so a change to one keeps the other. */
function infoNow(c: Chart, key: string) {
  const t = termList(c).find((x) => x.key === key);
  return { meaning: t?.meaning ?? '', other: t?.other ?? [] };
}

function TermRow({ chart, term, apply }: { chart: Chart; term: TermEntry; apply: Apply }) {
  const ref = useRef<HTMLInputElement>(null);
  const caps = useCapsField(term.text, ref);
  // The places the name stood when typing began: they follow it as it is typed.
  const typing = useRef<{ from: string; key: string; refs: TermRef[]; value?: string } | null>(null);
  return (
    <li className={`term-row${term.used ? ' used' : ''}`}>
      <div className="term-head">
        <span className="mark" title={term.used ? 'Used in the chart' : 'Not used in the chart yet'}>
          {term.used ? '✓' : '·'}
        </span>
        <DraftInput
          className="term-text"
          inputRef={ref}
          caps={caps}
          value={term.text}
          aria-label={`Rename the term “${term.text}”`}
          title="Rename this term everywhere it is used"
          onStart={() => {
            typing.current = { from: term.text, key: term.key, refs: termRefs(chart, term.text) };
          }}
          onCommit={(v) => {
            const t = typing.current;
            if (!t) return;
            t.value = v;
            apply((c) => setTermText(c, t.refs, v), `term:${t.key}`);
          }}
          onEnd={() => {
            const t = typing.current;
            typing.current = null;
            if (t?.value === undefined) return;
            const v = t.value;
            // Left empty, the name goes back to what it was.
            apply((c) => (sameText(v) ? finishRename(c, t.from, v) : setTermText(c, t.refs, t.from)));
          }}
        />
        {!term.used && (
          <button
            type="button"
            className="ghost small danger"
            aria-label={`Delete the term “${term.text}”`}
            title="Delete this term (Undo brings it back)"
            onClick={() => apply((c) => deleteTerm(c, term.text))}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      <CapsHint
        typed={caps.typed}
        shown={term.text}
        onKeep={() => {
          apply((c) => setKeepCase(c, term.text, true, caps.typed));
          caps.forget();
        }}
      />
      <div className="term-info">
        <label>
          <span>Stands for</span>
          <DraftInput
            value={term.meaning}
            placeholder="its full name or meaning"
            aria-label={`What “${term.text}” stands for`}
            onCommit={(v) => apply((c) => setTermInfo(c, term.text, { ...infoNow(c, term.key), meaning: v }), `term-meaning:${term.key}`)}
          />
        </label>
        <label>
          <span>Other names</span>
          <DraftInput
            value={term.other.join(', ')}
            placeholder="names, with a comma between"
            aria-label={`Other names for “${term.text}”`}
            onCommit={(v) =>
              apply((c) => setTermInfo(c, term.text, { ...infoNow(c, term.key), other: v.split(',') }), `term-other:${term.key}`)
            }
          />
        </label>
      </div>
    </li>
  );
}

/**
 * A field that keeps what is being typed (spaces and commas included) while
 * it has focus. It commits on every change, or, with commitOn "blur", when
 * it loses focus, on Enter, or when it goes away; Escape then cancels.
 */
function DraftInput({
  value,
  onCommit,
  commitOn = 'change',
  inputRef,
  caps,
  onStart,
  onEnd,
  ...rest
}: {
  value: string;
  onCommit: (v: string) => void;
  commitOn?: 'change' | 'blur';
  /** When the field is entered and left. */
  onStart?: () => void;
  onEnd?: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Tells "Don't capitalize this" what was typed. */
  caps?: Pick<ReturnType<typeof useCapsField<HTMLInputElement>>, 'onTyped' | 'onFocus' | 'onBlur'>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onFocus' | 'onBlur' | 'onKeyDown'>) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(
    () => () => {
      if (pending.current !== null) commit.current(pending.current);
    },
    [],
  );
  const finish = () => {
    const v = pending.current;
    pending.current = null;
    setDraft(null);
    if (v !== null) commit.current(v);
  };
  return (
    <input
      {...rest}
      ref={inputRef}
      value={draft ?? value}
      enterKeyHint="done"
      onFocus={() => {
        caps?.onFocus();
        setDraft(value);
        onStart?.();
      }}
      onChange={(e) => {
        caps?.onTyped(e.currentTarget);
        setDraft(e.target.value);
        if (commitOn === 'change') onCommit(e.target.value);
        else pending.current = e.target.value;
      }}
      onBlur={() => {
        caps?.onBlur();
        finish();
        onEnd?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape' && commitOn === 'blur') {
          pending.current = null;
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

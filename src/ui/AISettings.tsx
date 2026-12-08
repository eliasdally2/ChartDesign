import { useEffect, useRef, useState, type RefObject } from 'react';
import { applyExtraction } from '../ai/extraction';
import { FIXTURES } from '../ai/fixtures';
import { AI_MODEL_NAME, AI_PROVIDER } from '../ai/model';
import type { FixtureRun } from '../ai/selftest';
import { inPage } from '../page';
import { Icon } from './controls';
import type { Apply } from './history';
import { API_KEY_STORE, FORMAT_CHECK_STORE, NAME_STORE, useStored } from './stored';

const KEYS_URL = 'https://platform.openai.com/api-keys';

/**
 * The AI's settings, in a dialog: the user's own OpenAI key (kept in this
 * browser, sent only to OpenAI), whether notation is checked when saving,
 * and a test of the AI's answers.
 */
export function AISettings({ apply, onClose }: { apply: Apply; onClose: () => void }) {
  const [apiKey, setApiKey] = useStored(API_KEY_STORE);
  const [format, setFormat] = useStored(FORMAT_CHECK_STORE);
  const [naming, setNaming] = useStored(NAME_STORE);
  const [changing, setChanging] = useState(false);
  const keyInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  useEffect(() => {
    if (!apiKey && !inPage()) keyInput.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className="dialog-back"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-label="AI settings">
        <header className="dialog-head">
          <Icon name="sparkle" />
          <b>AI settings</b>
          <span className="spacer" />
          <button type="button" className="ghost icon" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <div className="dialog-body">
          <p className="hint">
            {inPage() ? (
              <>
                <b>Ask AI</b>, chart names and the notation check run on Claude, with your own Claude account: no key is needed. The first time, Claude
                asks you to allow this page to use it.
              </>
            ) : (
              <>
                <b>Prepare</b> uses {AI_PROVIDER}’s {AI_MODEL_NAME} to read your notes and make the list and its terms. It runs with your own {AI_PROVIDER}{' '}
                key.
              </>
            )}
          </p>
          {inPage() ? null : !apiKey || changing ? (
            <KeyForm
              apiKey={apiKey}
              setApiKey={setApiKey}
              onDone={() => {
                setChanging(false);
                if (!apiKey) onClose();
              }}
              inputRef={keyInput}
            />
          ) : (
            <div className="ai-key-line">
              <Icon name="key" />
              <span>
                Key saved in this browser: <code>{maskKey(apiKey)}</code>
              </span>
              <span className="spacer" />
              <button type="button" className="small" onClick={() => setChanging(true)}>
                Change
              </button>
              <button type="button" className="small danger" onClick={() => setApiKey('')}>
                Forget key
              </button>
            </div>
          )}
          <label className="check-line">
            <input type="checkbox" checked={format !== 'off'} onChange={(e) => setFormat(e.target.checked ? '' : 'off')} />
            <span>
              <b>Check notation when saving</b>
              <span className="hint">
                {' '}
                When you save, texts with numbers, charges or Greek letter names are sent to {AI_PROVIDER}, and each correction is offered for you to accept.
              </span>
            </span>
          </label>
          <label className="check-line">
            <input type="checkbox" checked={naming !== 'off'} onChange={(e) => setNaming(e.target.checked ? '' : 'off')} />
            <span>
              <b>Name my charts</b>
              <span className="hint">
                {' '}
                A chart still called “Untitled flowchart” is named after what it shows once it has a few boxes, and before it is saved, so every file gets that
                name. A name you type is never changed.
              </span>
            </span>
          </label>
          {!inPage() && <SelfTest apiKey={apiKey} apply={apply} />}
        </div>
      </div>
    </div>
  );
}

function maskKey(k: string): string {
  return k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '…';
}

function KeyForm({
  apiKey,
  setApiKey,
  onDone,
  inputRef,
}: {
  apiKey: string;
  setApiKey: (k: string) => void;
  onDone: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const [draft, setDraft] = useState('');
  const clean = draft.replace(/\s+/g, '');
  const save = () => {
    if (!clean) return;
    setApiKey(clean);
    setDraft('');
    onDone();
  };
  return (
    <section className="ai-key" aria-label={apiKey ? 'Change the API key' : `Connect to ${AI_PROVIDER}`}>
      <header className="row-head">
        <Icon name="key" />
        <span className="row-title">{apiKey ? 'Change the API key' : `Connect to ${AI_PROVIDER}`}</span>
      </header>
      <ol className="ai-steps">
        <li>
          Sign in at{' '}
          <a href={KEYS_URL} target="_blank" rel="noreferrer">
            platform.openai.com
          </a>{' '}
          and make an API key (API keys → Create new secret key).
        </li>
        <li>The account needs credit: add some under Settings → Billing. Each chart costs a few US cents.</li>
        <li>Paste the key here and save it.</li>
      </ol>
      {/* Not a <form>: Safari offers to save a password when a form with a password field is sent. */}
      <div className="ai-key-row">
        <input
          ref={inputRef}
          type="password"
          value={draft}
          placeholder="sk-…"
          aria-label="OpenAI API key"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            }
          }}
        />
        <button type="button" className="primary" disabled={!clean} onClick={save}>
          Save key
        </button>
        {apiKey && (
          <button type="button" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
      {clean && <KeyWarning keyText={clean} />}
      <p className="hint">
        The key is kept in this browser on this device, and is sent only to OpenAI’s API (api.openai.com) when the AI is
        used. The cost of each Prepare is shown after it, and is taken from your OpenAI credit. On a shared device, use
        Forget key when you are done.
      </p>
    </section>
  );
}

/** A word when a pasted key does not look like an OpenAI key. */
function KeyWarning({ keyText }: { keyText: string }) {
  if (keyText.startsWith('sk-ant-')) {
    return <p className="error">This is an Anthropic (Claude) key. The app uses OpenAI: make a key at platform.openai.com.</p>;
  }
  if (!keyText.startsWith('sk-')) return <p className="error">OpenAI API keys start with “sk-”. Check that it is copied in full.</p>;
  return null;
}

type SelfTestModule = typeof import('../ai/selftest');

/** Sends the test paragraphs and shows how each answer scored. */
function SelfTest({ apiKey, apply }: { apiKey: string; apply: Apply }) {
  const [runs, setRuns] = useState<FixtureRun[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const mod = useRef<SelfTestModule | null>(null);

  const start = async () => {
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setCopied(false);
    try {
      mod.current ??= await import('../ai/selftest');
      await mod.current.runSelfTest({ apiKey, signal: c.signal, onUpdate: setRuns });
    } finally {
      setBusy(false);
    }
  };

  const done = runs?.filter((r) => r.state !== 'running') ?? [];
  const passed = done.filter((r) => r.score?.pass).length;
  const checks = done.reduce((s, r) => s + (r.score?.passed ?? 0), 0);
  const total = done.reduce((s, r) => s + (r.score?.total ?? 0), 0);

  return (
    <details className="ai-test">
      <summary>
        <span className="row-title">Check the AI’s answers</span>
      </summary>
      <p className="hint">
        Sends {FIXTURES.length} test paragraphs (stress hormones, blood pressure, insulin, inflammation, and one with a term the chart
        already has) and checks each answer: every key step is a box, each cause leads to its effect with the right sign, the
        chart’s own terms are used, and nothing is added that the text does not say. It costs about as much as {FIXTURES.length} runs of Prepare.
      </p>
      <div className="ai-actions">
        <button type="button" disabled={!apiKey || busy} onClick={start}>
          <Icon name="check" /> {runs ? 'Run the check again' : 'Run the check'}
        </button>
        {busy && (
          <button type="button" className="small" onClick={() => ctrl.current?.abort()}>
            <Icon name="stop" /> Stop
          </button>
        )}
        {!apiKey && <span className="hint">Needs your API key.</span>}
        <span className="spacer" />
        {!busy && runs && mod.current && (
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              navigator.clipboard?.writeText(mod.current!.selfTestReport(runs)).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
          >
            <Icon name="copy" /> {copied ? 'Copied' : 'Copy report'}
          </button>
        )}
      </div>
      {runs && !busy && done.length === runs.length && (
        <p className={passed === runs.length ? 'ai-pass' : 'ai-fail'} role="status">
          {passed === runs.length ? 'All' : `${passed} of`} {runs.length} answers passed every check ({checks}/{total} checks).
        </p>
      )}
      {runs && (
        <ul className="ai-runs">
          {runs.map((r) => (
            <li key={r.fixture.id} className={`ai-run ${r.state}`}>
              <div className="ai-run-head">
                {r.state === 'running' ? (
                  <span className="spinner" aria-label="Running" />
                ) : (
                  <span className={r.score?.pass ? 'ai-ok' : 'ai-bad'} aria-label={r.score?.pass ? 'Passed' : 'Did not pass'}>
                    <Icon name={r.score?.pass ? 'check' : 'x'} />
                  </span>
                )}
                <b>{r.fixture.title}</b>
                {r.score && (
                  <span className="hint">
                    {r.score.passed}/{r.score.total} checks · {Math.round(r.seconds ?? 0)} s
                  </span>
                )}
                <span className="spacer" />
                {r.result && (
                  <button
                    type="button"
                    className="ghost small"
                    title="Put this answer in the chart on the right (Undo brings your chart back)"
                    onClick={() => apply((c) => applyExtraction(c, r.result!.extraction, 'replace').chart)}
                  >
                    Show chart
                  </button>
                )}
              </div>
              {r.error && <p className="error">{r.error}</p>}
              {r.score && (
                <details>
                  <summary className="hint">The checks</summary>
                  <ul className="ai-checks">
                    {r.score.checks.map((c, i) => (
                      <li key={i} className={c.pass ? 'pass' : 'fail'}>
                        {c.pass ? '✓' : '✗'} {c.name} <span className="hint">— {c.detail}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

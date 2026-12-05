import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  downloadBlob,
  exportMarkdown,
  exportMermaid,
  exportPdf,
  exportPng,
  exportSvg,
  fileBaseName,
} from './export/exporters';
import { mermaidFromMarkdown } from './export/markdown';
import { computeLayout } from './layout/layout';
import { createCanvasMeasure, FONT_FAMILY } from './layout/text';
import { fromMermaid } from './mermaid/mermaid';
import { readNaturalText } from './model/nl';
import { indexChart, joinOf, normalize } from './model/graph';
import { emptyChart, findBox, removeArrow, removeBox, removeJoin, sampleChart } from './model/ops';
import { DEFAULT_SETTINGS, type Chart } from './model/types';
import { isBlankChart } from './ai/extraction';
import { AIPanel } from './ui/AIPanel';
import { Icon, type IconName, type Selection } from './ui/controls';
import { EditorPanel } from './ui/EditorPanel';
import { useChartHistory } from './ui/history';
import { MermaidPanel } from './ui/MermaidPanel';
import { NaturalLanguagePanel } from './ui/NaturalLanguagePanel';
import { CategoriesPanel } from './ui/CategoriesPanel';
import { WritingPanel } from './ui/WritingPanel';
import { useWritingIgnore } from './ui/writingIgnore';
import { checkChart } from './model/writing';
import { PreviewPanel } from './ui/PreviewPanel';
import { TermsPanel } from './ui/TermsPanel';
import { readTerms } from './model/terms';
import { StartScreen, type StartWay } from './ui/StartScreen';
import { TAB_STORE, writeStored } from './ui/stored';

const STORAGE_KEY = 'chartdesign:chart:v1';

type Tab = 'ai' | 'rows' | 'nl' | 'cats' | 'writing' | 'texts' | 'mermaid';
const TABS: Tab[] = ['ai', 'rows', 'nl', 'cats', 'writing', 'texts', 'mermaid'];

function loadTab(): Tab {
  try {
    const t = localStorage.getItem(TAB_STORE) as Tab | null;
    if (t && TABS.includes(t)) return t;
  } catch {
    /* no storage */
  }
  return 'ai';
}

function loadSaved(): Chart {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const c = JSON.parse(raw) as Chart;
      if (c && c.version === 1 && Array.isArray(c.rows) && c.rows.length) {
        return normalize({
          ...c,
          settings: { ...DEFAULT_SETTINGS, ...c.settings, boxStyle: { ...DEFAULT_SETTINGS.boxStyle, ...c.settings?.boxStyle } },
          nl: readNaturalText(c.nl),
          terms: readTerms(c.terms),
        });
      }
    }
  } catch {
    /* ignore a broken save */
  }
  return sampleChart();
}

function saveChart(chart: Chart) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chart));
  } catch {
    /* storage full or unavailable */
  }
}

function useFontsReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const faces = ['normal 400', 'normal 700', 'italic 400', 'italic 700'].map((v) =>
      document.fonts.load(`${v} 16px "${FONT_FAMILY}"`),
    );
    Promise.allSettled(faces).then(() => setReady(true));
  }, []);
  return ready;
}

type Toast = { kind: 'info' | 'error'; text: string; detail?: string[] };

function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    on();
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** iPhone or iPad (iPadOS Safari presents itself as a Mac with a touch screen). */
const IS_IOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export default function App() {
  const { chart, apply, undo, redo, reset, canUndo, canRedo } = useChartHistory(loadSaved);
  const fontsReady = useFontsReady();
  const measure = useMemo(() => createCanvasMeasure(), [fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const layout = useMemo(() => computeLayout(chart, measure), [chart, measure]);

  const [selection, setSelection] = useState<Selection>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [focusBox, setFocusBox] = useState<string | null>(null);
  const [tab, setTabState] = useState<Tab>(loadTab);
  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    writeStored(TAB_STORE, t);
  }, []);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [aiRunning, setAiRunning] = useState(false);
  const [aiFocus, setAiFocus] = useState(0);
  /** The editor is hidden, so the chart has the whole width. */
  const [editorHidden, setEditorHidden] = useState(false);
  const hiddenRef = useRef(editorHidden);
  hiddenRef.current = editorHidden;
  /** The start screen was closed for this empty chart. */
  const [startClosed, setStartClosed] = useState(false);
  const { ignored: writingIgnored } = useWritingIgnore();
  const [toast, setToast] = useState<Toast | null>(null);
  const [split, setSplit] = useState(0.5);
  const [busy, setBusy] = useState<string | null>(null);
  /** Narrow windows (iPad Split View, phones) stack the halves top and bottom. */
  const narrow = useMediaQuery('(max-width: 640px)');

  // Drop a selection that no longer exists (after undo, delete, …).
  useEffect(() => {
    if (!selection) return;
    const exists =
      selection.type === 'box'
        ? !!findBox(chart, selection.id)
        : selection.type === 'join'
          ? !!joinOf(indexChart(chart), selection.id)
          : chart.arrows.some((a) => a.id === selection.id);
    if (!exists) setSelection(null);
    if (editing && !findBox(chart, editing)) setEditing(null);
  }, [chart, selection, editing]);

  // Autosave, also right away when the page is hidden (tab switch, app switch on iPad).
  const latest = useRef(chart);
  latest.current = chart;
  useEffect(() => {
    const t = setTimeout(() => saveChart(chart), 300);
    return () => clearTimeout(t);
  }, [chart]);
  useEffect(() => {
    const flush = () => document.visibilityState === 'hidden' && saveChart(latest.current);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    // Ask the browser not to clear the saved chart when space runs low.
    navigator.storage?.persist?.().catch(() => {});
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.detail?.length ? 12000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keyboard: undo/redo everywhere; Delete/Escape for the chart selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      const t = e.target as HTMLElement;
      const typing = t.closest('input, textarea, select, [contenteditable]');
      if (typing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        if (selection.type === 'box') apply((c) => removeBox(c, selection.id));
        else if (selection.type === 'join') apply((c) => removeJoin(c, selection.id));
        else apply((c) => removeArrow(c, selection.id));
        setSelection(null);
      } else if (e.key === 'Escape') {
        setSelection(null);
        setEditing(null);
      } else if (e.key === 'Enter' && selection?.type === 'box') {
        e.preventDefault();
        setEditing(selection.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, apply, selection]);

  const select = useCallback((s: Selection) => setSelection(s), []);

  const importChart = (next: Chart, warnings: string[], what: string) => {
    reset(next);
    setSelection(null);
    setEditing(null);
    setTab('rows');
    setToast(
      warnings.length
        ? { kind: 'info', text: `${what} opened with some changes:`, detail: warnings }
        : { kind: 'info', text: `${what} opened.` },
    );
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const openFile = async (file: File) => {
    try {
      const text = await file.text();
      let code = text;
      if (/\.(md|markdown)$/i.test(file.name)) {
        const found = mermaidFromMarkdown(text);
        if (!found) throw new Error('No ChartDesign chart or ```mermaid block was found in this Markdown file.');
        code = found;
      } else if (/\.json$/i.test(file.name)) {
        const c = JSON.parse(text) as Chart;
        if (c?.version !== 1 || !Array.isArray(c.rows)) throw new Error('This JSON file is not a ChartDesign chart.');
        importChart(normalize({ ...c, nl: readNaturalText(c.nl), terms: readTerms(c.terms) }), [], `“${file.name}”`);
        return;
      }
      const res = fromMermaid(code);
      importChart(res.chart, res.warnings, `“${file.name}”`);
    } catch (e) {
      setToast({ kind: 'error', text: `Could not open “${file.name}”: ${(e as Error).message}` });
    }
  };

  const run = async (label: string, fn: () => Promise<void> | void) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setToast({ kind: 'error', text: `${label} failed: ${(e as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const base = fileBaseName(chart);
  const downloads: { label: string; note: string; action: () => Promise<void> | void; divider?: boolean }[] = [
    {
      label: 'Markdown (.md)',
      note: 'Exact drawing, embedded as an image. Works in most Markdown-to-PDF apps.',
      action: async () => downloadBlob(await exportMarkdown(layout, chart, 'image'), `${base}.md`),
    },
    {
      label: 'Markdown (.md), inline SVG',
      note: 'Exact drawing as SVG markup, for apps that allow HTML but not data images.',
      action: async () => downloadBlob(await exportMarkdown(layout, chart, 'inline-svg'), `${base}.md`),
    },
    {
      label: 'Markdown (.md), Mermaid code only',
      note: 'Your app draws it with Mermaid’s own layout, so placement will differ.',
      action: async () => downloadBlob(await exportMarkdown(layout, chart, 'mermaid'), `${base}.md`),
    },
    {
      label: 'SVG (vector)',
      note: 'Scales to any size without losing quality.',
      action: async () => downloadBlob(await exportSvg(layout, chart), `${base}.svg`),
      divider: true,
    },
    {
      label: 'PNG (high resolution)',
      note: '3× resolution image.',
      action: async () => downloadBlob(await exportPng(layout, chart), `${base}.png`),
    },
    {
      label: 'PDF (vector)',
      note: 'One page sized to the chart, text kept as text.',
      action: async () => downloadBlob(await exportPdf(layout, chart), `${base}.pdf`),
    },
    {
      label: 'Mermaid code (.mmd)',
      note: 'The chart’s source file.',
      action: () => downloadBlob(exportMermaid(chart), `${base}.mmd`),
      divider: true,
    },
  ];

  const writingCount = useMemo(() => checkChart(chart, writingIgnored).length, [chart, writingIgnored]);
  const dragging = useRef(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const blank = useMemo(() => isBlankChart(chart), [chart]);

  /** A way to start, picked on the start screen. */
  const start = (way: StartWay) => {
    if (way === 'open') {
      fileInput.current?.click();
      return;
    }
    setStartClosed(true);
    setEditorHidden(false);
    setTab(way);
    if (way === 'ai') setAiFocus((n) => n + 1);
    if (way === 'rows') {
      const first = chart.rows[0]?.boxes[0];
      if (first) {
        setSelection({ type: 'box', id: first.id });
        setFocusBox(first.id);
      }
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" aria-label="ChartDesign">
          <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
            <rect x="6" y="1.5" width="10" height="5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <rect x="1.5" y="15.5" width="8" height="5" rx="1.5" fill="none" stroke="#1a7f37" strokeWidth="1.5" />
            <rect x="12.5" y="15.5" width="8" height="5" rx="1.5" fill="none" stroke="#d1242f" strokeWidth="1.5" />
            <path d="M11 6.5v4M5.5 15.5v-5h11v5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <span className="brand-text">ChartDesign</span>
        </div>
        <input
          className="chart-name"
          value={chart.name}
          aria-label="Chart name (used as the file name)"
          title="Chart name (used as the file name)"
          onChange={(e) => apply((c) => ({ ...c, name: e.target.value }), 'name')}
        />
        <div className="toolbar">
          <button type="button" className="ghost icon" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={undo}>
            <Icon name="undo" />
          </button>
          <button type="button" className="ghost icon" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!canRedo} onClick={redo}>
            <Icon name="redo" />
          </button>
          <span className="divider" />
          <button
            type="button"
            className="ghost"
            title="Start a new, empty chart (Undo brings the current one back)"
            onClick={() => {
              // A new chart keeps the terms you added, so they can be set up first.
              reset({ ...emptyChart(), textList: chart.textList, ...(chart.terms ? { terms: chart.terms } : {}) });
              setSelection(null);
              setEditing(null);
              setStartClosed(false);
            }}
          >
            <Icon name="new" /> <span className="btn-text">New</span>
          </button>
          <button
            type="button"
            className="ghost"
            title="Open a .md made here, a Mermaid .mmd file, or a .json chart"
            onClick={() => fileInput.current?.click()}
          >
            <Icon name="open" /> <span className="btn-text">Open</span>
          </button>
          <input
            ref={fileInput}
            type="file"
            // iPad's file picker greys out files whose type it does not know (.mmd), so allow all there.
            accept={IS_IOS ? undefined : '.md,.markdown,.mmd,.mermaid,.txt,.json'}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openFile(f);
              e.target.value = '';
            }}
          />
          <DownloadMenu items={downloads} busy={busy} run={run} />
        </div>
      </header>

      <main
        className={`main${narrow ? ' stacked' : ''}`}
        ref={mainRef}
        style={
          editorHidden
            ? { gridTemplateColumns: '1fr', gridTemplateRows: '1fr' }
            : narrow
              ? { gridTemplateRows: `${split}fr 6px ${1 - split}fr`, gridTemplateColumns: '1fr' }
              : { gridTemplateColumns: `${split}fr 6px ${1 - split}fr` }
        }
        onPointerMove={(e) => {
          if (!dragging.current || !mainRef.current) return;
          const r = mainRef.current.getBoundingClientRect();
          const f = narrow ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
          setSplit(Math.min(0.75, Math.max(0.25, f)));
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => (dragging.current = false)}
      >
        <div className="pane left" hidden={editorHidden}>
          <TabBar
            tab={tab}
            setTab={setTab}
            counts={{ cats: chart.categories?.length ?? 0, writing: writingCount }}
            aiRunning={aiRunning}
          />
          {/* The AI tab stays open behind the others, so a request keeps going while you look elsewhere. */}
          <div className="pane-body" hidden={tab !== 'ai'}>
            <AIPanel
              chart={chart}
              apply={apply}
              undo={undo}
              goTo={setTab}
              focusRequest={aiFocus}
              onRunning={setAiRunning}
              onFinished={(text, error) => {
                if (tabRef.current !== 'ai' || hiddenRef.current) setToast({ kind: error ? 'error' : 'info', text });
              }}
            />
          </div>
          {tab !== 'ai' && (
            <div className="pane-body">
              {tab === 'rows' ? (
                <EditorPanel
                  chart={chart}
                  apply={apply}
                  selection={selection}
                  select={select}
                  focusBox={focusBox}
                  setFocusBox={setFocusBox}
                />
              ) : tab === 'nl' ? (
                <NaturalLanguagePanel chart={chart} apply={apply} onAI={() => setTab('ai')} />
              ) : tab === 'cats' ? (
                <CategoriesPanel chart={chart} apply={apply} />
              ) : tab === 'texts' ? (
                <TermsPanel chart={chart} apply={apply} />
              ) : tab === 'writing' ? (
                <WritingPanel chart={chart} apply={apply} select={select} />
              ) : (
                <MermaidPanel chart={chart} onImport={(c, w) => importChart(c, w, 'Mermaid code')} />
              )}
            </div>
          )}
        </div>
        <div
          className="splitter"
          hidden={editorHidden}
          role="separator"
          aria-orientation={narrow ? 'horizontal' : 'vertical'}
          title="Drag to resize"
          onPointerDown={(e) => {
            e.preventDefault();
            dragging.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            dragging.current = false;
            (e.target as HTMLElement).releasePointerCapture(e.pointerId);
          }}
          onDoubleClick={() => setSplit(0.5)}
        />
        <div className="pane right">
          <PreviewPanel
            chart={chart}
            layout={layout}
            apply={apply}
            selection={selection}
            select={select}
            editing={editing}
            setEditing={setEditing}
            editorHidden={editorHidden}
            onToggleEditor={() => setEditorHidden(!editorHidden)}
          />
          {blank && !startClosed && <StartScreen onPick={start} onClose={() => setStartClosed(true)} />}
        </div>
      </main>

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          <div className="toast-text">{toast.text}</div>
          {toast.detail && (
            <ul>
              {toast.detail.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
          <button type="button" className="ghost icon" aria-label="Dismiss" onClick={() => setToast(null)}>
            <Icon name="x" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Closes a popup on a tap outside it or on Escape. */
function usePopup() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, ref };
}

const MAIN_TABS: { id: Tab; label: string; icon: IconName; title: string }[] = [
  { id: 'ai', label: 'AI', icon: 'sparkle', title: 'Make a chart from a paragraph of your notes' },
  { id: 'rows', label: 'Build', icon: 'build', title: 'Rows, boxes and arrows, one by one' },
  { id: 'nl', label: 'Lines', icon: 'lines', title: 'Type the chart as lines, like “Stress → Cortisol”' },
  { id: 'cats', label: 'Categories', icon: 'tag', title: 'Colour boxes by what part of the chart they belong to' },
  { id: 'texts', label: 'Terms', icon: 'list', title: 'The chart’s words, what each stands for and other names for it' },
];
const MORE_TABS: { id: Tab; label: string; icon: IconName; note: string }[] = [
  { id: 'writing', label: 'Writing', icon: 'pen', note: 'Check the spelling and wording in the boxes and labels.' },
  { id: 'mermaid', label: 'Mermaid code', icon: 'code', note: 'The chart as Mermaid code, to copy or to paste in.' },
];

function TabBar({
  tab,
  setTab,
  counts,
  aiRunning,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  counts: Partial<Record<Tab, number>>;
  aiRunning: boolean;
}) {
  const { open, setOpen, ref } = usePopup();
  const more = MORE_TABS.find((t) => t.id === tab);
  // The More button counts what its tabs count (the Writing check's slips), or the open one's.
  const moreCount = more ? counts[more.id] : MORE_TABS.reduce((n, t) => n + (counts[t.id] ?? 0), 0);
  return (
    <nav className="tabs" role="tablist" aria-label="Editor">
      {MAIN_TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          className={tab === t.id ? 'on' : ''}
          title={t.title}
          onClick={() => setTab(t.id)}
        >
          <span className="tab-icon">
            <Icon name={t.icon} size={18} />
            {t.id === 'ai' && aiRunning && <span className="tab-busy" aria-hidden />}
          </span>
          <span className="tab-label">
            {t.label}
            {!!counts[t.id] && <span className="tab-count">{counts[t.id]}</span>}
          </span>
        </button>
      ))}
      <div className="menu tab-more" ref={ref}>
        <button
          type="button"
          role="tab"
          aria-selected={!!more}
          aria-haspopup="menu"
          aria-expanded={open}
          className={more ? 'on' : ''}
          title="More: writing check, Mermaid code"
          onClick={() => setOpen(!open)}
        >
          <span className="tab-icon">
            <Icon name={more?.icon ?? 'more'} size={18} />
          </span>
          <span className="tab-label">
            {more?.label ?? 'More'}
            {!!moreCount && <span className="tab-count">{moreCount}</span>}
          </span>
        </button>
        {open && (
          <div className="menu-list right" role="menu">
            {MORE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  setOpen(false);
                  setTab(t.id);
                }}
              >
                <span className="menu-label">
                  {t.label}
                  {!!counts[t.id] && <span className="tab-count">{counts[t.id]}</span>}
                </span>
                <span className="menu-note">{t.note}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}

function DownloadMenu({
  items,
  busy,
  run,
}: {
  items: { label: string; note: string; action: () => Promise<void> | void; divider?: boolean }[];
  busy: string | null;
  run: (label: string, fn: () => Promise<void> | void) => Promise<void>;
}) {
  const { open, setOpen, ref } = usePopup();
  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="primary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={busy ? 'Preparing…' : 'Download'}
        onClick={() => setOpen(!open)}
        disabled={!!busy}
      >
        <Icon name="download" /> <span className="btn-text">{busy ? 'Preparing…' : 'Download'}</span>
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={`menu-item${it.divider ? ' divided' : ''}`}
              onClick={() => {
                setOpen(false);
                run(it.label, it.action);
              }}
            >
              <span className="menu-label">{it.label}</span>
              <span className="menu-note">{it.note}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

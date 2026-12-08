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
import { capitalizeChart, readKeepCase, setKeepCase } from './model/capitals';
import { indexChart, joinOf, normalize } from './model/graph';
import { emptyChart, findBox, isEmptyChart, isSideBox, removeArrow, removeBox, removeJoin, updateBoxText } from './model/ops';
import { addLink, canArrow, removeItem } from './model/outline';
import { presetChart } from './model/presets';
import { DEFAULT_SETTINGS, type Chart } from './model/types';
import { AISettings } from './ui/AISettings';
import { CapsHint, useCapsField } from './ui/CapsHint';
import { Icon, usePopup, type IconName, type Linking, type Selection } from './ui/controls';
import { useChartHistory, type Finish } from './ui/history';
import { MermaidCode } from './ui/MermaidPanel';
import { AskBox } from './ui/AskBox';
import { StylePanel } from './ui/StylePanel';
import { WritingPanel } from './ui/WritingPanel';
import { useWritingIgnore } from './ui/writingIgnore';
import { checkChart } from './model/writing';
import { StartScreen } from './ui/PresetPicker';
import { PreviewPanel } from './ui/PreviewPanel';
import { SaveCheck } from './ui/SaveCheck';
import { TermsPanel } from './ui/TermsPanel';
import { readTerms } from './model/terms';
import { API_KEY_STORE, FORMAT_CHECK_STORE, NAME_STORE, OLD_KEY_STORES, TAB_STORE, useCaseStyle, useStored, writeStored } from './ui/stored';
import { useAutoName } from './ui/useAutoName';
import { readClipboard } from './ui/clipboard';
import { shownMarks, useAsk } from './ui/useAsk';
import { PictureStatus, usePicture } from './ui/usePicture';
import { SideChartEditor } from './ui/SideChartEditor';
import type { ShowLevel } from './ui/write/fold';
import { WritePanel } from './ui/write/WritePanel';
import { inPage, PAGE_KEY } from './page';

const STORAGE_KEY = 'chartdesign:chart:v1';

/** The tabs, and the view opened from the menu. */
type Tab = 'write' | 'terms' | 'style' | 'writing';
const TABS: Tab[] = ['write', 'terms', 'style', 'writing'];
/** Tabs of earlier versions, and where what they held is now (the Mermaid code is under Save; the List's chart is in Write). */
const OLD_TABS: Record<string, Tab> = {
  list: 'write',
  ai: 'write',
  rows: 'write',
  nl: 'write',
  lines: 'write',
  mermaid: 'write',
  cats: 'style',
  texts: 'terms',
};

function loadTab(): Tab {
  try {
    const t = localStorage.getItem(TAB_STORE) ?? '';
    if (TABS.includes(t as Tab)) return t as Tab;
    if (OLD_TABS[t]) return OLD_TABS[t];
  } catch {
    /* no storage */
  }
  return 'write';
}

/** A new chart: one empty box, no terms. */
function blankChart(): Chart {
  const c = emptyChart();
  return updateBoxText(c, c.rows[0].boxes[0].id, '');
}

/**
 * The chart saved in this browser, and whether there is one: a saved chart
 * with nothing written in it counts as none, so the Start screen opens again.
 */
function loadSaved(): { chart: Chart; saved: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const c = JSON.parse(raw) as Chart;
      if (c && c.version === 1 && Array.isArray(c.rows) && c.rows.length) {
        const chart = normalize({
          ...c,
          settings: { ...DEFAULT_SETTINGS, ...c.settings, boxStyle: { ...DEFAULT_SETTINGS.boxStyle, ...c.settings?.boxStyle } },
          nl: readNaturalText(c.nl),
          terms: readTerms(c.terms),
          keepCase: readKeepCase(c.keepCase),
        });
        return { chart, saved: !isEmptyChart(chart) };
      }
    }
  } catch {
    /* ignore a broken save */
  }
  return { chart: blankChart(), saved: false };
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

type Toast = {
  kind: 'info' | 'error';
  text: string;
  detail?: string[];
  action?: { label: string; run: () => void };
  /** About the last change: it goes as soon as the chart changes again, so its Undo takes back that change only. */
  lastChange?: boolean;
};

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
  const [opening] = useState(loadSaved);
  // Every change is finished in the capital letters chosen; the chart opened too, so one saved in the other style is written in this one.
  const [caseStyle] = useCaseStyle();
  const styleRef = useRef(caseStyle);
  const [finish] = useState(() => {
    const f: Finish = (c, finished, before) => capitalizeChart(c, finished, before, styleRef.current);
    return f;
  });
  const { chart, apply, undo, redo, reset, canUndo, canRedo } = useChartHistory(() => opening.chart, finish);
  // Another style chosen (here or in another tab): the open chart is written in it, as one step that Undo takes back.
  useEffect(() => {
    if (styleRef.current === caseStyle) return;
    styleRef.current = caseStyle;
    apply((c) => c);
  }, [caseStyle, apply]);
  const fontsReady = useFontsReady();
  const measure = useMemo(() => createCanvasMeasure(), [fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const layout = useMemo(() => computeLayout(chart, measure), [chart, measure]);

  const [selection, setSelection] = useState<Selection>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** The box whose look the toolbar's All settings asked for, until Write shows it: in the item's panel, or a note box's at its top. */
  const [lookAsk, setLookAsk] = useState<string | null>(null);
  const [focusBox, setFocusBox] = useState<string | null>(null);
  const [tab, setTabState] = useState<Tab>(loadTab);
  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    writeStored(TAB_STORE, t);
  }, []);
  /** The editor is hidden, so the chart has the whole width. */
  const [editorHidden, setEditorHidden] = useState(false);
  /** The arrow being drawn from (or to) a box, until the box at its other end is tapped. */
  const [linking, setLinking] = useState<Linking | null>(null);
  const linkingRef = useRef(linking);
  linkingRef.current = linking;
  /** The items of Write whose sub-items are hidden: kept while the app is open, not in the chart. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [showLevel, setShowLevel] = useState<ShowLevel | null>(null);
  const { ignored: writingIgnored } = useWritingIgnore();
  const [toast, setToast] = useState<Toast | null>(null);
  const [split, setSplit] = useState(0.5);
  const [busy, setBusy] = useState<string | null>(null);
  /** Narrow windows (iPad Split View, phones) stack the halves top and bottom. */
  const narrow = useMediaQuery('(max-width: 640px)');

  const latest = useRef(chart);
  latest.current = chart;
  /** A chart put in place of a blank one with nothing to undo keeps no undo step: there is nothing to go back to. */
  const fresh = useRef(false);
  fresh.current = !canUndo && isEmptyChart(chart);

  /* The AI: the Ask box makes the chart from the notes, or changes it; typed notation is checked as it is written. */
  const [storedKey] = useStored(API_KEY_STORE);
  const apiKey = inPage() ? PAGE_KEY : storedKey;
  const [namePref] = useStored(NAME_STORE);
  /** The chart's name is being typed: the AI does not name it meanwhile. */
  const [naming, setNaming] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const nameCaps = useCapsField(chart.name, nameRef);
  const [aiSettings, setAiSettings] = useState(false);
  /** The format chosen under Save: the check before saving is open for it. */
  const [saveCheck, setSaveCheck] = useState<SaveItem | null>(null);
  const [formatPref] = useStored(FORMAT_CHECK_STORE);
  /** The Start screen is open: on the first visit (nothing saved), and from ⋯ → New chart…. */
  const [choosing, setChoosing] = useState(!opening.saved);
  /** The first visit: no chart to go back to, so the Start screen has no Close. */
  const [firstVisit, setFirstVisit] = useState(!opening.saved);
  const closeStart = useCallback(() => {
    setChoosing(false);
    setFirstVisit(false);
  }, []);
  /** The cursor goes to the Ask box's notes, or to the Mermaid code to paste (From notes, Paste Mermaid code). */
  const [notesFocus, setNotesFocus] = useState(false);
  const [pasteFocus, setPasteFocus] = useState(false);
  /** The Mermaid code window is open (Save → Mermaid code…, Start → Paste Mermaid code). */
  const [codeOpen, setCodeOpen] = useState(false);
  // A key saved for the earlier AI provider is not sent anywhere else.
  useEffect(() => OLD_KEY_STORES.forEach((k) => writeStored(k, '')), []);
  const ask = useAsk({
    chart,
    apply,
    apiKey,
    style: caseStyle,
    onNoKey: () => setAiSettings(true),
    onStart: () => {
      setEditorHidden(false);
      setTab('write');
      // The main list is the one made again.
      setBeside(null);
      setSelection(null);
      setEditing(null);
      setLinking(null);
    },
  });
  const asking = ask.run.state === 'running';
  /** What the AI's last answer changed, while the chart is still the one it made. */
  const marks = shownMarks(ask.run, chart);
  const pictureInput = useRef<HTMLInputElement>(null);
  const picture = usePicture({
    chart,
    apiKey,
    onMade: (made, problems) => {
      startChart(made);
      const n = made.rows.reduce((k, r) => k + r.boxes.length, 0);
      setToast({
        kind: 'info',
        text: `Made “${made.name}” from the picture: ${n} ${n === 1 ? 'box' : 'boxes'}, ${made.arrows.length} ${made.arrows.length === 1 ? 'arrow' : 'arrows'}. Check it against the picture; Undo brings back the chart before.`,
        detail: problems.length ? problems : undefined,
      });
    },
  });
  /** Opens the picture picker (Photos, the camera or Files on iPad); without a key, the AI settings first. */
  const choosePicture = () => {
    closeStart();
    if (!apiKey) {
      setAiSettings(true);
      setToast({ kind: 'info', text: 'Add your OpenAI API key first: the AI reads the picture. Then choose the picture again.' });
      return;
    }
    // The editor shows how reading the picture goes.
    setEditorHidden(false);
    pictureInput.current?.click();
  };
  /** What the Start screen says about the clipboard (empty, refused, Mermaid code that does not read). */
  const [clipNote, setClipNote] = useState<string | undefined>();
  /** Text from the clipboard was made the notes of a new chart: Ask runs once that chart has rendered. */
  const [pendingAsk, setPendingAsk] = useState(false);
  const autoName = useAutoName({ chart, apply, apiKey, enabled: namePref !== 'off', paused: asking || naming });

  // Drop a selection that no longer exists (after undo, delete, …).
  useEffect(() => {
    if (editing && !findBox(chart, editing)) setEditing(null);
    if (linking && !findBox(chart, linking.id)) setLinking(null);
    if (!selection) return;
    const exists =
      selection.type === 'box'
        ? !!findBox(chart, selection.id)
        : selection.type === 'join'
          ? !!joinOf(indexChart(chart), selection.id)
          : chart.arrows.some((a) => a.id === selection.id);
    if (!exists) setSelection(null);
  }, [chart, selection, editing, linking]);

  // Ask reads the chart as rendered, and waits for an Ask stopped just before (it clears itself when its answer arrives).
  useEffect(() => {
    if (!pendingAsk || ask.run.state === 'running') return;
    setPendingAsk(false);
    ask.askNotes();
  }, [pendingAsk, ask]);

  // Autosave, also right away when the page is hidden (tab switch, app switch on iPad).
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
    const t = setTimeout(() => setToast(null), toast.detail?.length ? 12000 : toast.action ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);
  // A notice about the last change, and the chart that change made: it is shown in the same render as that chart.
  const noticeOf = useRef<{ toast: Toast; chart: Chart } | null>(null);
  useEffect(() => {
    if (!toast?.lastChange) noticeOf.current = null;
    else if (noticeOf.current?.toast !== toast) noticeOf.current = { toast, chart };
    else if (noticeOf.current.chart !== chart) setToast(null);
  }, [toast, chart]);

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
      if (e.key === 'Escape' && linkingRef.current) {
        setLinking(null);
        return;
      }
      const t = e.target as HTMLElement;
      const typing = t.closest('input, textarea, select, [contenteditable]');
      // In a dialog or a menu, and on a button or a link, the keys belong to it, not to the chart's selection behind it.
      if (typing || t.closest('[role="dialog"], [role="menu"], button, a[href], summary')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        if (selection.type === 'box') apply((c) => (isSideBox(c, selection.id) ? removeBox(c, selection.id) : removeItem(c, selection.id)));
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

  /**
   * Draws the arrow being drawn: to `target`, or from it when the arrow comes
   * in to the box it was started at; then selects the new arrow, or goes back
   * to that box.
   */
  const linkTo = useCallback(
    (target: string) => {
      const l = linkingRef.current;
      const c = latest.current;
      if (!l || target === l.id) return;
      const [from, to] = l.way === 'in' ? [target, l.id] : [l.id, target];
      const t = canArrow(c, from, to);
      if (!t.ok) {
        setToast({
          kind: 'info',
          text: t.why === 'same level' ? 'Those two boxes are on the same level, so no arrow can run between them.' : 'An arrow already joins those two boxes that way.',
        });
        return;
      }
      const next = addLink(c, from, to);
      const made = next.arrows.find((a) => !c.arrows.some((o) => o.id === a.id));
      apply(() => next);
      setLinking(null);
      setSelection(made && l.way === 'out' ? { type: 'arrow', id: made.id } : { type: 'box', id: l.id });
    },
    [apply],
  );
  // While an arrow is being drawn, a box tapped on the chart is where it goes.
  const select = useCallback(
    (s: Selection) => {
      if (linkingRef.current && s?.type === 'box' && !isSideBox(latest.current, s.id)) linkTo(s.id);
      else {
        // Something of the main chart picked on the chart: back to its list.
        if (s) setBeside(null);
        setSelection(s);
      }
    },
    [linkTo],
  );
  /** The flow chart beside an arrow being edited, with the last of its boxes tapped (or made). */
  const [beside, setBeside] = useState<{ arrowId: string; tap: { id?: string; type?: boolean; n: number } } | null>(null);
  const openBeside = useCallback((arrowId: string, boxId?: string, type = !!boxId) => {
    setSelection(null);
    setEditing(null);
    setLinking(null);
    setBeside({ arrowId, tap: { id: boxId, type, n: Date.now() + Math.random() } });
    // It opens over Write's list.
    setTab('write');
    setEditorHidden(false);
  }, [setTab]);
  const closeBeside = useCallback(() => setBeside(null), []);

  /** From the clipboard: a picture is read, Mermaid code is opened, text becomes the notes of a new chart. */
  const fromClipboard = async () => {
    setClipNote(undefined);
    // Read in the tap itself: iPad Safari refuses it after any await.
    const clip = await readClipboard(navigator.clipboard);
    if (clip.kind === 'picture') {
      closeStart();
      if (!apiKey) {
        setAiSettings(true);
        setToast({ kind: 'info', text: 'Add your OpenAI API key first: the AI reads the picture. Then tap From the clipboard again.' });
        return;
      }
      setEditorHidden(false);
      void picture.read(clip.blob);
    } else if (clip.kind === 'mermaid') {
      try {
        const res = fromMermaid(clip.code);
        closeStart();
        importChart(res.chart, res.warnings, 'The Mermaid code from the clipboard');
      } catch (e) {
        setClipNote(`The Mermaid code on the clipboard could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (clip.kind === 'notes') {
      picture.stop();
      startChart({ ...blankChart(), notes: clip.text });
      if (apiKey) setPendingAsk(true);
      else {
        setAiSettings(true);
        setToast({ kind: 'info', text: 'The text is in the chart’s notes. Add your OpenAI API key, then tap Ask: the AI makes the chart from it.' });
      }
    } else if (clip.kind === 'empty') {
      setClipNote('The clipboard is empty. Copy some text or a picture, then tap From the clipboard again.');
    } else if (clip.kind === 'unusable') {
      setClipNote('Safari only passes pictures to a web page as PNG, like screenshots. For a photo, tap From a picture and choose it there.');
    } else {
      setClipNote(
        'The clipboard could not be read. If the iPad shows Paste, tap it. Or paste into From notes or Paste Mermaid code; for a picture, use From a picture.',
      );
    }
  };

  const importChart = (next: Chart, warnings: string[], what: string) => {
    ask.stop();
    picture.stop();
    setBeside(null);
    reset(next, fresh.current);
    autoName.reset();
    ask.dismiss();
    setSelection(null);
    setEditing(null);
    setLinking(null);
    setFolded(new Set());
    setShowLevel(null);
    setTab('write');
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
        importChart(normalize({ ...c, nl: readNaturalText(c.nl), terms: readTerms(c.terms), keepCase: readKeepCase(c.keepCase) }), [], `“${file.name}”`);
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

  /** A download, named after the chart: a chart with boxes but no name yet is named first. */
  const save = (label: string, action: (c: Chart) => Promise<void> | void) =>
    run(label, async () => {
      await autoName.ready();
      await action(latest.current);
    });
  /** The drawing of the chart being saved: the chart as it is then, with what the check at Save changed. */
  const layoutOf = (c: Chart) => (c === chart ? layout : computeLayout(c, measure));
  const downloads: SaveItem[] = [
    {
      label: 'Markdown (.md)',
      note: 'Exact drawing, embedded as an image. Works in most Markdown-to-PDF apps.',
      action: async (c) => downloadBlob(await exportMarkdown(layoutOf(c), c, 'image'), `${fileBaseName(c)}.md`),
    },
    {
      label: 'Markdown (.md), inline SVG',
      note: 'Exact drawing as SVG markup, for apps that allow HTML but not data images.',
      action: async (c) => downloadBlob(await exportMarkdown(layoutOf(c), c, 'inline-svg'), `${fileBaseName(c)}.md`),
    },
    {
      label: 'Markdown (.md), Mermaid code only',
      note: 'Your app draws it with Mermaid’s own layout, so placement will differ.',
      action: async (c) => downloadBlob(await exportMarkdown(layoutOf(c), c, 'mermaid'), `${fileBaseName(c)}.md`),
    },
    {
      label: 'SVG (vector)',
      note: 'Scales to any size without losing quality.',
      action: async (c) => downloadBlob(await exportSvg(layoutOf(c), c), `${fileBaseName(c)}.svg`),
      divider: true,
    },
    {
      label: 'PNG (high resolution)',
      note: '3× resolution image.',
      action: async (c) => downloadBlob(await exportPng(layoutOf(c), c), `${fileBaseName(c)}.png`),
    },
    {
      label: 'PDF (vector)',
      note: 'One page sized to the chart, text kept as text.',
      action: async (c) => downloadBlob(await exportPdf(layoutOf(c), c), `${fileBaseName(c)}.pdf`),
    },
    {
      label: 'Mermaid code…',
      note: 'Show, copy or edit the chart’s code; or paste code in to open it.',
      open: () => setCodeOpen(true),
      divider: true,
    },
    {
      label: inPage() ? 'Mermaid code (.txt)' : 'Mermaid code (.mmd)',
      note: 'The chart’s source file.',
      action: (c) => downloadBlob(exportMermaid(c), `${fileBaseName(c)}.mmd`),
    },
  ];

  const writingCount = useMemo(() => checkChart(chart, writingIgnored).length, [chart, writingIgnored]);
  const dragging = useRef(false);
  const mainRef = useRef<HTMLDivElement>(null);

  /** Puts a new chart in place of this one (Undo brings this one back). */
  function startChart(next: Chart, focus?: string) {
    closeStart();
    ask.stop();
    setBeside(null);
    reset(next, fresh.current);
    autoName.reset();
    ask.dismiss();
    setSelection(null);
    setEditing(null);
    setLinking(null);
    setFolded(new Set());
    setShowLevel(null);
    setTab('write');
    setEditorHidden(false);
    if (focus) setFocusBox(focus);
  }
  /** Starts a new chart: an empty one, or a preset with sample text to type over. */
  const newChart = (presetId: string | null) => {
    picture.stop();
    startChart((presetId && presetChart(presetId)) || blankChart(), 'n1');
  };
  const extra = EXTRA_VIEWS.find((v) => v.id === tab);
  /** Says which arrows the last change took away, with Undo: from Write, or from the Write list of a flow chart beside. */
  const notice = (text: string) => setToast({ kind: 'info', text, action: { label: 'Undo', run: undo }, lastChange: true });
  /** Ask AI, at the top of Write's list. */
  const askBox = (
    <AskBox
      chart={chart}
      apply={apply}
      undo={undo}
      ask={ask}
      hasKey={!!apiKey}
      onSettings={() => setAiSettings(true)}
      onPicture={choosePicture}
      focusNotes={notesFocus}
      onNotesFocused={() => setNotesFocus(false)}
    />
  );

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
        <div className="chart-name-box">
          <input
            ref={nameRef}
            className={`chart-name${autoName.fresh ? ' fresh' : ''}`}
            value={chart.name}
            aria-label="Chart name (used as the file name)"
            title={autoName.fresh ? 'Named by the AI after what the chart shows. Tap to change it.' : 'Chart name (used as the file name)'}
            onFocus={() => {
              nameCaps.onFocus();
              setNaming(true);
            }}
            onBlur={() => {
              nameCaps.onBlur();
              setNaming(false);
              // Leaving the name finishes it: a single word gets its capital now.
              apply((c) => c);
            }}
            onChange={(e) => {
              nameCaps.onTyped(e.currentTarget);
              apply((c) => ({ ...c, name: e.target.value }), 'name');
            }}
          />
          <CapsHint
            typed={nameCaps.typed}
            shown={chart.name}
            className="below"
            onKeep={() => {
              apply((c) => setKeepCase(c, c.name, true, nameCaps.typed));
              nameCaps.forget();
            }}
          />
        </div>
        <div className="toolbar">
          <button type="button" className="ghost icon" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={undo}>
            <Icon name="undo" />
          </button>
          <button type="button" className="ghost icon" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!canRedo} onClick={redo}>
            <Icon name="redo" />
          </button>
          <input
            ref={pictureInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void picture.read(f);
            }}
          />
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
          <span className="divider" />
          <DownloadMenu items={downloads} busy={busy} onChoose={setSaveCheck} onOpen={() => void autoName.ready()} />
          <MoreMenu
            writingCount={writingCount}
            onNew={() => {
              setClipNote(undefined);
              setChoosing(true);
            }}
            onAI={() => setAiSettings(true)}
            onView={(t) => {
              setEditorHidden(false);
              setTab(t);
            }}
          />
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
          <TabBar tab={tab} setTab={setTab} />
          <PictureStatus pic={picture} onSettings={() => setAiSettings(true)} />
          {extra && (
            <div className="view-head">
              <button type="button" className="ghost small" onClick={() => setTab('write')}>
                <Icon name="left" /> Write
              </button>
              <b>{extra.label}</b>
            </div>
          )}
          {tab === 'write' && beside ? (
            <SideChartEditor
              key={beside.arrowId}
              chart={chart}
              apply={apply}
              arrowId={beside.arrowId}
              tap={beside.tap}
              onDone={closeBeside}
              onInfo={(text) => setToast({ kind: 'info', text })}
              onNotice={notice}
            />
          ) : tab === 'write' ? (
            <WritePanel
              chart={chart}
              apply={apply}
              selection={selection}
              // Write's own selections are never the other end of an arrow being drawn: its pick buttons call linkTo.
              select={setSelection}
              focusBox={focusBox}
              setFocusBox={setFocusBox}
              linking={linking}
              setLinking={setLinking}
              onLinkTo={linkTo}
              onSideChart={openBeside}
              lookRequest={lookAsk}
              onLookShown={() => setLookAsk(null)}
              marks={marks}
              folded={folded}
              setFolded={setFolded}
              level={showLevel}
              setLevel={setShowLevel}
              onNotice={notice}
              top={askBox}
            />
          ) : (
            <div className="pane-body">
              {tab === 'terms' ? (
                <TermsPanel chart={chart} apply={apply} />
              ) : tab === 'style' ? (
                <StylePanel chart={chart} apply={apply} />
              ) : (
                <WritingPanel
                  chart={chart}
                  apply={apply}
                  select={select}
                  active={!editing && !naming && !asking && !codeOpen}
                  apiKey={apiKey}
                  enabled={formatPref !== 'off'}
                  onSettings={() => setAiSettings(true)}
                />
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
            besideOpen={beside?.arrowId}
            onBeside={(arrowId, part) => openBeside(arrowId, part, false)}
            picking={!!linking}
            marks={marks}
            onMore={(id) => {
              setSelection({ type: 'box', id });
              // Write shows its look: an item's in its panel, a note box's at the top of the list.
              setTab('write');
              setEditorHidden(false);
              setLookAsk(id);
            }}
          />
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
          {toast.action && (
            <button
              type="button"
              className="small toast-action"
              onClick={() => {
                toast.action!.run();
                setToast(null);
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" className="ghost icon" aria-label="Dismiss" onClick={() => setToast(null)}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {codeOpen && (
        <MermaidCode
          chart={chart}
          apply={apply}
          onImport={(c, w) => {
            importChart(c, w, 'Mermaid code');
            setCodeOpen(false);
          }}
          focusPaste={pasteFocus}
          onPasteFocused={() => setPasteFocus(false)}
          onClose={() => setCodeOpen(false)}
        />
      )}
      {saveCheck?.action && (
        <SaveCheck
          label={saveCheck.label}
          format={saveCheck.label.split(' ')[0]}
          chart={chart}
          apply={apply}
          apiKey={apiKey}
          enabled={formatPref !== 'off'}
          onSave={() => {
            const { label, action } = saveCheck;
            setSaveCheck(null);
            if (action) void save(label, action);
          }}
          onClose={() => setSaveCheck(null)}
          onSettings={() => setAiSettings(true)}
        />
      )}
      {aiSettings && <AISettings apply={apply} onClose={() => setAiSettings(false)} />}
      {choosing && (
        <StartScreen
          measure={measure}
          first={firstVisit}
          onBlank={() => newChart(null)}
          onPreset={newChart}
          onPicture={choosePicture}
          onClipboard={() => void fromClipboard()}
          clipNote={clipNote}
          onNotes={() => {
            picture.stop();
            startChart(blankChart());
            setNotesFocus(true);
          }}
          onOpenFile={() => {
            closeStart();
            fileInput.current?.click();
          }}
          onPasteCode={() => {
            closeStart();
            setCodeOpen(true);
            setPasteFocus(true);
          }}
          onClose={closeStart}
        />
      )}
    </div>
  );
}

/** Closes a popup on a tap outside it or on Escape. */
const MAIN_TABS: { id: Tab; label: string; icon: IconName; title: string }[] = [
  { id: 'write', label: 'Write', icon: 'pen', title: 'Write the chart as a list: a line one level in gets an arrow from the line above' },
  { id: 'terms', label: 'Terms', icon: 'tag', title: 'The chart’s words, what each stands for and other names for it' },
  { id: 'style', label: 'Style', icon: 'look', title: 'Text sizes, and categories that colour the boxes' },
];
const EXTRA_VIEWS: { id: Tab; label: string; note: string }[] = [
  { id: 'writing', label: 'Check the writing', note: 'Spelling and wording in the boxes and labels.' },
];

/** A Save menu item: a download, or a window to open (`open`). */
type SaveItem = { label: string; note: string; action?: (c: Chart) => Promise<void> | void; open?: () => void; divider?: boolean };

function TabBar({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  return (
    <nav className="tabs" role="tablist" aria-label="Editor">
      {MAIN_TABS.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} title={t.title} onClick={() => setTab(t.id)}>
          <Icon name={t.icon} size={17} />
          <span className="tab-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

/** The rarely needed things: a new chart, and the other views of the chart. */
function MoreMenu({
  writingCount,
  onNew,
  onView,
  onAI,
}: {
  writingCount: number;
  onNew: () => void;
  onView: (t: Tab) => void;
  onAI: () => void;
}) {
  const { open, setOpen, ref } = usePopup();
  const item = (label: string, note: string, action: () => void, opts: { divided?: boolean; count?: number } = {}) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      className={`menu-item${opts.divided ? ' divided' : ''}`}
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      <span className="menu-label">
        {label}
        {!!opts.count && <span className="tab-count">{opts.count}</span>}
      </span>
      <span className="menu-note">{note}</span>
    </button>
  );
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="ghost icon" aria-haspopup="menu" aria-expanded={open} aria-label="More" title="More: new chart, other views, AI settings" onClick={() => setOpen(!open)}>
        <Icon name="more" size={18} />
        {writingCount > 0 && <span className="dot-badge" aria-hidden />}
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {item('New chart…', 'Start empty, from notes, a picture, a file or pasted code, or from a preset. Undo brings this one back.', onNew)}
          {EXTRA_VIEWS.map((v, i) => item(v.label, v.note, () => onView(v.id), { divided: i === 0, count: v.id === 'writing' ? writingCount : 0 }))}
          {item('AI settings…', inPage() ? 'Claude for Ask AI, chart names and the notation check.' : 'Your OpenAI key for Ask AI, and the notation check.', onAI, { divided: true })}
        </div>
      )}
    </div>
  );
}

function DownloadMenu({
  items,
  busy,
  onChoose,
  onOpen,
}: {
  items: SaveItem[];
  busy: string | null;
  /** A format to save as was chosen: the check before saving opens. */
  onChoose: (it: SaveItem) => void;
  /** The menu opened: a chart without a name gets one while a format is chosen. */
  onOpen: () => void;
}) {
  const { open, setOpen, ref } = usePopup();
  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="primary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={busy ? 'Saving…' : 'Save'}
        title="Save the chart as a file"
        onClick={() => {
          if (!open) onOpen();
          setOpen(!open);
        }}
        disabled={!!busy}
      >
        <Icon name="download" /> <span className="btn-text">{busy ? 'Saving…' : 'Save'}</span>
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
                if (it.open) it.open();
                else if (it.action) onChoose(it);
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

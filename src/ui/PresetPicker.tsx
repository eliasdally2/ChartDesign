import { useEffect, useMemo, useRef, type JSX, type Ref } from 'react';
import { computeLayout } from '../layout/layout';
import type { Measure } from '../layout/text';
import { PRESETS, presetChart } from '../model/presets';
import { buildScene, sceneToSvg } from '../render/scene';
import { Icon } from './controls';

/**
 * A preset drawn small: the chart itself, laid out by the app, with its words
 * left out so that the shape is what shows.
 */
function thumb(id: string, measure: Measure): string {
  const chart = presetChart(id);
  if (!chart) return '';
  const bare = {
    ...chart,
    rows: chart.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => ({ ...b, text: '' })) })),
    arrows: chart.arrows.map((a) => ({ ...a, label: '', line: { ...a.line, width: 2.5 } })),
    settings: { ...chart.settings, boxStyle: { ...chart.settings.boxStyle, strokeWidth: 2.5 } },
  };
  return sceneToSvg(buildScene(computeLayout(bare, measure)), { background: null });
}

/** The drawings of the ways in: one shape each, in the presets' small size. */
const WAY_ART: Record<string, JSX.Element> = {
  blank: <rect x="30" y="16" width="60" height="28" rx="6" fill="#ffffff" stroke="#111111" strokeWidth="1.5" strokeDasharray="4 3" />,
  notes: (
    <g fill="none" stroke="#111111" strokeWidth="1.6" strokeLinecap="round">
      <rect x="36" y="6" width="48" height="48" rx="5" />
      <path d="M44 18h32M44 26h32M44 34h32M44 42h20" />
    </g>
  ),
  picture: (
    <g fill="none" stroke="#111111" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      <rect x="30" y="8" width="60" height="44" rx="5" />
      <circle cx="45" cy="22" r="4.5" />
      <path d="M32 47l17-15 10 9 12-13 17 19" />
    </g>
  ),
  clipboard: (
    <g fill="none" stroke="#111111" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      <rect x="36" y="9" width="48" height="45" rx="5" />
      <rect x="49" y="4" width="22" height="10" rx="3" fill="#ffffff" />
      <path d="M45 28h30M45 36h30M45 44h18" />
    </g>
  ),
  file: (
    <g fill="none" stroke="#111111" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M28 14h22l6 6h36v30H28z" />
      <path d="M28 24h64" />
    </g>
  ),
  code: (
    <g fill="none" stroke="#111111" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d="M46 18l-12 12 12 12M74 18l12 12-12 12M64 14l-8 32" />
    </g>
  ),
};

function Tile({ art, name, use, onClick, btnRef }: { art: JSX.Element | string; name: string; use: string; onClick: () => void; btnRef?: Ref<HTMLButtonElement> }) {
  // A way in is drawn as a small sign; a preset as its shape, larger.
  const way = typeof art !== 'string';
  return (
    <button ref={btnRef} type="button" className={way ? 'preset way' : 'preset'} onClick={onClick}>
      {typeof art === 'string' ? (
        <span className="preset-thumb" aria-hidden dangerouslySetInnerHTML={{ __html: art }} />
      ) : (
        <span className="preset-thumb blank" aria-hidden>
          <svg viewBox="0 0 120 60" width="120" height="60">
            {art}
          </svg>
        </span>
      )}
      <span className="preset-name">{name}</span>
      <span className="preset-use">{use}</span>
    </button>
  );
}

/**
 * The Start screen: every way to begin a chart (empty, from notes, from a
 * picture, from the clipboard, from a file or from Mermaid code), then the presets, each shown
 * with a drawing of its shape and a line on what it is for. It opens on the
 * first visit (`first`: there is no chart to go back to, so it has no Close,
 * and closing it is Blank) and from ⋯ → New chart….
 */
export function StartScreen({
  measure,
  onBlank,
  onPreset,
  onPicture,
  onNotes,
  onOpenFile,
  onPasteCode,
  onClipboard,
  clipNote,
  onClose,
  first,
}: {
  measure: Measure;
  onBlank: () => void;
  onPreset: (presetId: string) => void;
  /** A chart from a picture of one: the file picker opens from this tap. */
  onPicture: () => void;
  /** A blank chart, with the cursor in the Ask AI box's notes. */
  onNotes: () => void;
  /** A .md, .mmd or .json file: the file picker opens from this tap. */
  onOpenFile: () => void;
  /** Mermaid code pasted in. */
  onPasteCode: () => void;
  /** A chart from what is on the clipboard: it is read from this tap. */
  onClipboard: () => void;
  /** What went wrong with the clipboard (empty, refused), under the ways in. */
  clipNote?: string;
  onClose: () => void;
  first: boolean;
}) {
  const blank = useRef<HTMLButtonElement>(null);
  const thumbs = useMemo(() => PRESETS.map((p) => thumb(p.id, measure)), [measure]);
  const close = first ? onBlank : onClose;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [close]);
  useEffect(() => blank.current?.focus(), []);

  return (
    <div
      className="dialog-back"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog wide start-screen" role="dialog" aria-modal="true" aria-label="New chart">
        <header className="dialog-head">
          <Icon name="plus" />
          <b>New chart</b>
          <span className="spacer" />
          {!first && (
            <button type="button" className="ghost icon" aria-label="Close" onClick={onClose}>
              <Icon name="x" />
            </button>
          )}
        </header>
        <div className="dialog-body">
          <p className="hint">
            {first
              ? 'How do you want to begin? You can start another chart any time from ⋯ → New chart.'
              : 'Start a new chart in place of this one. Undo brings this one back.'}
          </p>
          <div className="preset-grid">
            <Tile btnRef={blank} art={WAY_ART.blank} name="Blank" use="One empty box. Type the list: an item under another gets an arrow from it." onClick={onBlank} />
            <Tile art={WAY_ART.notes} name="From notes" use="Paste or write your notes, then tap Ask: the AI makes the chart from them." onClick={onNotes} />
            <Tile
              art={WAY_ART.picture}
              name="From a picture"
              use="A photo or screenshot of a chart, from a book, slides or your notes. The AI reads it into a chart you can edit."
              onClick={onPicture}
            />
            <Tile art={WAY_ART.clipboard} name="From the clipboard" use="Copy text or a picture anywhere, then tap here." onClick={onClipboard} />
            <Tile art={WAY_ART.file} name="Open a file" use="A .md made here, a Mermaid .mmd file, or a .json chart." onClick={onOpenFile} />
            <Tile art={WAY_ART.code} name="Paste Mermaid code" use="A Mermaid flowchart from another app or a web page." onClick={onPasteCode} />
          </div>
          {clipNote && (
            <p className="start-note" role="status">
              {clipNote}
            </p>
          )}
          <h3 className="start-head">Or a shape to type over</h3>
          <div className="preset-grid">
            {PRESETS.map((p, i) => (
              <Tile key={p.id} art={thumbs[i]} name={p.name} use={p.use} onClick={() => onPreset(p.id)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

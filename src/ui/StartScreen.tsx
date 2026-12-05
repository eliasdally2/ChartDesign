import { Icon, type IconName } from './controls';

export type StartWay = 'ai' | 'nl' | 'rows' | 'open';

const WAYS: { way: StartWay; icon: IconName; title: string; text: string }[] = [
  { way: 'ai', icon: 'sparkle', title: 'From your notes', text: 'Paste a paragraph; Claude finds the causes and effects and draws them.' },
  { way: 'nl', icon: 'lines', title: 'Type lines', text: 'One connection per line, like “Stress → Cortisol”.' },
  { way: 'rows', icon: 'build', title: 'Box by box', text: 'Add rows and boxes, and draw arrows between them.' },
  { way: 'open', icon: 'open', title: 'Open a file', text: 'A .md made here, a Mermaid .mmd file or a .json chart.' },
];

/** Shown over an empty chart: the ways to start one. */
export function StartScreen({ onPick, onClose }: { onPick: (way: StartWay) => void; onClose: () => void }) {
  return (
    <div className="start-screen" role="region" aria-label="Start a chart">
      <div className="start-card">
        <h2>Start your flowchart</h2>
        <div className="start-ways">
          {WAYS.map((w) => (
            <button key={w.way} type="button" className={`start-way${w.way === 'ai' ? ' main' : ''}`} onClick={() => onPick(w.way)}>
              <Icon name={w.icon} size={22} />
              <b>{w.title}</b>
              <span>{w.text}</span>
            </button>
          ))}
        </div>
        <button type="button" className="ghost small" onClick={onClose}>
          Close and show the empty chart
        </button>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AIErrorCode, Progress } from '../ai/client';
import { chartFromPicture } from '../ai/picture';
import type { Chart } from '../model/types';
import { Icon } from './controls';

/** The longest side a picture is sent at: enough to read small print, small enough to send quickly. */
const MAX_SIDE = 2048;

/**
 * The picture as a JPEG data URL, made smaller when it is large. A picture
 * with see-through parts gets a white background, as on a page.
 */
export async function pictureData(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot read the picture.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch (e) {
    throw new Error(e instanceof Error && e.message.includes('browser') ? e.message : 'This file could not be opened as a picture. Try a JPEG or PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type PictureRun =
  | { state: 'idle' }
  | { state: 'running'; started: number; progress: Progress; ctrl: AbortController }
  | { state: 'failed'; message: string; code: AIErrorCode };

interface Options {
  chart: Chart;
  apiKey: string;
  /** The chart read from the picture: it takes the place of the chart, as a new chart does. */
  onMade: (chart: Chart, problems: string[]) => void;
}

/** A chart from a picture of one: the picture is read by the AI, and the chart built from its answer. */
export function usePicture(opts: Options) {
  const [run, setRun] = useState<PictureRun>({ state: 'idle' });
  const latest = useRef(opts);
  latest.current = opts;
  const running = useRef<AbortController | null>(null);
  const last = useRef<Blob | null>(null);

  const read = useCallback(async (file: Blob) => {
    running.current?.abort();
    const ctrl = new AbortController();
    running.current = ctrl;
    last.current = file;
    setRun({ state: 'running', started: Date.now(), progress: { phase: 'thinking', connections: 0 }, ctrl });
    try {
      const image = await pictureData(file);
      const { chartFromImage } = await import('../ai/client');
      const res = await chartFromImage(image, {
        apiKey: latest.current.apiKey,
        signal: ctrl.signal,
        onProgress: (progress) => setRun((r) => (r.state === 'running' && r.ctrl === ctrl ? { ...r, progress } : r)),
      });
      // Stopped meanwhile, or another picture was chosen: this answer is not used.
      if (ctrl.signal.aborted || running.current !== ctrl) return;
      setRun({ state: 'idle' });
      latest.current.onMade(chartFromPicture(latest.current.chart, res.read), res.read.problems);
    } catch (e) {
      if (running.current !== ctrl) return;
      const err = e as Error & { code?: AIErrorCode };
      const code: AIErrorCode = err.code ?? 'other';
      setRun(code === 'aborted' || ctrl.signal.aborted ? { state: 'idle' } : { state: 'failed', message: err.message || String(e), code });
    } finally {
      if (running.current === ctrl) running.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setRun({ state: 'idle' });
  }, []);
  const again = useCallback(() => {
    if (last.current) void read(last.current);
  }, [read]);
  const dismiss = useCallback(() => setRun((r) => (r.state === 'running' ? r : { state: 'idle' })), []);
  return { run, read, stop, again, dismiss };
}

/** While a picture is read, and when reading it failed. */
export function PictureStatus({ pic, onSettings }: { pic: ReturnType<typeof usePicture>; onSettings: () => void }) {
  const { run } = pic;
  const [, tick] = useState(0);
  useEffect(() => {
    if (run.state !== 'running') return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [run.state]);
  if (run.state === 'running') {
    const n = run.progress.connections;
    return (
      <div className="ai-status picture-status" role="status">
        <span className="spinner" aria-hidden />
        <span className="ai-status-text">
          {run.progress.phase === 'writing' ? `Reading the picture… ${n} arrow${n === 1 ? '' : 's'} so far` : 'Reading the picture…'}
          <span className="hint"> {Math.round((Date.now() - run.started) / 1000)} s</span>
        </span>
        <button type="button" className="small" onClick={pic.stop}>
          <Icon name="stop" /> Stop
        </button>
      </div>
    );
  }
  if (run.state === 'failed') {
    return (
      <div className="ai-status failed picture-status" role="alert">
        <span className="ai-status-text">{run.message}</span>
        {(run.code === 'key' || run.code === 'network' || run.code === 'credit') && (
          <button type="button" className="small" onClick={onSettings}>
            <Icon name="key" /> AI settings
          </button>
        )}
        {run.code !== 'key' && (
          <button type="button" className="small" onClick={pic.again}>
            Try again
          </button>
        )}
        <button type="button" className="ghost icon" aria-label="Dismiss" onClick={pic.dismiss}>
          <Icon name="x" />
        </button>
      </div>
    );
  }
  return null;
}

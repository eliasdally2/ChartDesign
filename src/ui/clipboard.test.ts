import { describe, expect, it, vi } from 'vitest';
import { toMermaid } from '../mermaid/mermaid';
import { sampleChart } from '../model/ops';
import { clipMermaid, readClipboard } from './clipboard';

const item = (types: string[], data: Record<string, Blob>) => ({ types, getType: async (t: string) => data[t] });
const text = (s: string) => new Blob([s], { type: 'text/plain' });
const withText = (s: string) => ({ read: async () => [item(['text/plain'], { 'text/plain': text(s) })] });
const FLOW = 'flowchart TD\n  a[Stress] --> b[Cortisol]';

describe('readClipboard', () => {
  it('calls read() before its first await', () => {
    const read = vi.fn(async () => []);
    void readClipboard({ read });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a picture item gives the picture', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const r = await readClipboard({ read: async () => [item(['image/png'], { 'image/png': blob })] });
    expect(r).toEqual({ kind: 'picture', blob });
    expect(r.kind === 'picture' && r.blob).toBe(blob);
  });

  it('a picture wins over text', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const both = item(['text/plain', 'image/png'], { 'text/plain': text('hello'), 'image/png': blob });
    expect((await readClipboard({ read: async () => [both] })).kind).toBe('picture');
    const two = [item(['text/plain'], { 'text/plain': text('hello') }), item(['image/png'], { 'image/png': blob })];
    expect((await readClipboard({ read: async () => two })).kind).toBe('picture');
  });

  it('Mermaid code gives mermaid', async () => {
    expect(await readClipboard(withText(FLOW))).toEqual({ kind: 'mermaid', code: FLOW });
  });

  it('a mermaid block in Markdown gives its code', async () => {
    const md = '# Notes\n```mermaid\nflowchart TD\n  a --> b\n```\n';
    expect(await readClipboard(withText(md))).toEqual({ kind: 'mermaid', code: 'flowchart TD\n  a --> b\n' });
  });

  it('a mermaid block that is not a flowchart is notes', async () => {
    const md = '```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n';
    expect((await readClipboard(withText(md))).kind).toBe('notes');
  });

  it('other text gives notes, trimmed', async () => {
    expect(await readClipboard(withText('  Stress raises cortisol.\n'))).toEqual({ kind: 'notes', text: 'Stress raises cortisol.' });
  });

  it('only spaces or no items is empty', async () => {
    expect(await readClipboard(withText('  \n '))).toEqual({ kind: 'empty' });
    expect(await readClipboard({ read: async () => [] })).toEqual({ kind: 'empty' });
  });

  it('items with no picture and no text are unusable', async () => {
    const html = item(['text/html'], { 'text/html': new Blob(['<b>x</b>'], { type: 'text/html' }) });
    expect(await readClipboard({ read: async () => [html] })).toEqual({ kind: 'unusable' });
    const uri = item(['text/uri-list'], { 'text/uri-list': new Blob(['https://example.com/a.jpg'], { type: 'text/uri-list' }) });
    expect(await readClipboard({ read: async () => [uri] })).toEqual({ kind: 'unusable' });
  });

  it('text that is a single address is unusable, an address in a sentence is notes', async () => {
    expect(await readClipboard(withText(' https://example.com/photo.jpg\n'))).toEqual({ kind: 'unusable' });
    expect(await readClipboard(withText('See https://example.com for more'))).toEqual({ kind: 'notes', text: 'See https://example.com for more' });
  });

  it('notes that start with the word Flowchart or graph are notes', async () => {
    const a = 'Flowchart of the stress response\nStress raises cortisol. Cortisol suppresses immunity.';
    expect(await readClipboard(withText(a))).toEqual({ kind: 'notes', text: a });
    const b = 'graph of renin release: low BP -> renin -> angiotensin II';
    expect(await readClipboard(withText(b))).toEqual({ kind: 'notes', text: b });
  });

  it('Mermaid code with a semicolon, front matter or ChartDesign’s own export is mermaid', async () => {
    expect(await readClipboard(withText('graph TD; A-->B'))).toEqual({ kind: 'mermaid', code: 'graph TD; A-->B' });
    const fm = '---\ntitle: X\n---\nflowchart TD\n  a --> b';
    expect(await readClipboard(withText(fm))).toEqual({ kind: 'mermaid', code: fm });
    const own = toMermaid(sampleChart());
    expect(await readClipboard(withText(own))).toEqual({ kind: 'mermaid', code: own });
  });

  it('a malformed source tag in notes is notes, not blocked', async () => {
    const t = 'Some notes chartdesign-source:v1:abcde';
    expect(await readClipboard(withText(t))).toEqual({ kind: 'notes', text: t });
  });

  it('a read that throws, or a getType that rejects, is blocked', async () => {
    expect(
      await readClipboard({
        read: () => {
          throw new Error('no');
        },
      }),
    ).toEqual({ kind: 'blocked' });
    const bad = { types: ['text/plain'], getType: () => Promise.reject(new Error('no')) };
    expect(await readClipboard({ read: async () => [bad] })).toEqual({ kind: 'blocked' });
  });

  it('a refused read is blocked', async () => {
    const refused = { name: 'NotAllowedError' };
    expect(await readClipboard({ read: () => Promise.reject(refused) })).toEqual({ kind: 'blocked' });
    expect(await readClipboard({ readText: () => Promise.reject(refused) })).toEqual({ kind: 'blocked' });
  });

  it('no clipboard is blocked', async () => {
    expect(await readClipboard(undefined)).toEqual({ kind: 'blocked' });
    expect(await readClipboard({})).toEqual({ kind: 'blocked' });
  });

  it('without read(), readText() is used', async () => {
    const r = await readClipboard({ readText: async () => 'Insulin lowers glucose' });
    expect(r).toEqual({ kind: 'notes', text: 'Insulin lowers glucose' });
  });
});

describe('clipMermaid', () => {
  it('finds a flowchart in the text or in a Markdown block, else null', () => {
    expect(clipMermaid(FLOW)).toBe(FLOW);
    expect(clipMermaid('Intro\n```mermaid\nflowchart LR\n  a --> b\n```\n')).toBe('flowchart LR\n  a --> b\n');
    expect(clipMermaid('Just some notes')).toBeNull();
  });
});

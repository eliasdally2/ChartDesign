import { describe, expect, it, vi } from 'vitest';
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

  it('only spaces, no items, or only html is empty', async () => {
    expect(await readClipboard(withText('  \n '))).toEqual({ kind: 'empty' });
    expect(await readClipboard({ read: async () => [] })).toEqual({ kind: 'empty' });
    const html = item(['text/html'], { 'text/html': new Blob(['<b>x</b>'], { type: 'text/html' }) });
    expect(await readClipboard({ read: async () => [html] })).toEqual({ kind: 'empty' });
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

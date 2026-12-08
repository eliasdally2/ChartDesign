import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageFileName, saveInPage, type Downloads } from './pageSave';
import { downloadBlob } from './exporters';

function fakeDownloads(fail?: object) {
  const saved: { filename: string; data: unknown }[] = [];
  const downloads: Downloads = {
    save: async (req) => {
      if (fail) throw fail;
      saved.push(req);
      return { status: 'saved' };
    },
  };
  return { downloads, saved };
}

describe('a file name the Claude page may save', () => {
  it('keeps the kinds of file the page saves', () => {
    for (const name of ['a.md', 'a.svg', 'a.png', 'a.pdf', 'a.json', 'a.txt']) expect(pageFileName(name)).toBe(name);
  });

  it('saves Mermaid code as text', () => {
    expect(pageFileName('Stress-Response.mmd')).toBe('Stress-Response.mmd.txt');
  });
});

describe('saving in the Claude page', () => {
  it('hands the file to Claude’s save prompt', async () => {
    const { downloads, saved } = fakeDownloads();
    const blob = new Blob(['<svg/>'], { type: 'image/svg+xml' });
    await saveInPage(downloads, blob, 'Chart.svg');
    expect(saved).toEqual([{ filename: 'Chart.svg', data: blob }]);
  });

  it('says nothing when the user says no to the save', async () => {
    const { downloads } = fakeDownloads({ code: 'declined', message: 'x' });
    await expect(saveInPage(downloads, new Blob(['x']), 'a.md')).resolves.toBeUndefined();
  });

  it('says why a file could not be saved', async () => {
    const fails = (code: string) => saveInPage(fakeDownloads({ code, message: 'x' }).downloads, new Blob(['x']), 'a.md');
    await expect(fails('host_unavailable')).rejects.toThrow(/browser/i);
    await expect(fails('rate_limited')).rejects.toThrow(/moment/i);
    await expect(fails('unavailable')).rejects.toThrow(/not available/i);
    await expect(saveInPage(null, new Blob(['x']), 'a.md')).rejects.toThrow(/not available/i);
  });
});

describe('downloadBlob in the page build', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('saves through the page’s downloads', async () => {
    vi.stubEnv('MODE', 'page');
    const { downloads, saved } = fakeDownloads();
    vi.stubGlobal('claude', { use: async (name: string) => (name === 'downloads' ? downloads : null) });
    await downloadBlob(new Blob(['flowchart TD']), 'Chart.mmd');
    expect(saved.map((s) => s.filename)).toEqual(['Chart.mmd.txt']);
  });
});

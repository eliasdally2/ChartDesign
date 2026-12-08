# From the clipboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "From the clipboard" tile on the Start screen that reads the clipboard in one tap and makes the chart: a picture as From a picture does, Mermaid code as Paste Mermaid code does, other text as From notes + Ask.

**Architecture:** A small `src/ui/clipboard.ts` reads the clipboard and says what is on it (`ClipContent`); it is pure apart from the clipboard object it is handed, and unit tested with fake clipboards. `App.tsx` sends each kind down the paths that already exist (`picture.read`, `fromMermaid` + `importChart`, `startChart` + `ask.askNotes`). The Start screen gets the tile and a message line.

**Tech Stack:** Vite 8, React 19, strict TypeScript, vitest (node environment), Playwright e2e scripts (`e2e/*.cjs`).

**Spec:** `design/2026-12-08-clipboard-design.md`

## Global Constraints

- Branch `claude/fervent-archimedes-iwe3rw` only. Commit messages end with the two trailer lines in use on this branch (`Co-Authored-By: …` and `Claude-Session: …`); no model ids in commits or code.
- Single quotes, lines of about 140 characters, never run prettier. Short plain comments in the code's existing voice.
- TDD: failing test first, watch it fail, implement, then the whole suite `npx vitest run` and `npx tsc --noEmit -p .`.
- iPad Safari, touch first: the tile is a button at least 44 × 44 px; nothing shown only on hover.
- `navigator.clipboard.read()` is called in the tap itself, before any `await` (iPad Safari refuses a read that is not in the user's tap).
- No change to From notes, From a picture, Paste Mermaid code, the AI requests, the layout engine, the chart's look or the Mermaid and JSON formats.
- Works in the page build (`npm run build:page`), where the AI needs no key and the frame may refuse the clipboard.
- e2e locally: `S=/tmp/claude-0/s/484843518327/scratchpad; npx vite build --outDir $S/dist --emptyOutDir; (nohup npx vite preview --outDir $S/dist --port 4173 --strictPort > $S/preview.log 2>&1 &)`, then `OUT_DIR=$S/e2e timeout 280 node e2e/<name>.cjs`; a script passes when it ends with `All checks passed`. New scripts copy the `check` helper and the iPad context of `e2e/ipad.cjs` (`hasTouch: true`, 820 × 1180), and the OpenAI mock of `e2e/picture.cjs` / `e2e/ask.cjs`.

## Review Focus

1. **The read happens in the tap.** Any `await` before `clipboard.read()` (a dynamic import, a state wait) makes iPad Safari refuse every time. Test: Task 1 `calls read() before its first await`.
2. **The Paste prompt dismissed, or a frame that refuses the clipboard.** Nothing changes, the Start screen stays open, and it says what to do instead. Tests: Task 1 `a refused read is blocked`; Task 2 e2e "a refused read leaves the Start screen open with a message", and page.cjs's check.
3. **A picture and text on the clipboard together** (a picture copied from a web page carries its address as text): the picture is used. Test: Task 1 `a picture wins over text`.
4. **Text with no key on the website.** The text is not lost: it is in the new chart's notes, and the AI settings open. Test: Task 2 e2e "text without a key keeps it in the notes".
5. **An Ask still running from the chart before.** The new chart's Ask still runs (it is not skipped because the old request had not finished stopping). Test: Task 2 e2e "text while an Ask is running asks for the new notes".

---

### Task 1: Reading the clipboard

**Files:**
- Create: `src/ui/clipboard.ts`
- Test: `src/ui/clipboard.test.ts`

**Interfaces:**
- Consumes: `hasFlowchartHeader(text)` from `src/mermaid/mermaid.ts`; `mermaidFromMarkdown(md)` from `src/export/markdown.ts`.
- Produces:
  - `export type ClipContent = { kind: 'picture'; blob: Blob } | { kind: 'mermaid'; code: string } | { kind: 'notes'; text: string } | { kind: 'empty' } | { kind: 'blocked' }`
  - `export type ClipSource = { read?: () => Promise<ClipboardItemLike[]>; readText?: () => Promise<string> }` with `ClipboardItemLike = { types: readonly string[]; getType: (type: string) => Promise<Blob> }`
  - `export function clipMermaid(text: string): string | null`
  - `export function readClipboard(clip: ClipSource | undefined): Promise<ClipContent>`

- [ ] **Step 1: Write the failing tests** in `src/ui/clipboard.test.ts` (fake clipboards built in the test; node's `Blob`):
  - `calls read() before its first await`: `readClipboard(fake)` is called, and before awaiting its promise the fake's `read` has been called once.
  - `a picture item gives the picture`: one item with types `['image/png']` → `{ kind: 'picture', blob }` with that blob.
  - `a picture wins over text`: one item with `['text/plain', 'image/png']` (or two items, text first) → `picture`.
  - `Mermaid code gives mermaid`: text `'flowchart TD\n  a[Stress] --> b[Cortisol]'` → `{ kind: 'mermaid', code: <the text> }`.
  - `a mermaid block in Markdown gives its code`: `'# Notes\n```mermaid\nflowchart TD\n  a --> b\n```\n'` → `mermaid` with `'flowchart TD\n  a --> b\n'`.
  - `a mermaid block that is not a flowchart is notes`: a ```` ```mermaid ```` block holding `sequenceDiagram …` → `notes`.
  - `other text gives notes, trimmed`: `'  Stress raises cortisol.\n'` → `{ kind: 'notes', text: 'Stress raises cortisol.' }`.
  - `only spaces is empty`, and `no items is empty` → `{ kind: 'empty' }`; an item with only `text/html` → `empty`.
  - `a refused read is blocked`: `read` rejects with a `DOMException`-like `{ name: 'NotAllowedError' }` → `{ kind: 'blocked' }`; `no clipboard is blocked` (`undefined`, and `{}`) → `blocked`.
  - `without read(), readText() is used`: `{ readText }` resolving `'Insulin lowers glucose'` → `notes`.
  - `clipMermaid` on its own: header text → the text; Markdown with a flowchart block → the block; plain text → `null`.

- [ ] **Step 2: Run them, see them fail:** `npx vitest run src/ui/clipboard.test.ts` → fails (module not found).

- [ ] **Step 3: Implement `readClipboard` and `clipMermaid`.** `readClipboard` calls `clip.read()` (or, when absent, `clip.readText()`) as its first statement, not after an `await`; any rejection → `blocked`. Among the items, the first type starting `image/` wins; otherwise `text/plain` text, trimmed; then `clipMermaid(text)` decides `mermaid` against `notes`. `clipMermaid`: the text itself when `hasFlowchartHeader(text)`, else `mermaidFromMarkdown(text)` when what it finds has a flowchart header, else `null`.

- [ ] **Step 4: Run them, see them pass;** then `npx vitest run` and `npx tsc --noEmit -p .`.

- [ ] **Step 5: Commit** `Clipboard: say what is on it (picture, Mermaid code, notes)`.

### Task 2: The tile, and each kind down its path

**Files:**
- Modify: `src/ui/PresetPicker.tsx` (a `clipboard` drawing in `WAY_ART`, the tile after From a picture, an `onClipboard` prop, a `clipNote?: string` prop shown under the ways in as `<p className="start-note" role="status">`)
- Modify: `src/App.tsx` (the handler; a pending-ask flag and its effect)
- Modify: `src/styles.css` (`.start-note`, if the existing `.hint` look does not fit)
- Create: `e2e/clipboard.cjs`; Modify: `e2e/page.cjs`, `package.json` (`"e2e:clipboard"`), `README.md` (the Start screen's ways in)

**Interfaces:**
- Consumes: `readClipboard`, `ClipContent` from Task 1; in App: `closeStart`, `startChart`, `importChart`, `picture.read`, `picture.stop`, `ask.askNotes`, `ask.run`, `apiKey`, `setAiSettings`, `setToast`, `blankChart`, `fromMermaid`, `inPage`.
- Produces: `StartScreen` props `onClipboard: () => void` and `clipNote?: string`.

- [ ] **Step 1: Write the failing e2e** `e2e/clipboard.cjs`. `page.addInitScript` replaces `navigator.clipboard` with a stub whose `read()` returns what the test put in `window.__clip` (`{ text }`, `{ png: true }` for `media/screenshot.png` sent from the test as base64, `{ refuse: true }`, or `{}` for empty), so the script works locally, live and in Chromium without clipboard permissions. The OpenAI API is played as in `picture.cjs` / `ask.cjs`, counting requests. Checks, each from ⋯ → New chart… (or the first visit's Start screen):
  - the tile "From the clipboard" is on the Start screen, at least 44 px tall, after From a picture;
  - Mermaid code: the chart has its boxes, no request reached the API, the Start screen is closed, the toast says it opened;
  - text with a key: the new chart's notes are the text, one notes request was sent with it, the chart is the answer's;
  - text without a key: the AI settings are open and the stored chart's notes are the text;
  - a picture with a key: "Reading the picture…" shows, then the chart from the answer;
  - an empty clipboard, and a refused read: the Start screen stays open with a message, and the stored chart is unchanged;
  - Undo after a clipboard chart brings back the chart before;
  - text while an Ask is running (start an Ask with a slow mocked answer, open New chart…, tap the tile): a notes request is sent with the new text.
  In `e2e/page.cjs` (page build): the tile is there, and a refused read shows the page's message.

- [ ] **Step 2: Run it, see it fail** (no tile).

- [ ] **Step 3: Implement.** The tile reads: name `From the clipboard`, use `Copy text or a picture anywhere, then tap here.` The handler calls `readClipboard(navigator.clipboard)` straight from the tap, then:
  - `picture`: as `choosePicture` (no key → AI settings and a toast saying to add the key, then tap From the clipboard again), else `setEditorHidden(false)` and `picture.read(blob)`;
  - `mermaid`: `closeStart()`, then `fromMermaid(code)` → `importChart(chart, warnings, 'The Mermaid code from the clipboard')`; if it throws, the Start screen's message says the code could not be read;
  - `notes`: `picture.stop()`, `startChart({ ...blankChart(), notes: text })`; no key → AI settings and a toast that the text is in the notes and Ask makes the chart once the key is added; with a key, a pending-ask flag that an effect turns into `ask.askNotes()` once the new chart is rendered and no Ask is running;
  - `empty` / `blocked`: the Start screen stays open and `clipNote` says so; for `blocked`, the page build's wording says the page can't read the clipboard here and to paste into From notes or Paste Mermaid code; the website's says to tap Paste when the iPad asks, or paste there.
  `clipNote` is cleared when the Start screen opens again and on the next tap.

- [ ] **Step 4: Run** `e2e/clipboard.cjs`, `e2e/start.cjs`, `e2e/presets.cjs`, `e2e/smoke.cjs`, `e2e/ipad.cjs` and, after `npm run build:page`, `PAGE_DIR=dist-page node e2e/page.cjs` → `All checks passed`; then `npx vitest run` and `npx tsc --noEmit -p .`.

- [ ] **Step 5: Commit** `Start: From the clipboard`.

### Task 3: Ship

- [ ] **Step 1:** `npm run build:pages`, commit `Build the Pages site: From the clipboard`, push the branch, update main as on this branch (commit-tree of HEAD's tree on `origin/main`).
- [ ] **Step 2:** When the live site serves the new build, run `clipboard`, `start`, `smoke` and `ipad` against `APP_URL=https://eliasdally2.github.io/ChartDesign/`.
- [ ] **Step 3:** `npm run build:page` and republish the Claude page from `dist-page/` with `publish_files` (mode replace).

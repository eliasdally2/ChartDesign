# Terms, panels in step, checked AI answer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One wording per thing across the chart, the panels and the AI: a term list with meanings worked out from the chart, Lines that follow edits made elsewhere, term suggestions while typing, and an AI answer made in stages and checked by a second request that also writes medical notes.

**Architecture:** Terms are derived from the chart's texts (`src/model/terms.ts`), with meanings and other names stored in `Chart.terms` and saved as `%% cd:terms`. Lines show the chart rewritten (`chartToNL`) whenever the stored lines no longer describe it. The AI client makes two Responses API calls (draft, check) with strict JSON schemas; the answer is mapped onto existing terms and applied through Lines as today.

**Tech Stack:** Vite 8, React 19, TypeScript (strict), vitest, Playwright e2e scripts (`e2e/*.cjs`), `openai` SDK 7.71 (Responses API, `gpt-6.2-sol`).

**Spec:** `design/2026-12-05-terms-and-ai-check-design.md`

## Global Constraints

- iPad Safari, touch: no hover-only controls; tap targets ≥ 32 px; suggestions must not cover the field being typed.
- Same text = same box: `boxKey(text)` (lower case, runs of spaces collapsed) everywhere.
- Old charts, `.md`/`.mmd`/`.json` files and saved browser state open unchanged; all new fields optional.
- OpenAI: model `gpt-6.2-sol`, `reasoning.effort: 'medium'`, `store: false`, `stream: true`, `text.format` `json_schema` with `strict: true` (every property required, `additionalProperties: false`).
- AI medical notes never change the chart until the user taps Apply; Undo undoes an Apply.
- If the check request fails, the draft is not applied.
- Commits end with the session's Co-Authored-By / Claude-Session trailers; push to `claude/fervent-archimedes-iwe3rw` only.

## Review Focus

1. **First keystroke in Lines after a Build edit:** the Build edit must survive; the typed text starts from the rewritten lines, not the stale ones. (Test in Task 2.)
2. **Renaming a term onto another term:** boxes join into one, arrows kept, and one Undo restores both boxes. (Test in Task 1.)
3. **A check answer that reuses or invents ids, or drops boxes the draft had:** read through `checkExtraction` like any answer; nothing crashes; problems listed. (Test in Task 5.)
4. **A note whose change names a term not in the chart, or removes a connection that isn't there:** Apply adds the new box / skips the missing removal and says so; never throws. (Test in Task 6.)
5. **A file with a broken `%% cd:terms` line or a JSON chart with malformed `terms`:** opens, terms ignored, a warning for the Mermaid case. (Test in Task 1.)

---

### Task 1: Terms model, storage and rename

**Files:**
- Create: `src/model/terms.ts`, `src/model/terms.test.ts`
- Modify: `src/model/types.ts` (Chart.terms), `src/mermaid/mermaid.ts` (save/load `cd:terms`), `src/App.tsx` (`loadSaved` and `.json` open pass `terms` through `readTerms`), `src/mermaid/mermaid.test.ts`

**Interfaces — Produces:**
```ts
// types.ts
export interface TermInfo { meaning?: string; other?: string[] }
// Chart: terms?: Record<string, TermInfo>   // key = boxKey(term)

// terms.ts
export interface TermEntry { text: string; key: string; meaning: string; other: string[]; used: boolean; source: 'chart' | 'list' | 'info' }
export function termList(chart: Chart): TermEntry[]            // chart texts (boxes, arrow labels, join labels, side boxes) in chart order, then text-list items, then Chart.terms keys with info; no repeats by key
export function readTerms(v: unknown): Record<string, TermInfo> | undefined
export function setTermInfo(chart: Chart, text: string, info: TermInfo): Chart   // empty info removes the entry
export function renameTerm(chart: Chart, from: string, to: string): Chart        // every box text / label / side box / text-list line with key(from) becomes `to`; info moves; same key as another term → boxes with that text join (see joinSameText)
export function deleteTerm(chart: Chart, text: string): Chart                     // only unused terms: drops it from text list and Chart.terms
export function mergeTermInfo(chart: Chart, terms: { term: string; stands_for: string; other_names: string[] }[]): Chart  // fills only empty meaning / other; only for terms the chart uses
export function joinSameText(chart: Chart, key: string): Chart   // boxes in rows with that key become the first (top-most) one; arrows re-pointed, duplicates and self-arrows dropped
export function duplicateTexts(chart: Chart): { key: string; text: string; count: number }[]
```

- [ ] **Step 1: Failing tests** in `terms.test.ts`:
  - `termList(sampleChart())` lists every box text once, arrow labels too, `used: true`; a text-list item not in the chart has `used: false`, `source: 'list'`; a `Chart.terms` key used nowhere has `source: 'info'`.
  - `renameTerm(c, 'Insulin release', 'Insulin secretion')` changes the box text, arrow labels with that key and text-list lines, and moves its `Chart.terms` entry; `c.nl` is left alone (Lines follow the chart in Task 2).
  - Rename onto an existing term: `renameTerm(c, 'Blood glucose falls', 'High blood glucose')` leaves one box with that text, arrows of both kept (minus self-arrows).
  - `mergeTermInfo` keeps a meaning already set; fills an empty one; ignores terms the chart doesn't use.
  - `readTerms({ acth: { meaning: 'x', other: ['a', 3] }, bad: 5 })` → `{ acth: { meaning: 'x', other: ['a'] } }`.
- [ ] **Step 2: Run** `npx vitest run src/model/terms.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `terms.ts`; add `terms?` to `Chart`.
- [ ] **Step 4: Mermaid:** write `%% cd:terms {json}` when `Chart.terms` has entries; read it with `readTerms` (bad JSON → existing warning). Test: round-trip keeps terms; a file with `%% cd:terms {broken` opens with a warning.
- [ ] **Step 5:** `loadSaved` and `.json` open: `terms: readTerms(c.terms)`.
- [ ] **Step 6: Run** `npx tsc --noEmit && npx vitest run` → PASS. **Commit** "Terms: list worked out from the chart, meanings, rename".

### Task 2: Lines follow the chart

**Files:** Modify `src/ui/NaturalLanguagePanel.tsx`, `src/mermaid/mermaid.ts` (write `cd:nl` from `chartToNL` when out of sync), `src/ui/EditorPanel.tsx` (duplicate mark); Test: `src/model/nl.test.ts`, `e2e/ai.cjs`, `e2e/smoke.cjs`

**Interfaces — Consumes:** `chartToNL`, `nlInSync`, `buildFromNL` (nl.ts), `joinSameText`, `duplicateTexts` (Task 1). **Produces:** `currentLines(c: Chart): NaturalText` exported from `nl.ts` = `c.nl` when in sync, else `chartToNL(c, { newBelow: c.nl?.newBelow }).nl`.

- [ ] **Step 1: Failing tests** (nl.test.ts): after `updateBoxText` on a chart built from lines, `currentLines(c).text` contains the new text; building from `currentLines(c).text + '\nA → B'` keeps the edit and adds A and B.
- [ ] **Step 2:** Implement `currentLines`; in the panel use it for the shown text and as the base for typing and settings (`setText` always rebuilds from it); remove the banner and its two buttons.
- [ ] **Step 3:** Duplicate texts: Lines shows "‘X’ is in N boxes; in Lines they are one" with **Join them** (`joinSameText`); Build's box card shows a small "Same text as another box" mark with the same button.
- [ ] **Step 4:** Mermaid export writes `currentLines(c)` as `cd:nl`.
- [ ] **Step 5:** e2e: in `ai.cjs` replace the banner steps with "Lines show the Build edit at once (no notice)"; run unit tests and `node e2e/ai.cjs`, `node e2e/smoke.cjs` against a fresh build. **Commit** "Lines follow edits made in other tabs".

### Task 3: Terms tab

**Files:** Create `src/ui/TermsPanel.tsx`; delete `src/ui/TextListPanel.tsx`; Modify `src/App.tsx` (tabs), `src/ui/EditorPanel.tsx`, `src/ui/PreviewPanel.tsx` (TextPicker items from `termList`), `src/styles.css`, `e2e/smoke.cjs`, `e2e/ipad.cjs`, `README.md`

**Interfaces — Consumes:** Task 1 functions. Tab id stays `'texts'` (saved tab choice keeps working); label **Terms**, icon `list`; MAIN_TABS = AI, Build, Lines, Categories, Terms; MORE_TABS = Writing, Mermaid code.

- [ ] **Step 1:** Panel: header with count ("N terms · M used"); one row per `TermEntry`: term text (edit → `renameTerm` on blur/Enter), ✓ when used, meaning input, other names input (comma-separated → `setTermInfo`), delete button for unused terms; an "Add a term" field; a "Paste a list" disclosure with a textarea that appends lines to the text list (bullets stripped as today).
- [ ] **Step 2:** `TextPicker` gets its items from `termList(chart).map(t => t.text)`.
- [ ] **Step 3:** e2e (smoke): type a box text in Build → it appears in Terms as used; type a meaning → saved and still there after reload; rename a term in Terms → the box on the chart changes. Update `openMore` users for Writing; `tabsFit` still expects 6 tabs.
- [ ] **Step 4:** Run unit + all three e2e. **Commit** "Terms tab: the chart's words with meanings, rename everywhere".

### Task 4: Suggestions and near-match hints

**Files:** Modify `src/model/terms.ts` (+tests), `src/model/nl.ts` (+tests), Create `src/ui/TermSuggest.tsx`; Modify `src/ui/EditorPanel.tsx`, `src/ui/PreviewPanel.tsx` (inline editor), `src/ui/NaturalLanguagePanel.tsx`, `src/styles.css`

**Interfaces — Produces:**
```ts
// terms.ts
export function suggestTerms(typed: string, terms: TermEntry[], limit?: number): TermEntry[]   // prefix of any word, case-insensitive, used terms first; excludes an exact match
export function nearTerm(typed: string, terms: TermEntry[]): { term: TermEntry; why: 'meaning' | 'other' | 'form' | 'typo' } | null
// nl.ts
export function boxAtCaret(text: string, caret: number): { start: number; end: number; text: string } | null
```
`nearTerm` rules (spec): equal to a meaning / other name; equal after removing case, punctuation, hyphens, a trailing plural `s`; or edit distance ≤ 1 (≤ 2 for 10+ letters) for terms of 6+ letters. Never when the two differ in a digit, a Roman numeral token (I–X) or a Greek letter; never for one name inside another; never for an exact term.

- [ ] **Step 1: Failing tests:** `nearTerm('adrenocorticotropic hormone', …ACTH with that meaning)` → ACTH/meaning; `'Cortisol.'` → Cortisol/form; `'Cortisl'` → Cortisol/typo; `'Angiotensin I'` vs `'Angiotensin II'` → null; `'H1 receptor'` vs `'H2 receptor'` → null; `'High blood glucose'` vs `'Blood glucose'` → null. `boxAtCaret('A → (stimulate: x) Cort', 23)` → `{ text: 'Cort', … }`.
- [ ] **Step 2:** Implement; `TermSuggest` = a row of chips under a field (shows while the field has focus and `suggestTerms` is non-empty, max 6) plus the hint line "Same as **X**? [Use X]".
- [ ] **Step 3:** Wire it to Build box text, Build arrow label, the chart's inline editor, and Lines (box at caret; picking replaces that span and keeps the cursor). Chips use `onPointerDown preventDefault` so the iPad keyboard stays.
- [ ] **Step 4:** e2e (smoke): typing "Cort" in Lines shows "Cortisol"; tapping it completes the line; typing "Cortisl" in a Build box shows the hint and "Use Cortisol" fixes it. **Commit** "Term suggestions and same-as hints while typing".

### Task 5: AI in stages, with a check

**Files:** Modify `src/ai/prompt.ts`, `src/ai/extraction.ts`, `src/ai/client.ts`, `src/ai/samples.ts`, `src/ai/fixtures.ts`, `src/ai/selftest.ts`, `src/ai/score.ts` (only if needed), `src/ai/ai.test.ts`, `src/ai/live.test.ts`

**Interfaces — Produces:**
```ts
// extraction.ts
export interface ExtractedTerm { term: string; stands_for: string; other_names: string[] }
export interface Extraction { title: string; boxes: ExtractedBox[]; connections: ExtractedLink[] }      // unchanged
export interface Draft extends Extraction { summary: string; terms: ExtractedTerm[]; progression: string[] }
export interface NoteChange { add: { cause: string; effect: string; type: LinkType; label: string }[]; remove: { cause: string; effect: string }[] }
export interface MedicalNote { text: string; kind: 'wrong' | 'missing' | 'unclear'; change: NoteChange }   // cause/effect by term text
export interface CheckAnswer { fixes: string[]; title: string; terms: ExtractedTerm[]; boxes: ExtractedBox[]; connections: ExtractedLink[]; notes: MedicalNote[] }
export const DRAFT_SCHEMA, CHECK_SCHEMA
export function mapToTerms(ex: Extraction, existing: TermEntry[]): { extraction: Extraction; matched: { from: string; to: string }[] }
// prompt.ts
export const DRAFT_PROMPT: string; export const CHECK_PROMPT: string
export function draftMessage(paragraph: string, terms: TermEntry[]): string
export function checkMessage(paragraph: string, terms: TermEntry[], draft: Draft): string
// client.ts
export interface Progress { phase: 'thinking' | 'writing' | 'checking'; connections: number }
export interface ExtractOptions { apiKey; signal?; onProgress?; fetch?; baseURL?; terms?: TermEntry[] }
export interface ExtractResult extends Checked { model; inputTokens; outputTokens /* both requests */; summary: string; progression: string[]; terms: ExtractedTerm[]; fixes: string[]; notes: MedicalNote[]; matched: { from: string; to: string }[] }
```
Schema field order (draft): `summary, terms, progression, title, boxes, connections`. Prompt: reuse existing terms word for word for the same things; every box text is one of `terms`; labels that name a thing are terms too. Check prompt: hold the chart to the paragraph (fix wrong cause/effect, sign, label, missing or extra box, wording not from the term list), list each fix in plain words; then medical notes (wrong / missing / unclear in the paragraph itself), each with the smallest change, which the app does not apply.

- [ ] **Step 1: Failing tests** (ai.test.ts, fake stream answering by `body.text.format.name`):
  - two requests are sent; the first `format.name === 'flowchart_draft'`, the second `'flowchart_check'`; both carry the existing terms; the second carries the draft JSON;
  - a check that turns a ⊕ into ⊖ wins over the draft; `fixes` passed through;
  - `notes` returned, chart unaffected by them;
  - `mapToTerms`: draft box "adrenocorticotropic hormone" with existing ACTH (meaning that) → "ACTH", `matched` lists it;
  - check request failing (500) → AIError, no result; usage tokens are the sum of both;
  - progress goes thinking → writing → checking;
  - both schemas strict-valid (walk test).
- [ ] **Step 2:** Implement: refactor the stream loop into `streamJSON(client, { name, schema, instructions, input, maxTokens }, opts, onText)`; draft max 16000, check max 20000 output tokens.
- [ ] **Step 3:** Samples/fixtures: `GOOD_ANSWERS` become `Draft`s with summary/terms/progression; a `CHECKS` map gives each fixture's check answer (same chart, `fixes: []`, one note for hpa). New fixture `terms`: existing terms `[{ text: 'ACTH', meaning: 'adrenocorticotropic hormone' }]`, a paragraph using the long name, expectation box `^ACTH$`. `Expectation` gets `terms?: { text: string; meaning?: string; other?: string[] }[]`; `runSelfTest` passes them as `ExtractOptions.terms`.
- [ ] **Step 4:** Run `npx tsc --noEmit && npx vitest run` → PASS. **Commit** "AI: summary, terms, progression, then a checking pass with medical notes".

### Task 6: AI result and notes in the tab

**Files:** Modify `src/ui/AIPanel.tsx`, `src/ai/extraction.ts` (`applyExtraction` merges term info; `applyNote`), `src/styles.css`, `e2e/ai.cjs`, `/tmp` README screenshot script, `README.md`

**Interfaces — Produces:** `applyNote(chart: Chart, note: MedicalNote): { chart: Chart; skipped: string[] }` — removes the lines of `remove` pairs and adds `add` lines via the chart's current lines (Task 2), `skipped` names removals not found.

- [ ] **Step 1: Failing tests:** `applyNote` adds a connection (new box when the term isn't there), removes one, reports a missing removal in `skipped`; `applyExtraction` fills `Chart.terms` meanings from the answer.
- [ ] **Step 2:** AIPanel: send `terms: termList(chart)`; progress text "Checking it against your paragraph…"; result shows summary, numbered progression, connections (as today), "Used your terms" (matched), "Fixed by the check" list, notes with kind badge, **Apply** (through `apply`, Undo works) and **Dismiss** (hidden for this result); meta line cost of both requests.
- [ ] **Step 3:** e2e (`ai.cjs`): the mock answers draft and check by `format.name`; check fixes one sign and adds one note; assert summary, progression (8 steps), "Fixed by the check", note Apply adds the arrow and Undo removes it, Dismiss hides it; Add to chart sends the chart's terms; the ACTH term fixture maps the long name; the verdict of "Check the AI's answers" counts 5 answers.
- [ ] **Step 4:** README (AI section, Terms tab, Lines follow), regenerate `media/screenshot.png`. Run all tests. **Commit** "AI tab: shows its reading, its fixes and medical notes to apply".

### Task 7: Ship

- [ ] `npx tsc --noEmit && npx vitest run`; build to scratch dir; `e2e/ai.cjs`, `smoke.cjs`, `ipad.cjs` locally → all pass.
- [ ] `npm run build:pages`; commit; push; wait for the live `index-*.js` to change; run the three e2e scripts with `APP_URL` = the live site; the fake-key live check.
- [ ] Fresh whole-branch review (one reviewer); fix what it finds; push again.

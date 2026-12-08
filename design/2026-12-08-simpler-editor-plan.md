# A simpler editor (M) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One chart edited from every panel in step, with sentence-case capitals, kept terms, smarter list typing, editing on the chart, one Ask AI box, and one Start screen.

**Architecture:** The chart model stays the only copy. Capitals are applied in one place, the history reducer, so every source of text goes through them; kept terms are made by the model's remove operations. New model operations (`addAboveItem`, `addStepOnArrow`, `moveUnder`) serve both the list and new HTML overlays on the chart. The AI gets one new request (a change) and a merge that adds notes without touching what is there.

**Tech Stack:** Vite 8, React 19, strict TypeScript, vitest, Playwright e2e scripts (`e2e/*.cjs`), OpenAI from the browser.

**Spec:** `design/2026-12-08-simpler-editor-design.md` (approved 2026-12-08).

## Global Constraints

- Branch `claude/fervent-archimedes-iwe3rw` only; commit messages end with the two trailer lines in use on this branch (`Co-Authored-By: …` and `Claude-Session: …`); no model ids in commits or code comments.
- Single quotes, lines of about 140 characters, never run prettier. Plain short comments in the code's existing voice.
- TDD: failing test first, watch it fail, implement, run the whole suite (`npx vitest run`) and `npx tsc --noEmit -p .`.
- iPad Safari, touch first: every new button at least 44 × 44 px; nothing appears only on hover; nothing is dragged (no dragging of boxes, ever).
- Mermaid stays the file format; anything new on a chart is saved in the `%% cd:` lines and in the JSON save.
- 90° lines and the custom layout engine stay; no layout change in this plan.
- After each stage: whole suite, every e2e script locally, `npm run build:pages`, commit `docs/`, push, then the e2e scripts against `https://eliasdally2.github.io/ChartDesign/`.
- e2e locally: `S=/tmp/claude-0/s/484843518327/scratchpad; npx vite build --outDir $S/dist --emptyOutDir; (nohup npx vite preview --outDir $S/dist --port 4173 --strictPort > $S/preview.log 2>&1 &)`, then `OUT_DIR=$S/e2e timeout 280 node e2e/<name>.cjs`. Live: the same with `APP_URL=https://eliasdally2.github.io/ChartDesign/`.

## Review Focus

1. **Capitals while typing in the middle of a text.** The caret must stay where it was when the app capitalizes the first letter (same length, so the same offsets). Test: Task 3's e2e step types a space into the middle of `insulinresistance`.
2. **Undo around capitals.** One Undo after leaving a field brings back the text as typed (small first letter); the next Undo the text before typing. Test: Task 2, `undo after a finishing pass restores the typed text`.
3. **Renaming a kept-as-typed term.** It stays kept under its new name, in every panel. Test: Task 5, `renameTerm carries keepCase to the new name`.
4. **Opening a file or Mermaid code with small first letters.** Texts are capitalized on opening, except those listed as kept. Test: Task 3, `fromMermaid then capitalizeChart keeps the kept texts`.
5. **+ above / + on an arrow in a tangled chart.** After the change no arrow runs inside a row, and every box and arrow is still there. Test: Task 10, 300 random charts.

---

## Stage 1: kept terms, capitals, typing in the list

### Task 1: The sentence-case rule

**Files:**
- Create: `src/model/capitals.ts`, `src/model/capitals.test.ts`
- Modify: `src/model/types.ts` (add `keepCase?: string[]` to `Chart`, comment: "Texts kept as typed, by `boxKey`: the app does not capitalize them.")

**Interfaces:**
- Produces:
  - `sentenceCase(text: string, finished: boolean, keep?: ReadonlySet<string>): string`
  - `keepsSmallStart(word: string): boolean` (the exceptions; `writing.ts` uses it too, Task 3)
  - `capitalizeChart(chart: Chart, finished: boolean): Chart` (returns the same object when nothing changes)
  - `wasCapitalized(typed: string, shown: string): boolean`
  - `setKeepCase(chart: Chart, text: string, keep: boolean): Chart`

**The rule** (`sentenceCase`): the first word is the first run of non-space characters after any leading spaces. It is changed only when (a) its first character is a lower-case Latin letter (`/^\p{Script=Latin}/u` and lower case), (b) it is finished: `finished` is true, or a space follows it, (c) `keepsSmallStart(word)` is false, (d) `boxKey(text)` is not in `keep`. Then its first letter is upper-cased; nothing else changes. `keepsSmallStart(word)` is true when the word, with trailing `.,;:` removed: has an upper-case letter or a digit after its first character (`cAMP`, `pH`, `mRNA`, `p53`, `mTORC1`, `iNOS`, `siRNA`, `kDa`), or is in `LOWER_START` or `MIXED_CASE` (`src/model/words.ts`), or matches `/^(?:e\.g|i\.e)$/`.

**Where `capitalizeChart` applies it:** the chart's name; every box text in `rows`; `join.label`; every arrow label (hidden ones too); `sideBoxes` texts; inside every `arrow.sideChart`, its boxes' texts and its arrows' labels; each `textList` line's item after its bullet (`LIST_LINE` in `terms.ts`; export it); each `terms` key, `meaning` and `other` name; category names. Not `notes`. `keep` is `new Set(chart.keepCase)`.

**`wasCapitalized(typed, shown)`:** true when `typed` has a lower-case first letter and `shown` equals `typed` with that letter upper-cased.

**`setKeepCase(chart, text, true)`:** adds `boxKey(text)` to `keepCase` (once) and lower-cases the first letter of every text `capitalizeChart` covers whose `boxKey` equals it. `false` removes the key (the next pass capitalizes again). An empty list drops the field.

- [ ] **Step 1: Write the failing tests** in `capitals.test.ts`:
  - `sentenceCase` table (`finished = true` unless said): `'insulin resistance'` → `'Insulin resistance'`; `'insulin'` with `finished = false` → `'insulin'`; `'insulin '` with `finished = false` → `'Insulin '`; `'  insulin rises'` → `'  Insulin rises'`; `'édème'` → `'Édème'`; `'x-ray'` → `'X-ray'`; unchanged: `'cAMP rises'`, `'pH falls'`, `'mRNA'`, `'p53 gene'`, `'mTORC1'`, `'iNOS'`, `'eNOS'`, `'siRNA'`, `'kDa'`, `'α-cells'`, `'β-blockers'`, `'mg per dL'`, `'e.g. insulin'`, `'5-HT'`, `'+ insulin'`, `'(stimulate) insulin'`, `''`; with `keep = new Set(['insulin resistance'])`: `'insulin resistance'` unchanged.
  - `capitalizeChart` capitalizes each place listed above (one chart holding a small-letter text in each), leaves `notes`, leaves a text whose key is in `keepCase`, leaves an unfinished one-word box when `finished` is false, and `expect(capitalizeChart(c, true)).toBe(c)` for a chart that is already right.
  - `wasCapitalized('insulin', 'Insulin')` true; `('Insulin', 'Insulin')`, `('insulin', 'insulin')`, `('insulin', 'Insuline')` false.
  - `setKeepCase(c, 'Insulin resistance', true)` makes both boxes with that text `'insulin resistance'` and `keepCase` `['insulin resistance']`; then `capitalizeChart(…, true)` leaves them; `setKeepCase(…, false)` then `capitalizeChart` gives `'Insulin resistance'` again.
- [ ] **Step 2:** `npx vitest run src/model/capitals.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/model/capitals.ts` and the `keepCase` field.
- [ ] **Step 4:** `npx vitest run src/model/capitals.test.ts` → PASS; `npx tsc --noEmit -p .` clean.
- [ ] **Step 5:** Commit `Capitals: the sentence-case rule and keep-as-typed`.

### Task 2: Every change goes through the capitals

**Files:**
- Modify: `src/ui/history.ts`, `src/App.tsx` (pass the finisher)
- Create: `src/ui/history.test.ts`

**Interfaces:**
- Consumes: `capitalizeChart` (Task 1).
- Produces: `historyReducer(finish: (c: Chart, finished: boolean) => Chart): (s: State, a: Action) => State` exported for tests; `useChartHistory(initial: () => Chart, finish?: (c: Chart, finished: boolean) => Chart)`.

Rules: `apply` with a key (typing) runs `finish(next, false)`; without a key (buttons, AI, blur) `finish(next, true)`; `reset` and the initial chart `finish(…, true)`. `apply` still returns the old state when the finished result `===` the present one.

- [ ] **Step 1: Write the failing tests** in `history.test.ts` (reducer only, no React): keyed apply of `'insulin'` stays `'insulin'`; keyed apply of `'insulin '` gives `'Insulin '`; keyless apply of `(c) => c` on a chart holding `'insulin'` gives `'Insulin'` as a new entry; keyless `(c) => c` on a right chart returns the same state object; reset capitalizes; **`undo after a finishing pass restores the typed text`**: keyed `'insulin'`, then keyless `(c) => c`, then undo → `'insulin'`.
- [ ] **Step 2:** run it → FAIL.
- [ ] **Step 3:** Implement; `App.tsx` passes `capitalizeChart`.
- [ ] **Step 4:** `npx vitest run` (whole suite; the e2e is in Task 8) → PASS. Fix any existing test that wrote small first letters through the history (none expected: history had no tests).
- [ ] **Step 5:** Commit `Capitals: applied to every change, finished when a field is left`.

### Task 3: "Don't capitalize this", saved in the file, and the writing check

**Files:**
- Modify: `src/mermaid/mermaid.ts` (`keep` in the `cd:chart` meta), `src/App.tsx` (`loadSaved` keeps `keepCase` when it is a string array), `src/model/writing.ts` (capital rule), `src/ui/ListPanel.tsx`, `src/ui/PreviewPanel.tsx` (InlineEditor), `src/ui/TermsPanel.tsx`, `src/ui/CategoriesPanel.tsx`, `src/ui/Look.tsx` (box settings), `src/styles.css`
- Create: `src/ui/CapsHint.tsx`
- Test: `src/mermaid/mermaid.test.ts`, `src/model/writing.test.ts`

**Interfaces:**
- Consumes: `wasCapitalized`, `setKeepCase`, `keepsSmallStart` (Task 1).
- Produces: `CapsHint({ typed, shown, onKeep }: { typed: string; shown: string; onKeep: () => void })`: renders nothing unless `wasCapitalized(typed, shown)`; otherwise one 44 px button **Don't capitalize this** under the field (a tap does not take the focus: `onPointerDown` prevents default, as `keepFocus` in ListPanel).

- [ ] **Step 1: Write the failing tests:** `toMermaid`/`fromMermaid` round trip keeps `keepCase`; **`fromMermaid then capitalizeChart keeps the kept texts`** (code with `a --> b`, `keep: ['a']` in meta → `a` stays, `b` becomes `B`); `checkChart` reports no `capital` issue for a text whose key is in `keepCase`; for every unchanged sample of Task 1, `checkText(sample, 'box')` has no `capital` finding (the capital rule now uses `keepsSmallStart`).
- [ ] **Step 2:** run them → FAIL.
- [ ] **Step 3:** Implement the file and check changes. Then the UI:
  - Each field that types a text remembers what the user last typed (a ref set in `onChange` to `e.target.value`) and renders `<CapsHint typed={last} shown={value} onKeep={() => apply((c) => setKeepCase(c, value, true))} />`: list item text and label (`ItemRow`), the chart's `InlineEditor`, Terms name, category name, the chart name in the top bar.
  - **Caret:** in those fields, `onChange` saves `selectionStart`/`selectionEnd`; a layout effect restores them when the shown value differs from what was typed but has the same length.
  - Box settings (`Look.tsx`) get a toggle **Keep as typed (don't capitalize)** bound to `setKeepCase`.
- [ ] **Step 4:** `npx vitest run` → PASS; `npx tsc --noEmit -p .` clean. The e2e for this task is in Task 8 (type `insulinresistance`, put the caret after `insulin`, type a space: the field shows `Insulin resistance` with the caret after the space; tap **Don't capitalize this**: list, chart and Terms show `insulin resistance`).
- [ ] **Step 5:** Commit `Capitals: Don't capitalize this, saved with the chart`.

### Task 4: Deleted texts stay as terms

**Files:**
- Create: `src/model/kept.ts`, `src/model/kept.test.ts`
- Modify: `src/model/ops.ts` (`removeBox`, `removeRow`, `removeArrow`, `removeJoin`), `src/model/outline.ts` (`moveSubtree`: labels of the arrows it drops)

**Interfaces:**
- Produces: `keepAsTerms(chart: Chart, texts: string[]): Chart`: appends to `textList`, one per line, each non-empty text whose `boxKey` is not already a text of the chart (box, label, joined-line label, label box, `textList` item, `terms` key). Imports only `types.ts`, `textList.ts` (`sameText`) and `nl.ts` (`boxKey`), so `ops.ts` can import it without a cycle.

Which texts each removal keeps: `removeBox` (main box): its text, the labels of its arrows, the texts of label boxes on those arrows; `removeBox` (label box): its text; `removeRow`: the same for every box of the row; `removeArrow`: its label and its label boxes' texts; `removeJoin`: the joined-line label. Changing a text never keeps the old one.

- [ ] **Step 1: Write the failing tests** in `kept.test.ts`: after `removeItem` of `Cortisol`, `termList` has `{ text: 'Cortisol', used: false, source: 'list' }` and `suggestTerms('cort', termList(after))` offers it; removing a box whose text another box still has adds nothing; `removeArrow` keeps its label; `removeJoin` keeps the joined-line label; removing a box keeps the labels of its arrows; `renameTerm(c, 'Cortiso', 'Cortisol')` and `updateBoxText` keep nothing; a text that already has a meaning in `terms` is not added twice; `deleteTerm` on a kept term takes it away; `removeCategory` is the only thing that removes a category (deleting its last box leaves `categories` as it was); `presetChart(id).textList` is undefined for every preset (a new chart starts with no kept terms).
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement `kept.ts` and call it from the removals.
- [ ] **Step 4:** `npx vitest run` → PASS (check `ops.test.ts` and `outline.test.ts` expectations that compared whole charts; where one now sees a `textList`, update the expectation to include it, never drop the assertion).
- [ ] **Step 5:** Commit `Terms: a deleted text stays as a term until a new chart`.

### Task 5: The Terms name field writes through as it is typed

**Files:**
- Modify: `src/model/terms.ts`, `src/ui/TermsPanel.tsx`
- Test: `src/model/terms.test.ts`

**Interfaces:**
- Produces:
  - `type TermRef = { box: string } | { join: string } | { arrow: string } | { side: string } | { line: number }`
  - `termRefs(chart: Chart, text: string): TermRef[]` (every place the term stands now)
  - `setTermText(chart: Chart, refs: TermRef[], text: string): Chart` (sets exactly those places)
  - `renameTerm(chart, from, to)` becomes `finishRename(setTermText(chart, termRefs(chart, from), to), from, to)`, where `finishRename` does today's meaning move and joining of boxes, and moves `from`'s `keepCase` entry to `to`'s key.

The field: on focus it captures `termRefs`; each keystroke applies `setTermText` with key `term:<captured key>`; on blur it applies `finishRename`. Rows of the Terms list are keyed by position, so the field being typed in keeps its focus while its text changes.

- [ ] **Step 1: Write the failing tests:** `setTermText` changes only the captured places even when the text passes through another term's name (`Cortiso` → `Cortisol` while a second `Cortisol` box exists → then `Cortisolx`: the second box is still `Cortisol`); existing `renameTerm` tests pass unchanged; **`renameTerm carries keepCase to the new name`**.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `Terms: a name typed in the Terms tab shows everywhere as it is typed`.

### Task 6: Arrow words, and names of boxes that are already there, in a list item

**Files:**
- Modify: `src/model/outline.ts` (`readTyped`, `commitTyped`)
- Test: `src/model/outline.test.ts`

**Interfaces:**
- Consumes: `parseNL` (nl.ts), `addLink`, `addChildItem`, `setOwnArrow`.
- Produces: `readTyped(raw: string): TypedPart[]` (same type); `commitTyped(input, id, raw?)` (same signature).

`readTyped`: with no right arrow, as today. With one: `readPart` takes the first segment's sign and brackets as today; the rest of the line (the first segment's text, then the arrows and segments) is read with `parseNL`, and each edge gives the next part its `kind` and `label` (`"a → stimulates → b"`, `"a → leads to b"`, `"a → (inhibit: x) b"`). A part whose text still starts with a sign or brackets goes through `readPart` too. If `parseNL` reports an error for the line, fall back to today's split.

`commitTyped`, for each part after an arrow: if a main-chart box other than the one being typed has the same `boxKey`, link to it instead of adding a box: `addLink(chart, prev, match)` (it points up when the match is higher), then set that arrow's kind and label; the chain goes on from the match. If `addLink` cannot (same row), add a child box as today. The item's own first text is never matched (typing or renaming never merges).

- [ ] **Step 1: Write the failing tests:**
  - `readTyped('Insulin → inhibits → Glucose output')` → `[{ text: 'Insulin' }, { text: 'Glucose output', kind: 'negative' }]`.
  - For `'ACTH → leads to Cortisol'`: part 2 equals the head, kind and label of `parseNL(line)[0].edges[0]`.
  - `readTyped('A → (inhibit: feedback) B')` → `[{ text: 'A' }, { text: 'B', kind: 'negative', label: 'feedback' }]`.
  - Today's `readTyped` and `commitTyped` tests still pass.
  - Typing `'CRH → Cortisol'` into the CRH item when Cortisol is a box two rows lower: no new box, one arrow CRH → Cortisol, box count unchanged.
  - Typing `'Cortisol → (inhibit) CRH'` into Cortisol's item, CRH higher: an arrow with `up: true`, kind negative, between them; no new box.
  - `'A → B → C'` typed into A with B already a box elsewhere: C hangs under that B.
  - A name typed after an arrow that matches a box in the same row: a new child box (as today).
  - Changing an item's own text to another box's name: two boxes with that text remain.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `List: arrow words and existing boxes in a typed item`.

### Task 7: Pasting lines of connections into the list

**Files:**
- Modify: `src/model/outline.ts` (`pasteItems`)
- Test: `src/model/outline.test.ts`

`pasteItems`: after an item is made from a pasted line, a line with a right arrow is read with `commitTyped(chart, boxId, text)`; the outline goes on from the line's first box (the item at that level), so indented lines below it hang under that first box.

- [ ] **Step 1: Write the failing tests:** pasting `'Stress → CRH\n\tCortisol'` into an empty item: Stress at level 0, CRH under Stress (from the arrow), Cortisol under Stress (from the indent); pasting `'Insulin → inhibits → Glucose output'` gives a ⊖ arrow; today's paste tests pass.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `List: pasted lines of connections become items`.

### Task 8: The list's buttons, the Lines tab removed, and the stage 1 e2e

**Files:**
- Modify: `src/ui/ListPanel.tsx`, `src/App.tsx`, `src/ui/controls.tsx` (icons if needed), `src/styles.css`, `e2e/list.cjs`, `e2e/ipad.cjs`, `e2e/smoke.cjs`, `package.json` (`e2e:typing`)
- Delete: `src/ui/NaturalLanguagePanel.tsx` (its model, `src/model/nl.ts`, stays: the AI uses it)
- Create: `e2e/typing.cjs`

Changes:
- While an item's text field has focus, two buttons sit at the start of its row: **Move out** (⇤, `outdent` icon) and **Move in** (⇥, `indent` icon), 44 px each, `onPointerDown` preventing default so the keyboard stays up; they do what Shift+Tab and Tab do (`level(id, ±1)`), disabled as `canOutdent`/`canIndent` say. The list toolbar's *Level up* / *Level down* become **Move out** / **Move in** with the same titles reworded.
- Tab on an empty new item puts it under the item above (works today; kept, now tested in e2e).
- `Tab` loses `'lines'`; `OLD_TABS` maps `lines` and `nl` to `list`; `EXTRA_VIEWS` loses *Type as lines*; the format check's `paused` no longer mentions `lines`. The empty-list tips mention Move in / Move out and `A → B`.
- `e2e/typing.cjs` (iPad size, touch, as `e2e/ipad.cjs` sets up), each step a `check(…)` line:
  1. Type `Stress`, Enter, `CRH`, tap **Move in**: CRH is level 2 and the chart has an arrow Stress → CRH; tap **Move out**: back to level 1.
  2. Type `insulin → inhibits → glucose output`, Enter: two items, the second with a ⊖ arrow; both start with a capital on the chart.
  3. Type `insulinresistance`, caret after `insulin`, type a space: the field reads `Insulin resistance` and the caret is after the space. Tap **Don't capitalize this**: list, chart (SVG text) and Terms tab show `insulin resistance`.
  4. Delete the `CRH` item: the Terms tab lists `CRH` as not used; typing `cr` in a new item offers `CRH`.
  5. In the Terms tab, type into a term's name: after each of three keystrokes the list and the chart show the new text.
  6. A saved tab of `lines` opens the List.
  7. Keyboard path: Tab and Shift+Tab in an item move it in and out; Enter then Tab on the empty new item puts it under the item above.
  8. An edit started in one panel and finished in another: type `Gluc` in a list item, tap its box on the chart twice, type `ose` there, tap away: the list and the chart both read `Glucose`, and one Undo takes the whole word back to before the typing in the chart.
  9. Style ↔ boxes: give a box a category in the Style tab; the chart fills it at once.
- [ ] **Step 1:** Write `e2e/typing.cjs` and update the three existing scripts (Lines tab and *Level up/down* names). Build and run it → FAIL at step 1 (no Move in button).
- [ ] **Step 2:** Implement the UI changes.
- [ ] **Step 3:** `npx tsc --noEmit -p .`, `npx vitest run`, then every e2e script locally (list, prepare, presets, smoke, ipad, picture, beside, typing) → all pass.
- [ ] **Step 4:** Commit `List: Move in and Move out by touch; the Lines tab goes`.

### Task 9: Ship stage 1

- [ ] README: replace the *Type as lines* bullets with what items accept (arrow words, existing names, pasted connections), add Move in / Move out, capitals and **Don't capitalize this**, kept terms.
- [ ] `npm run build:pages`; commit `docs/` as `Pages: stage 1 of the simpler editor`; push (retry up to 4 times with backoff).
- [ ] Wait until `curl -s https://eliasdally2.github.io/ChartDesign/ | grep -o 'index-[^"]*\.js'` names the new bundle; run typing, list, ipad and smoke against the live site → pass.

---

## Stage 2: editing on the chart

### Task 10: + above, + on an arrow, and moving under a box

**Files:**
- Modify: `src/model/outline.ts`
- Test: `src/model/outline.test.ts`

**Interfaces:**
- Produces:
  - `canAddAbove(chart: Chart, id: string): boolean` (false for a box beside another)
  - `addAboveItem(input: Chart, id: string, text?: string, via?: string): { chart: Chart; boxId: string }`
  - `canAddStep(chart: Chart, arrowId: string): boolean` (a shown, down, not sideways arrow between neighbouring rows)
  - `addStepOnArrow(input: Chart, arrowId: string, text?: string): { chart: Chart; boxId: string }` = `addAboveItem(input, arrow.to, text, arrowId)`
  - `moveUnder(input: Chart, id: string, parentId: string): Chart` = `moveSubtree(c, id, { parent: parentId, row: parentRow + 1, link: true })` (Stage 3's change request uses it)

**`addAboveItem` (the box X, in row r):**
1. The arrow through the new box N: `via`, else X's own arrow when X hangs from its parent. N takes X's place in row r.
2. X and everything listed under it (`c.kids`, recursively) go one row down. Then, until nothing moves: every non-side arrow with `row(to) <= row(from)` puts its `to` box at `row(from) + 1`, and a box beside another takes its host's row. (The arrows were all downward-ordered before, so this ends.)
3. Rows: a row keeps the boxes that stayed, in their order; X goes where `addChildBox(N)` would put a new child of N; other boxes arriving in a row are appended in reading order (as indenting does today). Rows past the end are made with `nextId(…, 'r')`.
4. Arrows: the through arrow keeps its id, type, label, line, colour, `up` and `hidden`, and now ends at N; a new plain arrow N → X. No arrow is dropped. Without a through arrow (top row, or no own arrow), only N → X is added.

- [ ] **Step 1: Write the failing tests:** + above on a box under A: A → N → X, the old arrow's kind and label on A → N, X one row lower, X's children one row lower still; other arrows into X unchanged; + above on a top-row box: N in row 0 at X's place, N → X; X beside another: `canAddAbove` false; `addStepOnArrow` on a link that is not X's own arrow routes only that arrow; `canAddStep` false for an up, sideways, hidden or row-skipping arrow; `moveUnder` puts the box and its items under the new parent with an arrow from it; **300 random charts** (`randomFull(seed)` from `src/test/randomCharts.ts`, seeds 1–300): for a random box and a random eligible arrow, every box id and arrow id is still there, one box more, and every non-side arrow has `row(to) > row(from)`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `Chart edits: a box above, a step on an arrow, move under`.

### Task 11: Selection both ways, + buttons, and typing on the chart

**Files:**
- Create: `src/ui/ChartTools.tsx` (overlays drawn over `.chart-holder`, positioned from `layout` × `scale`, like `InlineEditor`)
- Modify: `src/ui/PreviewPanel.tsx`, `src/App.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: `addChildItem`, `addBesideItem`/`canAddBeside`, `addAboveItem`/`canAddAbove`, `addStepOnArrow`/`canAddStep`, `commitTyped`, `CapsHint`.
- Produces: `PlusButtons({ box, scale, chart, onAdd }: { box: LaidBox; scale: number; chart: Chart; onAdd: (where: 'below' | 'left' | 'right' | 'above') => void })`; `StepButton({ arrow, scale, onAdd })` (at the middle of the arrow's longest segment); `LabelEditor` (an input over the label, or at the arrow's middle when it has none; Enter or blur finishes; writes with key `label:<id>`).

Behaviour:
- Selecting in the list scrolls the chart (`scrollRef`) so the selected box or arrow is in view, smoothly, only when it is out of view.
- + buttons (44 px, outside the box, never over its text) show while one main-chart box is selected and nothing is being typed on the chart. A tap makes the box, selects it and opens `InlineEditor` on it (`setEditing(newId)` after the apply).
- A tap on a box that is already selected opens its editor; the double tap stays.
- `InlineEditor`, when it closes after a change, applies `commitTyped(c, id)` without a key (so `A → B` works and the capitals finish).
- Tapping the label of a selected arrow opens `LabelEditor`.
- [ ] **Step 1:** Write the e2e steps of Task 13 that cover this (+ below/left/right/above, step on an arrow, tap to type `CRH → Cortisol` on the chart, list selection scrolls the chart). Build and run → FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** `npx tsc --noEmit -p .`; `npx vitest run`; the new e2e steps pass.
- [ ] **Step 4:** Commit `Chart: + buttons, a step on an arrow, typing on the chart`.

### Task 12: The toolbar by the selection

**Files:**
- Modify: `src/ui/ChartTools.tsx`, `src/ui/PreviewPanel.tsx`, `src/App.tsx` (a `More` callback that selects the item, shows the List tab and opens its settings), `src/styles.css`

**Interfaces:**
- Produces: `SelectionBar({ chart, layout, selection, scale, apply, select, onEditText, onEditLabel, onMore })`.

Placement: above the selection's rect (box, or the arrow's points' bounds), above the + above button; below the selection when there is no room above in the visible part of the chart; never covering the selection. One row of 44 px buttons:
- box: Edit text; arrow into it plain / ⊕ / ⊖ (`setOwnArrow` kind, disabled without a parent); category colour (a menu of `chart.categories`, plus *None*); Note box (`addSideBox` on its own arrow; disabled without one); Move in / Move out; **Keep as typed** toggle (`setKeepCase`); Delete (`removeItem`); More.
- arrow: plain / ⊕ / ⊖ (`updateArrow`); Label; colour (`ARROW_PALETTE`); solid / dashed (`updateArrow` line); down / up (`setOwnArrow` dir for an own arrow, `updateArrow` `up` for a link); Delete (`removeArrow`).
- [ ] **Step 1:** Write the Task 13 e2e steps for the toolbar. Run → FAIL.
- [ ] **Step 2:** Implement. **Step 3:** tsc, suite, those steps → pass.
- [ ] **Step 4:** Commit `Chart: a toolbar by the selected box or arrow`.

### Task 13: Stage 2 e2e and ship

**Files:** Create `e2e/chart.cjs`; `package.json` (`e2e:chart`); README.

`e2e/chart.cjs` (iPad size, touch): tap a box → + buttons and toolbar show, each ≥ 44 × 44 px and inside the window; + below makes a box with an arrow, the editor is open, type `cortisol` and tap away → `Cortisol` on the chart and in the list; + right makes a box beside with a sideways arrow; + above puts a box between the box and its parent (list levels show it); tap the arrow → + on it adds a step; toolbar ⊖ turns the arrow red in the chart and the list; Delete removes the box and its text shows in Terms as not used; select a box low in the list with the chart scrolled to the top → the chart scrolls to it; nothing on the page has `draggable` and no box moves under a pointer drag; type `CRH → Cortisol` on the chart in a box: an arrow to the existing Cortisol, no new box; the toolbar's category colour shows in the list's settings and the Style tab; a tap on empty chart space clears the selection and the + buttons and toolbar go.

- [ ] Run every e2e script locally → pass. Ship as Task 9 (README: editing on the chart), with `Pages: stage 2 of the simpler editor`, then chart, list and ipad against the live site.

---

## Stage 3: the Ask AI box

### Task 14: Notes rebuild the chart from the chart and the notes

**Files:**
- Modify: `src/ai/prompt.ts` (`DRAFT_PROMPT`, `CHECK_PROMPT`, `draftMessage`, `checkMessage`), `src/ai/client.ts` (`ExtractOptions.current?: string`), `src/ai/prepare.ts` (`prepareSource`, `applyPrepared`)
- Test: `src/ai/prepare.test.ts`, `src/ai/ai.test.ts` (prompt and message tests live there)

**Interfaces:**
- Produces: `ExtractOptions.current?: string` (the current chart as its lines); `draftMessage(paragraph: string, terms: KnownTerm[], current?: string)` and the check's message take it too; `prepareSource(chart)` returns `{ from: 'notes', text, current }` with `current = chartToNL(chart).nl.text` when the chart has boxes; `applyPrepared(chart, answer)` keeps `textList`, `terms`, `keepCase`, `categories`, `notes` and settings.

The user's ruling (2026-12-08): asking with notes recreates the whole chart from the current chart and the notes; boxes may move. Both prompts get one paragraph: when a current chart is given, the answer must keep every box and arrow it shows, in its words, unless the notes say otherwise, and add what the notes add. The answer replaces the chart through `applyExtraction(…, 'replace', terms)` as today; the old terms stay (only a new chart drops them), the answer's meanings fill in where the chart has none (`mergeTermInfo`), and a box with the same text as before keeps its look, category and kept-as-typed choice.

- [ ] **Step 1: Write the failing tests:** `prepareSource` on a chart with boxes and notes carries `current` with the chart's lines; on a blank chart `current` is undefined; `draftMessage(p, [], current)` contains the current lines marked off, and without `current` it is as today; `DRAFT_PROMPT` and `CHECK_PROMPT` say to keep the current chart's boxes and arrows; `applyPrepared` on a chart with a `textList`, term meanings, `keepCase` and a box in a category, given an answer that has that box's text: the `textList`, meanings and `keepCase` stay, the box keeps its category and look, and the chart takes the answer's boxes and arrows; a blank chart still gets the answer's title as its name.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → PASS (update `prepare.test.ts` where it pinned the old dropping of terms; say so in the commit message).
- [ ] **Step 5:** Commit `AI: notes rebuild the chart from the chart and the notes, terms kept`.

### Task 15: A change request

**Files:**
- Create: `src/ai/change.ts`, `src/ai/change.test.ts`
- Modify: `src/ai/client.ts` (`changeChart`), `src/ai/prompt.ts` (`CHANGE_PROMPT`, `changeMessage`)

**Interfaces:**
- Produces:
  - `interface ChartChange { op: 'add' | 'rename' | 'remove' | 'arrow' | 'move'; box: string; text: string; under: string; from: string; to: string; type: LinkType | ''; label: string }` (every field present, `''` when unused, so the JSON schema can require them all)
  - `CHANGE_SCHEMA` (strict: `{ summary: string; changes: ChartChange[] }`)
  - `applyChanges(chart: Chart, changes: ChartChange[]): { chart: Chart; skipped: string[] }`
  - `changeChart(chart: Chart, instruction: string, opts: RequestOptions): Promise<{ summary: string; changes: ChartChange[]; inputTokens: number; outputTokens: number }>` using the client's existing streamed JSON request helper.
- `changeMessage(lines: string, instruction: string, terms: KnownTerm[])`: the chart as its lines (`chartToNL(chart).nl.text`), the terms, then the instruction, each marked off as `draftMessage` does.

`applyChanges`, boxes found by `boxKey`: add (`text` under `under`, or a new top item when `under` is empty; arrow type/label from `type`/`label`) → `addChildItem` + `setOwnArrow`; rename (`box` → `text`) → `updateBoxText`; remove (`box`) → `removeItem`; arrow (`from`, `to`, `type`, `label`) → `updateArrow` on the arrow between them either way, or `addLink` then set it; move (`box` under `under`) → `moveUnder`. A change naming a box the chart does not have goes into `skipped` (`“X” is not in the chart`) and nothing else happens for it.

- [ ] **Step 1: Write the failing tests** with hand-written answers: each op on a small chart; **a change naming a missing box is skipped and the chart is otherwise unchanged**; `CHANGE_SCHEMA` lists every `ChartChange` field as required; `changeMessage` contains the chart's lines and the instruction.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `AI: a change to the chart in a sentence`.

### Task 16: Marks for what the AI changed

**Files:**
- Create: `src/model/marks.ts`, `src/model/marks.test.ts`
- Modify: `src/ui/PreviewPanel.tsx`, `src/ui/ListPanel.tsx`, `src/styles.css`

**Interfaces:**
- Produces: `interface Marks { boxes: string[]; arrows: string[] }`; `diffMarks(before: Chart, after: Chart): Marks` (judged by text, since a rebuilt chart has new ids: the boxes of `after` whose `boxKey` `before` did not have, or whose category changed; the arrows of `after` whose pair of box texts `before` did not have, or whose type, label or direction changed); `describeMarks(before: Chart, after: Chart): string` (`'Added 4 boxes, changed 1 arrow'`, `'No change'`).
- PreviewPanel and ListPanel take `marks?: Marks`: a coloured outline (class `ai-mark`) round each marked box and along each marked arrow; a marked list row gets class `marked`.

- [ ] **Step 1: Write the failing tests** for `diffMarks` and `describeMarks` (added, changed, removed-only → `'Removed 1 box'`, nothing; a chart rebuilt with new ids but the same texts and arrows → no marks).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `AI: marks on what an answer changed`.

### Task 17: The Ask AI box, and the stage 3 e2e

**Files:**
- Create: `src/ui/AskBox.tsx`, `src/ui/useAsk.ts`, `e2e/ask.cjs`
- Modify: `src/App.tsx`, `src/ui/NotesBox.tsx` (its result details move into `AskBox`; then delete the file), `src/ui/usePrepare.ts` (folded into `useAsk`; delete), `e2e/prepare.cjs`, `e2e/picture.cjs`, `package.json` (`e2e:ask`)

**Interfaces:**
- Consumes: `prepareSource`/`applyPrepared`, `changeChart`/`applyChanges`, `diffMarks`/`describeMarks`, `usePicture`.
- Produces: `useAsk({ chart, apply, apiKey, onNoKey }): { run: AskRun; askNotes(): void; askChange(text: string): void; stop(): void; keep(): void; dismiss(): void }` where `AskRun` is idle / running (`what: 'notes' | 'change'`) / done (`what`, `before`, `after`, `marks`, the notes' extraction details when `what` is notes) / failed.

The box at the top of the list: the notes field (`chart.notes`, as today), **Ask**; under it a one-line field *Change the chart…* with **Change**; a picture button (opens the picture picker as *Chart from a picture* does today). After an answer: the bar *Added …* with **Keep** and **Undo** (Undo = `undo()` once, then clears), the marks shown while `chart === run.after`; any other change clears them (Keep too). The change field empties on Keep. The top bar's *Prepare* button and the ⋯ menu's *Chart from a picture…* go.

`e2e/ask.cjs` (mocked `api.openai.com` as `e2e/prepare.cjs` does): notes on a blank chart → the chart is built; edit a box, add a sentence to the notes, Ask → the request carries the chart's lines with the edited box, the chart is rebuilt from the answer and the new boxes are marked; Undo → the chart before the second Ask; a change *make cortisol inhibit CRH* → the arrow turns ⊖ and is marked; Keep → no marks; the picture button opens a file chooser.
- [ ] **Step 1:** Write `e2e/ask.cjs` and update prepare/picture scripts. Run → FAIL.
- [ ] **Step 2:** Implement. **Step 3:** tsc, suite, every e2e script → pass.
- [ ] **Step 4:** Commit `Ask AI: one box for notes, a change, or a picture`.
- [ ] **Step 5:** Ship as Task 9 (README: the Ask AI box), `Pages: stage 3 of the simpler editor`; live: ask, prepare, picture, smoke.

---

## Stage 4: the Start screen, Mermaid under Save and Open

### Task 18: The Start screen

**Files:**
- Modify: `src/ui/PresetPicker.tsx` (`NewChartDialog` becomes `StartScreen`), `src/App.tsx`, `src/styles.css`
- Create: `e2e/start.cjs`; `package.json` (`e2e:start`)

**Interfaces:**
- Produces: `StartScreen({ measure, onBlank, onPreset, onPicture, onNotes, onOpenFile, onPasteCode, onClose, first }: { …; first: boolean })`.
- `loadSaved` also says whether a chart was saved (`{ chart, saved: boolean }`); with none, the app starts on a blank chart with the Start screen open (`first`: no Close button text "Cancel", a *Blank* default).

Tiles: **Blank**, the presets (as today), **From a picture**, **From notes** (blank chart, the Ask box's notes field focused), **Open a file** (`.md`, `.mmd`, `.json`), **Paste Mermaid code** (opens the Mermaid dialog of Task 19 at its paste field). Starting any of them is a new chart (Undo brings the old one back, terms and kept texts go with it). The ⋯ menu ends with: New chart…, Check the writing, AI settings.
- [ ] **Step 1:** Write `e2e/start.cjs`: first visit (cleared storage) shows the Start screen; each tile does its thing; the ⋯ menu has exactly those three items; `e2e/presets.cjs` updated. Run → FAIL.
- [ ] **Step 2:** Implement. **Step 3:** tsc, suite, e2e → pass. **Step 4:** Commit `Start: one screen for every way to begin`.

### Task 19: Mermaid code under Save, editable

**Files:**
- Modify: `src/ui/MermaidPanel.tsx` (shown in a dialog), `src/App.tsx` (Save menu item **Mermaid code…**; the `mermaid` tab goes, `OLD_TABS.mermaid → 'list'`)
- Test: `e2e/start.cjs` (the code steps)

The dialog shows the chart's code, kept in step while it is open; the code field is editable: while it has focus, each change is read with `fromMermaid` and, when it reads without error, applied with key `mermaid` (warnings shown under it; an error shows and changes nothing); when the chart changes from elsewhere and the field has no focus, it shows the new code. Copy and the paste field stay; the Save menu also keeps *Mermaid code (.mmd)* as a download.
- [ ] **Step 1:** e2e steps: Save → Mermaid code… shows code with the boxes; changing a box's text in the code changes the chart and the list; changing a box in the list while the dialog is open updates the code; pasting code opens it as the chart. Run → FAIL.
- [ ] **Step 2:** Implement. **Step 3:** tsc, suite, every e2e script → pass.
- [ ] **Step 4:** Commit `Mermaid code: under Save, and editable in step with the chart`.

### Task 20: Ship stage 4 and the final review

- [ ] README: the Start screen, Mermaid code under Save; the design doc gets a line saying what shipped.
- [ ] Ship as Task 9 with `Pages: stage 4 of the simpler editor`; every e2e script against the live site.
- [ ] Final whole-branch review (fresh reviewer), one fix pass, each fix test-first; then build, push and the live check again if anything changed.

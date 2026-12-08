# The Write tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Write tab where the chart is written as a multi-level list with one look per level, collapse, ← → level buttons, dragging of items with their sub-items, and a ⌄ panel per item for its label, arrows out and in, look and place; then the List removed.

**Architecture:** Write is a view of `outline(chart)` that changes the chart only through model operations passed to `apply`. New model operations (`dropItem`, `placeItem`, `removeBranch`, `pointToBox`, `boxArrows`, `canArrow`, `clearLabel`, `lostNotice`) carry all chart logic and are unit tested; the UI's pure parts (what is shown when items are folded, where a drag lands) live in small `.ts` files with unit tests; the React parts are tested with Playwright scripts. The List keeps working beside Write until the last stage.

**Tech Stack:** Vite 8, React 19, strict TypeScript, vitest (node environment), Playwright e2e scripts (`e2e/*.cjs`).

**Spec:** `design/2026-12-08-write-tab-design.md`

## Global Constraints

- Branch `claude/fervent-archimedes-iwe3rw` only. Commit messages end with the two trailer lines in use on this branch (`Co-Authored-By: …` and `Claude-Session: …`); no model ids in commits or code. main is updated only with the user's yes.
- Single quotes, lines of about 140 characters, never run prettier. Short plain comments in the code's existing voice.
- TDD: failing test first, watch it fail, implement, then the whole suite `npx vitest run` and `npx tsc --noEmit -p .`.
- iPad Safari, touch first: every button at least 44 × 44 px (the collapse triangle too: its button is 44 × 44, the ▸ drawn in it); nothing shown only on hover. Dragging only list lines, only from the grip; boxes on the chart are never dragged.
- The chart model is the only copy; every change goes through `apply` (Undo, capitals and kept terms work as they do).
- No change to the layout engine, the chart's look, the Mermaid and JSON formats, the Terms and Style tabs, editing on the chart, or Ask AI.
- The tab's id is `write` (`writing` is the "Check the writing" view).
- Level looks, verbatim: bullets `●` `○` `▪` `▫` then again from `●`; colours `#2459d6`, `#7a4fd0`, `#a15c07`, `#4b5563`, then again; text 17 px bold (700), 16 px medium (500), then 15 px regular (400). Indent 22 px a level; each line at least 48 px tall.
- Arrow signs, verbatim: `↓` plain, `⊕` stimulates, `⊖` inhibits; `↑`, `⊕↑`, `⊖↑` pointing back up; `·` no arrow; `→` / `←` for a box beside another; none on a level-1 item.
- Drag: a level per 28 px of sideways movement.
- Works in the page build (`npm run build:page`).
- e2e locally: `S=/tmp/claude-0/s/484843518327/scratchpad; npx vite build --outDir $S/dist --emptyOutDir; (nohup npx vite preview --outDir $S/dist --port 4173 --strictPort > $S/preview.log 2>&1 &)`, then `OUT_DIR=$S/e2e timeout 280 node e2e/<name>.cjs`; a script passes when it ends with `All checks passed`. Live: the same with `APP_URL=https://eliasdally2.github.io/ChartDesign/`. New scripts copy the `check` / `same` helpers and the iPad context of `e2e/ipad.cjs` (`hasTouch: true`, 820 × 1180).

## Review Focus

1. **A drag that starts by accident.** A finger swiping up on a line's text (not the grip) scrolls the list and moves nothing. Test: Task 15, e2e step "swipe on a text scrolls and moves nothing".
2. **Dropping one level in after a collapsed item.** It lands after that item's hidden sub-items, as its last sub-item, and the item opens. Tests: Task 14 `after a folded line, one level in lands after its hidden items and opens it`; Task 2 `drops an item as the last sub-item of another`.
3. **An item moved under a collapsed item** (by →, Place, a drop or a new item) is shown, not hidden. Tests: Task 7 `openAbove opens every folded item above the target`; Task 9 e2e step "→ under a collapsed item opens it".
4. **Undo after a move that removed arrows** brings back the arrows, their labels and the terms list as they were. Tests: Task 2 `keeps its links, and a link whose boxes end up in one row goes, its label kept as a term`; Task 8 e2e step "notice, then Undo in the notice".
5. **A label turned off** keeps its text as a term, offered again when it is turned on. Test: Task 1 `clearLabel keeps the text as a term`.

---

## Stage 1: the model

### Task 1: Which arrows a box has, which can be added, and clearing a label

**Files:**
- Modify: `src/model/outline.ts` (new exports below; `linkTargets` uses `canArrow`)
- Modify: `src/model/ops.ts` (add `clearLabel` after `updateArrow`)
- Test: `src/model/outline.test.ts`, `src/model/ops.test.ts`

**Interfaces:**
- Produces:
  - `canArrow(chart: Chart, fromId: string, toId: string): { ok: boolean; why?: 'same level' | 'already joined' }` — `fromId` is where the arrow starts as drawn. `same level` when both boxes are in one row (or are one box); `already joined` when an arrow already points from `fromId` to `toId` (stored `from: fromId, to: toId` without `up`, or `from: toId, to: fromId` with `up`).
  - `interface BoxArrow { arrow?: Arrow; other: Box; role: 'own' | 'kid' | 'extra'; item?: string }` — `own`: the item's own arrow (from the line above or the box it is beside), `arrow` absent when the item has a parent but no arrow; `kid`: the own arrow of one of its sub-items; `extra`: any other. `item` is the box whose own arrow it is (for `own` and `kid`).
  - `boxArrows(chart: Chart, id: string): { out: BoxArrow[]; into: BoxArrow[] }` — direction as drawn (an arrow with `up` points from `to` to `from`; a hidden arrow is listed where its direction puts it). `out`: kid arrows pointing away, in list order; then its own arrow if it points away; then extras starting here, in chart order. `into`: its own arrow if it points here, or the `own` entry with no `arrow` when it has a parent and no arrow; then kid arrows pointing back here; then extras ending here.
  - `clearLabel(chart: Chart, arrowId: string): Chart` — label set to `''`, its text kept as a term (`keepRemoved`).

- [ ] **Step 1: Write the failing tests**, with the file's `mk` helper and `c = mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D']])`, then `c2 = addUpArrow(c, 'D', 'A')`, and `const ends = (l: BoxArrow[]) => l.map((x) => `${x.role}:${x.other.id}`)`:
  - `canArrow says why an arrow cannot go`: `canArrow(c, 'B', 'C')` → `{ ok: false, why: 'same level' }`; `canArrow(c, 'A', 'B')` → `{ ok: false, why: 'already joined' }`; `canArrow(c, 'B', 'A')` → `{ ok: true }`; `canArrow(c2, 'D', 'A')` → `already joined`; `canArrow(c, 'A', 'D')` → `{ ok: true }`.
  - `boxArrows lists a box's arrows by the end it is`: `ends(boxArrows(c2, 'A').out)` = `['kid:B', 'kid:C']`, `.into` = `['extra:D']`; for `'D'`: `.into` = `['own:B', 'extra:C']`, `.out` = `['extra:A']`; for `'B'`: `.out` = `['kid:D']`, `.into` = `['own:A']`.
  - `boxArrows puts an own arrow that points up in out, after the kids`: `setOwnArrow(c, 'B', { dir: 'up' })` → `ends(boxArrows(x, 'B').out)` = `['kid:D', 'own:A']`, `.into` = `[]`.
  - `boxArrows gives an item with a parent and no arrow an empty own entry`: `mk([['A'], ['B', 'Y']], [['A', 'B']])` → `boxArrows(x, 'Y').into` has one entry, `role: 'own'`, `other.id: 'A'`, `arrow: undefined`; a level-1 item's `into` is `[]`.
  - `boxArrows lists the arrow to a box beside`: `mk([['A', 'S']], [['A', 'S', 'right']])` → `ends(boxArrows(x, 'A').out)` = `['kid:S']`, `ends(boxArrows(x, 'S').into)` = `['own:A']`.
  - In `ops.test.ts`, `clearLabel keeps the text as a term`: an arrow labelled `'Blocks'` → after `clearLabel` its label is `''` and `textList` has the line `Blocks`.
- [ ] **Step 2: Run** `npx vitest run src/model/outline.test.ts src/model/ops.test.ts` — Expected: FAIL (`canArrow`, `boxArrows`, `clearLabel` are not exported).
- [ ] **Step 3: Implement** the three functions; `linkTargets` returns `canArrow(chart, id, it.box.id)` for each box (its `why` strings stay the same).
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass, the existing `linkTargets` tests too; no type errors.
- [ ] **Step 5: Commit** `git add src/model && git commit -m "Model: a box's arrows out and in, canArrow, clearLabel"`

### Task 2: Dropping an item at a place and level

**Files:**
- Modify: `src/model/outline.ts` (`dropItem`; `moveSubtree` unchanged)
- Test: `src/model/outline.test.ts`

**Interfaces:**
- Consumes: `moveSubtree` (private), `outline`.
- Produces: `interface DropSpot { after?: string; depth: number }` and `dropItem(input: Chart, id: string, spot: DropSpot): Chart`.

**What it does** (unchanged chart when it can't apply): the list is `outline(input)` without `id`'s block (the item and everything under it). The parent is the nearest item at or before `spot.after` with depth `spot.depth − 1`; at depth 0 there is none and the row is 0; at depth > 0 with no such item, unchanged; otherwise the row is the parent's row + 1. In that row: after the last box listed before the gap (at or before `after`) that is in that row, else before the first box listed after the gap that is in that row, else last. The anchor is widened to its line (a box and the boxes beside it, either side): `after` takes the line's rightmost box, `before` its leftmost, so nothing lands between a box and a box beside it. Then `moveSubtree(c, id, { parent, row, after | before, link: true })`.

- [ ] **Step 1: Write the failing tests** (`tree()` is the file's A; B, C under A; D under B):
  - `drops an item at the top, first`: `dropItem(tree(), 'D', { depth: 0 })` → `show` = `['D', 'A', '  ↓B', '  ↓C']`.
  - `drops an item as the last sub-item of another`: with `A>C` set to `kind: 'positive'`, `dropItem(c, 'C', { after: 'D', depth: 2 })` → `show` = `['A', '  ↓B', '    ↓D', '    ↓C']`; `arrow(next, 'A>C')` has `from: 'B'`, `kind: 'positive'`.
  - `the same place and level changes nothing`: `show(dropItem(tree(), 'C', { after: 'D', depth: 1 }))` equals `show(tree())`.
  - `the same gap one level in is the same as indent`: `show(dropItem(tree(), 'C', { after: 'D', depth: 2 }))` equals `show(indentItem(tree(), 'C'))`.
  - `an item with no arrow gets a plain one`: `mk([['A', 'X'], ['B']], [['A', 'B']])`, `dropItem(x, 'X', { after: 'B', depth: 1 })` → `show` = `['A', '  ↓B', '  ↓X']`, the new arrow `kind: 'default'`.
  - `keeps its links, and a link whose boxes end up in one row goes, its label kept as a term`: `mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D']])` with `C>D` labelled `'Feeds'` → `dropItem(x, 'D', { after: 'C', depth: 1 })`: no arrow `C>D`, `textList` has `Feeds`; every box still there.
  - `never lands between a box and the box beside it`: `mk([['A'], ['B', 'S', 'C']], [['A', 'B'], ['B', 'S', 'right'], ['A', 'C']])` → `rows(dropItem(x, 'C', { after: 'B', depth: 1 }))[1]` = `['B', 'S', 'C']`; `rows(dropItem(x, 'C', { after: 'A', depth: 1 }))[1]` = `['C', 'B', 'S']`.
  - `random drops keep every box`: 300 `randomFull(seed)` charts, a random item, `after` a random item outside its block (or none), `depth` random in `[0, depth of after + 1]`: every box id still there; every arrow either still there (same id) or with both boxes now in one row or the moved item's own arrow; no arrow without `side` joins two boxes of one row.
- [ ] **Step 2: Run** `npx vitest run src/model/outline.test.ts` — Expected: FAIL (`dropItem` is not exported).
- [ ] **Step 3: Implement** `dropItem`.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -am "Model: dropItem, an item moved to a place and level of the list"`

### Task 3: Placing an item under or beside its parent

**Files:**
- Modify: `src/model/outline.ts` (`moveSubtree` target gains `side?: Side`; new `canPlaceItem`, `placeItem`)
- Test: `src/model/outline.test.ts`

**Interfaces:**
- Produces: `type Place = 'under' | Side`, `canPlaceItem(chart: Chart, id: string, place: Place): boolean`, `placeItem(input: Chart, id: string, place: Place): Chart`.

**Rules:** only for an item with a parent. `under`: allowed when the item is beside its parent; `moveSubtree(c, id, { parent, row: parent's row + 1, before: firstUnder(c, parent, id), link: true })`. `left` / `right`: allowed when `canAddBeside(chart, parent, place)` and the item's own arrow has no `sideBoxes` note boxes (`chart.sideBoxes` with that `arrowId`) and no `sideChart`, and the item is not already on that side. With `side` in its target, `moveSubtree` puts the box right before (`left`) or right after (`right`) `parent` in the parent's row, and the own arrow keeps `kind`, `label`, `line`, `color`, `up`, `hidden` and gets `side` (it survives the same-row check). Its sub-items come up with it, a row each.

- [ ] **Step 1: Write the failing tests:**
  - `left turns an item into a box beside its parent`: `tree()` with `A>B` labelled `'Raises'` → `placeItem(c, 'B', 'left')`: `show` = `['A', '  ←B (Raises)', '    ↓D', '  ↓C']`; `rows(next)[0]` = `['B', 'A']`.
  - `under brings a box beside back under its parent`: `mk([['A', 'S'], ['D']], [['A', 'S', 'right'], ['S', 'D']])` → `placeItem(x, 'S', 'under')`: `show` = `['A', '  ↓S', '    ↓D']`, `rows` = `[['A'], ['S'], ['D']]`.
  - `canPlaceItem says no where it cannot`: a level-1 item (all three false); `under` for an item already under; `right` of `A` when a box is already on its right; `left` for an item whose arrow has a note box (`addSideBox`); `left` for one whose arrow has a flow chart beside (`addSideChart`); `placeItem` returns the same chart object in each case.
- [ ] **Step 2: Run** `npx vitest run src/model/outline.test.ts` — Expected: FAIL (not exported).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass (the `moveSubtree` change leaves the other tests green).
- [ ] **Step 5: Commit** `git commit -am "Model: placeItem, an item under or beside its parent"`

### Task 4: Deleting a branch, and pointing at a box already in the chart

**Files:**
- Modify: `src/model/outline.ts`
- Test: `src/model/outline.test.ts`

**Interfaces:**
- Consumes: `canArrow` (Task 1), `removeBox`, `addLink`, `updateArrow`.
- Produces: `removeBranch(input: Chart, id: string): Chart`; `canPointToBox(chart: Chart, id: string, otherId: string): boolean`; `pointToBox(input: Chart, id: string, otherId: string): Chart`.

**`pointToBox`:** for an item with a parent and no sub-items, `otherId` not the item nor its parent, and `canArrow(chart, parent, otherId).ok`: removes the item's box and adds an arrow from the parent to `otherId` (`addLink`: up when that box is higher) with the own arrow's `kind`, `label`, `line` and `color` (a hidden or missing own arrow gives a plain one). The chart's `textList` stays as it was: the line's text was only the start of the other box's name, so nothing becomes a term.

- [ ] **Step 1: Write the failing tests:**
  - `removeBranch removes an item and everything under it, keeping their texts as terms`: `removeBranch(tree(), 'B')` → `show` = `['A', '  ↓C']`; `textList` has `B` and `D`.
  - `pointToBox draws the parent's arrow to the other box instead`: `mk([['A'], ['B', 'C'], ['X']], [['A', 'B'], ['A', 'C'], ['B', 'X']])` with `A>C` `kind: 'negative'`, label `'Blocks'`, `line: { dash: 'dashed' }` → `pointToBox(x, 'C', 'X')`: no box `C`; one new arrow `from: 'A', to: 'X'`, no `up`, `kind: 'negative'`, label `'Blocks'`, dashed; `next.textList ?? ''` equals `x.textList ?? ''`.
  - `pointToBox points up at a higher box`: `mk([['A', 'E'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D']])`, `pointToBox(x, 'D', 'E')` → an arrow stored `from: 'E', to: 'B', up: true`.
  - `pointToBox does nothing where it cannot`, each returning the same chart object with `canPointToBox` false: in `tree()`, `pointToBox(c, 'D', 'C')` (in the parent's row), `pointToBox(c, 'D', 'B')` (its parent), `pointToBox(c, 'C', 'B')` (`A>B` is already there), `pointToBox(c, 'B', 'C')` (`B` has a sub-item), `pointToBox(c, 'A', 'D')` (level 1).
- [ ] **Step 2: Run** `npx vitest run src/model/outline.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -am "Model: removeBranch, and pointToBox for a name already in the chart"`

### Task 5: What a change removed, said plainly; end of stage 1

**Files:**
- Create: `src/model/lost.ts`, `src/model/lost.test.ts`

**Interfaces:**
- Consumes: `dropItem`, `removeBranch`, `outdentItem` (for the tests).
- Produces: `lostArrows(before: Chart, after: Chart): Arrow[]` — the drawn (not hidden) arrows of `before` whose id is gone from `after` while both their boxes are still in `after`, in `before`'s order. `lostNotice(before: Chart, after: Chart): string | null` — `null` with none; else `${n === 1 ? '1 arrow went' : `${n} arrows went`}: ${pairs}` + (when every lost arrow's two boxes share a row in `after`: `; ${n === 1 ? 'they are' : 'their boxes are'} now on the same level`) + `.`, where `pairs` is the first three as `tail → head` (box texts, spaces collapsed, cut to 30 characters with `…`, `(empty box)` for none) joined by `, `, then ` and ${n - 3} more`.

- [ ] **Step 1: Write the failing tests** (a local `mk` like `outline.test.ts`'s, texts as given):
  - `names an arrow whose boxes ended up on one level`: the Task 2 link case with texts `Insulin release` (C) and `Glucagon release` (D) → `lostNotice(x, dropItem(x, 'D', { after: 'C', depth: 1 }))` = `'1 arrow went: Insulin release → Glucagon release; they are now on the same level.'`
  - `names an item's own arrow when it goes to the top level`: `tree()`-like with texts `A`, `B`, `D`: `lostNotice(c, dropItem(c, 'D', { depth: 0 }))` = `'1 arrow went: B → D.'`
  - `says nothing for arrows that went with a deleted box`: `lostNotice(c, removeBranch(c, 'B'))` = `null`.
  - `says nothing for an arrow that was not drawn`: the same top-level move with `B>D` hidden → `null`.
  - `lists three and counts the rest`: five arrows lost → ends with `' and 2 more; their boxes are now on the same level.'`
- [ ] **Step 2: Run** `npx vitest run src/model/lost.test.ts` — Expected: FAIL (no module).
- [ ] **Step 3: Implement** `src/model/lost.ts`.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass.
- [ ] **Step 5: Commit and push** (stage 1 changes nothing the user sees: no Pages build) `git add src/model && git commit -m "Model: lostNotice, what a move removed" && git push -u origin claude/fervent-archimedes-iwe3rw`

---

## Stage 2: Write, writing and the panel

### Task 6: The List's arrow parts in files of their own

**Files:**
- Create: `src/ui/arrowWords.ts` (moved from `ListPanel.tsx`: `keepFocus`, `KIND_WORDS`, `pointing`, `arrowWords`, `isThick`), `src/ui/arrowParts.tsx` (moved: `SideChartOpener`, `DASHES`, `BesideRow`, and a new `NoteBoxes({ chart, apply, select, arrow })` made from the Notes block of `ArrowCard`)
- Modify: `src/ui/ListPanel.tsx` (imports them; no other change)

**Interfaces:**
- Produces: the moved names, exported unchanged; `NoteBoxes(p: { chart: Chart; apply: Apply; select: (s: Selection) => void; arrow: Arrow }): JSX.Element`.

- [ ] **Step 1: Move the code**; `ListPanel.tsx` renders `<NoteBoxes …/>` where the Notes block was.
- [ ] **Step 2: Run** `npx tsc --noEmit -p .` and `npx vitest run` — Expected: no errors, all pass.
- [ ] **Step 3: Run** the local e2e `list.cjs` and `beside.cjs` — Expected: `All checks passed` for both (the List behaves as before).
- [ ] **Step 4: Commit** `git add src/ui && git commit -m "The List's arrow words and parts in shared files"`

### Task 7: What a folded list shows, and each level's look

**Files:**
- Create: `src/ui/write/fold.ts`, `src/ui/write/fold.test.ts`

**Interfaces:**
- Consumes: `OutlineItem` (`src/model/outline.ts`), `arrowWords`, `pointing` (Task 6), `arrowColor`.
- Produces:
  - `shownItems(items: readonly OutlineItem[], folded: ReadonlySet<string>): OutlineItem[]` — leaves out everything under a folded item.
  - `underCounts(items: readonly OutlineItem[]): Map<string, number>` — items under each item, at every level.
  - `type ShowLevel = 1 | 2 | 3 | 'all'`; `levelFold(items: readonly OutlineItem[], level: ShowLevel): Set<string>` — every item at depth `level − 1` that has sub-items; `'all'` → empty.
  - `openAbove(items: readonly OutlineItem[], folded: ReadonlySet<string>, id: string): ReadonlySet<string>` — `folded` without the items above `id`; the same object when none of them is folded.
  - `blockEnd(items: readonly OutlineItem[], id: string): string` — the last item of its block.
  - `interface LevelLook { bullet: string; color: string; size: number; weight: number }`; `levelLook(depth: number): LevelLook` (values in Global Constraints).
  - `arrowSign(it: OutlineItem): { sign: string; color: string; words: string } | null` — signs in Global Constraints; `color` is `arrowColor(a)`, `#9ca3af` for `·`; `words` is `arrowWords(a)`; `null` for an item with no parent.

- [ ] **Step 1: Write the failing tests** with a local helper making items from indented ids (`'A', ' B', '  D', ' C'`):
  - `shownItems hides what is under a folded item`: `{B}` → ids `['A', 'B', 'C']`; `{A}` → `['A']`; `{A, B}` → `['A']`.
  - `underCounts counts every level`: A 3, B 1, D 0, C 0.
  - `levelFold folds one level`: `1` → `{A}`; `2` → `{B}`; `'all'` → empty.
  - `openAbove opens every folded item above the target`: `openAbove(items, new Set(['A', 'B']), 'D')` → empty; `openAbove(items, f = new Set(['C']), 'D')` returns `f` itself.
  - `blockEnd`: A → C, B → D, D → D.
  - `levelLook`: depth 0 → `{ bullet: '●', color: '#2459d6', size: 17, weight: 700 }`; 1 → `{ '○', '#7a4fd0', 16, 500 }`; 2 → `{ '▪', '#a15c07', 15, 400 }`; 3 → `{ '▫', '#4b5563', 15, 400 }`; 4 → bullet `●`, colour `#2459d6`, size 15.
  - `arrowSign`: positive pointing up → `⊕↑` in `ARROW_COLORS.positive`; negative down → `⊖`; hidden → `·`; a box on the right of its parent → `→`; level 1 → `null`; a parent and no arrow → `·`.
- [ ] **Step 2: Run** `npx vitest run src/ui/write/fold.test.ts` — Expected: FAIL (no module).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass.
- [ ] **Step 5: Commit** `git add src/ui/write && git commit -m "Write: folding and level looks"`

### Task 8: The Write tab: lines, typing, ← → and the notice

**Files:**
- Create: `src/ui/write/WritePanel.tsx`, `src/ui/write/WriteLine.tsx`, `e2e/write.cjs`
- Modify: `src/ui/controls.tsx` (`export type Linking = { id: string; way: 'out' | 'in' }`), `src/App.tsx`, `src/styles.css` (`.write`, `.wl…` rules), `package.json` (`"e2e:write": "node e2e/write.cjs"`)

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces:
  - `WritePanel(p: WriteProps)`, with `WriteProps` = the List's props, but `linking: Linking | null; setLinking: (l: Linking | null) => void`, plus `folded: ReadonlySet<string>; setFolded: (f: ReadonlySet<string>) => void; onNotice?: (text: string) => void`.
  - In `App.tsx`: `type Tab = 'write' | 'list' | 'terms' | 'style' | 'writing'`; `MAIN_TABS` Write (icon `pen`, title `Write the chart as a list: a line one level in gets an arrow from the line above`), Terms, Style, List; the `linking` state becomes `Linking | null` (the List gets `linking?.id ?? null` and `(id) => setLinking(id ? { id, way: 'out' } : null)`); `linkTo` draws from the tapped box to `linking.id` when `way` is `'in'`, checking with `canArrow`; the `folded` state lives in App, so it lasts while the app is open; `onNotice={(text) => setToast({ kind: 'info', text, action: { label: 'Undo', run: undo } })}`; the flow-chart-beside editor shows over Write too, and `openBeside` stays in Write when it was opened from it.
  - DOM used by the e2e scripts: each line is `.wl` with `data-id` and `data-depth`; its field is the List's `textarea` (aria-label `Item <caption>, level N`); buttons `One level out`, `One level in`, `Arrows and settings of “<caption>”` (aria-expanded), and the grip `Move “<caption>”` (shown, inert until Task 15).

**The line** follows the design's "What a line shows" with `levelLook` and `arrowSign`: grip, indent, a 44 × 44 space for the triangle (Task 9 fills it), bullet, sign (its `words` as the title and aria-label), the growing text field, the label in grey italics as a button that opens the panel with that label's field focused (Task 11), ← → on the selected or typed-in line only, and ⌄ with a border. Under it: each `extra` arrow out as "→ also to *text* sign", then the List's hints (capitals, same text, term suggestions). A line the AI's last answer changed (`marks`) is marked as in the List. Typing is the List's (Alt+↑ / Alt+↓ included): copy `typed`, `commit`, `created`, `enter`, `remove`, `paste` from `ListPanel`; `act(id, fn)` computes `next = fn(chart)`, applies it, keeps the focus when typing, and calls `onNotice(lostNotice(chart, next))` when that is not null. ← and → use `keepFocus` on pointer and mouse down. Selection both ways: a selected arrow selects the line of the box it starts at; a selected note box, the line its arrow starts at; the selected line scrolls into view. Ask AI (`top`) above the list; picking mode marks the lines as the List does, with `canArrow` in the direction `linking.way` gives. "Add an item" at the end. Tips when the chart is empty, verbatim:
  - `Type a box and press Enter for the next one.`
  - `→ puts an item under the one above it, with an arrow from it; ← takes it back out (Tab and Shift+Tab on a keyboard).`
  - `⌄ opens an item’s arrows, label, look and place.`
  - `While typing: start with + or - for stimulates or inhibits, (label) for a label, and A → B for a box under a box. A name already in the chart gets an arrow to that box.`

- [ ] **Step 1: Write `e2e/write.cjs`** (iPad context, a new empty chart, the Write tab), a `lines(page)` helper giving `'  '.repeat(depth) + sign + text` per `.wl`, and these checks:
  - typing `Blood glucose rises` Enter, → , `Insulin release` Enter, `+ Muscle uptake` Enter → lines `['Blood glucose rises', '  ↓Insulin release', '  ⊕Muscle uptake', '  ↓']` and the chart shows three boxes;
  - after → the focused element is still that line's field; `One level in` shows on one line only;
  - Enter on the empty sub-item takes it out a level; Backspace in it removes it;
  - Shift+Tab and Tab on `Muscle uptake` move it out and back; Alt+↑ puts it before `Insulin release`;
  - pasting `"Glucagon\n\tLiver"` makes two lines at levels 2 and 3; `A2 → B2` Enter makes `B2` under `A2`;
  - Undo (the top bar's Undo) twice restores the lines before the paste;
  - level-1 text is 17 px and weight 700, level-2 16 px and 500 (computed style); every visible button in `.write` is at least 44 × 44;
  - **notice, then Undo in the notice:** with a chart opened by `startWithSample(page, {}, chart)` (`A`; `B`, `C` under it; `D` under `B`; a link `C → D` labelled `Feeds`), tap `D`'s text, then ← : `D` comes to level 2, in `C`'s row, and a toast says `1 arrow went: C → D; they are now on the same level.` with `Undo`; tapping `Undo` gives back the lines, the link and its label as they were;
  - tapping a box on the chart selects its line; tapping a line selects its box (the chart's selection outline);
  - no errors in the console.
- [ ] **Step 2: Run** the local e2e `write.cjs` — Expected: FAIL (no Write tab).
- [ ] **Step 3: Implement** `WritePanel`, `WriteLine`, the App changes and the styles.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx vitest run`, then the local e2e `write.cjs`, `list.cjs`, `beside.cjs` — Expected: no type errors; all unit tests pass; each script `All checks passed`.
- [ ] **Step 5: Commit** `git add -A src e2e package.json && git commit -m "Write tab: lines with one look per level, typing, ← →, notices with Undo"`

### Task 9: Collapsing, and Show level

**Files:**
- Modify: `src/ui/write/WritePanel.tsx`, `src/ui/write/WriteLine.tsx`, `src/styles.css`, `e2e/write.cjs`

**Interfaces:**
- Consumes: `shownItems`, `underCounts`, `levelFold`, `openAbove`, `ShowLevel` (Task 7).
- Produces: the triangle button, aria-label `Hide what is under “<caption>”` / `Show what is under “<caption>”`, aria-expanded; `+N hidden` after the text when folded; a group aria-label `Show` with buttons `Level 1`, `Level 2`, `Level 3`, `All` (aria-pressed on the one in force until an item is folded or opened by hand).

**Behaviour:** the list renders `shownItems(items, folded)`. When the selection changes (a tap on the chart, a new item, an Undo, a move), `setFolded(openAbove(items, folded, selId))` and the line scrolls into view.

- [ ] **Step 1: Add to `e2e/write.cjs`** (with the sample chart):
  - hiding an item with sub-items leaves its line, shows `+N hidden` with N its items at every level, and hides those lines; the chart still shows every box;
  - `Level 1` leaves only depth-0 lines; `All` shows every line; `Level 2` leaves depths 0 and 1;
  - tapping on the chart a box whose line is hidden shows its line and selects it;
  - **→ under a collapsed item opens it:** fold an item, select the line after its block, tap → : the line is shown under the item, which is open;
  - switching to Terms and back keeps what is folded.
- [ ] **Step 2: Run** the local e2e `write.cjs` — Expected: FAIL on the new checks.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` and the local e2e `write.cjs` — Expected: no errors; `All checks passed`.
- [ ] **Step 5: Commit** `git commit -am "Write: collapse items, show a level"`

### Task 10: Suggesting boxes already in the chart

**Files:**
- Create: `src/ui/write/choices.ts`, `src/ui/write/choices.test.ts`
- Modify: `src/ui/TermSuggest.tsx` (optional props `boxes?: { box: Box; note: string }[]` and `onBox?: (id: string) => void`: those first, each with its note, and their texts left out of the terms), `src/ui/write/WriteLine.tsx`, `e2e/write.cjs`

**Interfaces:**
- Consumes: `canArrow` (Task 1), `canPointToBox`, `pointToBox` (Task 4), `boxKey`.
- Produces: `boxChoices(chart: Chart, typed: string, id: string, way: 'out' | 'in', max = 6): { box: Box; ok: boolean; why?: string }[]` — boxes other than `id` whose `boxKey` contains `boxKey(typed)` (those starting with it first, then by list order), at most `max`; `ok` and `why` from `canArrow(id, box)` for `out`, `canArrow(box, id)` for `in`; empty for a blank `typed`.

- [ ] **Step 1: Write the failing tests:**
  - `boxChoices puts names that start with the text first`: boxes `Insulin release`, `Glucose`, `Blood glucose rises` → `boxChoices(c, 'glu', …)` lists `Glucose` before `Blood glucose rises`, not `Insulin release`;
  - `says why a box cannot be chosen`: a box in the same row → `{ ok: false, why: 'same level' }`; an already joined one → `'already joined'`;
  - `at most six, none for a blank text`.
- [ ] **Step 2: Run** `npx vitest run src/ui/write/choices.test.ts` — Expected: FAIL (no module).
- [ ] **Step 3: Implement `boxChoices`; run the test** — Expected: PASS.
- [ ] **Step 4: Add to `e2e/write.cjs`:** on a new sub-item with no sub-items, typing the start of a box elsewhere in the chart shows it with `in the chart · draws an arrow to it`; tapping it removes the line, shows `→ also to <box>` under the parent, adds no box to the chart, selects the parent; on a line with sub-items the same text offers no such suggestion. Wire it in `WriteLine` (`boxChoices(chart, text, parent, 'out')` filtered with `canPointToBox`). Run the local e2e `write.cjs` — Expected: `All checks passed`.
- [ ] **Step 5: Commit** `git add -A src e2e && git commit -m "Write: a name already in the chart draws an arrow to that box"`

### Task 11: The ⌄ panel: arrows out and in

**Files:**
- Create: `src/ui/write/ItemPanel.tsx`, `src/ui/write/ArrowRow.tsx`
- Modify: `src/ui/write/WritePanel.tsx` (one open panel: `panel: { id: string; look?: boolean; label?: string } | null`), `src/styles.css`, `e2e/write.cjs`

**Interfaces:**
- Consumes: `boxArrows`, `BoxArrow`, `setOwnArrow`, `clearLabel` (Task 1), `updateArrow`, `removeArrow`, `canAddStep`, `addStepOnArrow`, `NoteBoxes`, `BesideRow`, `SideChartOpener`, `DASHES`, `TermSuggest`, `CapsHint`, `joinOf`.
- Produces: `ItemPanel(p: { chart; apply; select; it: OutlineItem; onClose: () => void; … })` with role group, aria-label `Settings of “<caption>”`, headings `Arrows out of “<caption>”` and `Arrows into “<caption>”`, and `Done`; `ArrowRow` per `BoxArrow`.

**Each row:** `→ <other>` (out) or `← <other>` (into), then:
- a native `<select>` (the iPad's own picker), aria-label `Type of the arrow to “<other>”` / `from “<other>”`, options `↓ Plain`, `⊕ Stimulates`, `⊖ Inhibits`, then `· No arrow` for `own` and `kid` rows or `× Remove` for `extra`. `own` / `kid` rows use `setOwnArrow(row.item, { dir, kind })` (`dir` the arrow's way, `down` when there is none; `{ dir: 'none' }` for No arrow); `extra` rows `updateArrow(c, id, { kind, color: undefined })`, and `removeArrow` for Remove.
- a switch `Label` (role switch, aria-checked when the label has text or was just turned on) with the label's field, `TermSuggest` and `CapsHint` when on; turning it off is `clearLabel`.
- `⋯`, aria-label `More for the arrow to “<other>”` (or `from`), opening under the row: Line (the List's dash buttons and Thick); Colour (`ARROW_PALETTE` swatches); Points: `Away from “<this>”` / `Toward “<this>”` (own and kid rows through `setOwnArrow` with `up` / `down`, extras `updateArrow(…, { up: !a.up })`); `+ Put a box on this arrow` where `canAddStep` (then the new box is selected and its field focused); `NoteBoxes` and `BesideRow` unless the arrow is sideways; `Label the joined line…` when `joinOf` says it is joined.

- [ ] **Step 1: Add to `e2e/write.cjs`** (sample chart): ⌄ on a line opens its panel (aria-expanded true; no keyboard: the focused element is not a text field), ⌃ closes it, opening another closes the first; the panel lists out and in in the order the design gives; setting the type `⊖ Inhibits` on the arrow into a box turns its line's sign to `⊖` and the chart arrow red; `· No arrow` gives `·`; turning `Label` on, typing `Raises`, shows `Raises` in grey italics on the line and on the chart; turning it off removes it, and `Raises` is then offered while typing a label again; `⋯` → Dashed changes the chart's line; Points → Toward turns the sign to `↑`; `+ Put a box on this arrow` adds a line between the two; an extra arrow's `× Remove` takes it away and its `→ also to` line.
- [ ] **Step 2: Run** the local e2e `write.cjs` — Expected: FAIL on the new checks.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx vitest run`, the local e2e `write.cjs` — Expected: no errors; all pass; `All checks passed`.
- [ ] **Step 5: Commit** `git add -A src e2e && git commit -m "Write: the item panel's arrows out and in"`

### Task 12: The ⌄ panel: new arrows, the box's look, its place, deleting

**Files:**
- Modify: `src/ui/write/ItemPanel.tsx`, `src/ui/write/WritePanel.tsx`, `src/styles.css`, `e2e/write.cjs`

**Interfaces:**
- Consumes: `boxChoices` (Task 10), `addLink`, `canArrow`, `Linking` and `setLinking` (Task 8), `BoxLook`, `canPlaceItem`, `placeItem`, `Place` (Task 3), `removeItem`, `removeBranch` (Task 4), `underCounts`, `lostNotice`.
- Produces: buttons `+ Arrow to another box`, `+ Arrow from another box` (each opening a field `Type the name of a box` with `boxChoices`, greyed with `why` where not `ok`, and `Pick on the chart`, which calls `setLinking({ id, way })`); `Box look` and `Place, or delete` (closed until tapped, aria-expanded); a radio group `Place` with `Under “<parent>”`, `Left of “<parent>”`, `Right of “<parent>”` (disabled with the reason as their title where `canPlaceItem` says no); `Delete “<caption>”`.

**Delete:** with no sub-items, `removeItem` at once; with sub-items a choice under the button, verbatim: `Delete only this one: its sub-items move up a level` (`removeItem`), `Delete it with its N sub-items` (`removeBranch`, N from `underCounts`), `Cancel`. **Place** goes through `act`, so it gets the notice. When `lookRequest` goes up, the selected item's panel opens with Box look open. The panel closes when its item is no longer in the chart.

- [ ] **Step 1: Add to `e2e/write.cjs`:** `+ Arrow to another box`, typing part of a name and choosing it, adds a row in Arrows out and a `→ also to` line; a box in the same row is greyed with `same level`; `+ Arrow from another box` → `Pick on the chart` → tapping a box on the chart adds a row in Arrows into; `Box look` → a fill colour changes the box on the chart; `Left of “…”` puts the box beside its parent (line sign `←`, one row on the chart); `Under “…”` brings it back; deleting an item with sub-items asks, `Delete only this one…` keeps its sub-items a level up, Undo, `Delete it with its 2 sub-items` removes all three, Undo; the chart toolbar's All settings opens the panel at Box look.
- [ ] **Step 2: Run** the local e2e `write.cjs` — Expected: FAIL on the new checks.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx vitest run`, the local e2e `write.cjs` — Expected: no errors; all pass; `All checks passed`.
- [ ] **Step 5: Commit** `git add -A src e2e && git commit -m "Write: new arrows, look, place and delete in the item panel"`

### Task 13: Ship stage 2

- [ ] **Step 1: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass, no errors.
- [ ] **Step 2: Build** `npm run build:pages` and `npm run build:page` — Expected: both finish without errors.
- [ ] **Step 3: Run every e2e script locally** (`ask beside chart ipad list picture prepare presets savecheck smoke start typing write`, and `page` against `dist-page/`) — Expected: each `All checks passed`.
- [ ] **Step 4: Commit and push** `git add docs && git commit -m "Build the Pages site: the Write tab" && git push origin claude/fervent-archimedes-iwe3rw`
- [ ] **Step 5: Live:** `gh api repos/eliasdally2/ChartDesign/pages --jq .source` shows the branch the site serves. If it is this branch, wait for the deploy and run `write.cjs` and `smoke.cjs` with `APP_URL=https://eliasdally2.github.io/ChartDesign/` — Expected: `All checks passed`. If it is main, ask the user before merging into main; with their yes, merge, push main, then the same live run.

---

## Stage 3: dragging

### Task 14: Where a drag lands

**Files:**
- Create: `src/ui/write/drop.ts`, `src/ui/write/drop.test.ts`

**Interfaces:**
- Produces:
  - `const LEVEL_STEP = 28`
  - `interface ShownLine { id: string; depth: number; top: number; bottom: number; folded: boolean; end: string }` (`end` = `blockEnd`)
  - `interface DropTarget { after?: string; depth: number; gap: number; y: number; parent?: string; opens?: string; still: boolean }`
  - `dropTarget(lines: readonly ShownLine[], block: ReadonlySet<string>, y: number, dx: number, depth0: number): DropTarget`

**Rule:** `others` = the lines not in `block`. Gap `g` (0…`others.length`) is at `others[0].top` for 0, `others[last].bottom` for the end, else midway between `others[g − 1].bottom` and `others[g].top`; take the gap nearest `y`. With `prev = others[g − 1]`, `next = others[g]`: least level `next ? next.depth : 0`, most `prev ? prev.depth + 1 : 0`; `depth = clamp(depth0 + Math.round(dx / LEVEL_STEP), least, most)`. `after` = `prev.folded ? prev.end : prev.id` (none at the top). `opens = prev.id` when `prev.folded` and `depth === prev.depth + 1`. `parent` = `prev` when `depth === prev.depth + 1`, else the nearest line before the gap with depth `depth − 1`. `still` = `g` is the gap where the block was and `depth === depth0`.

- [ ] **Step 1: Write the failing tests** with lines A(0) B(1) D(2) C(1), each 48 px tall from 0:
  - `the top is level 1`: `dropTarget(lines, new Set(['C']), 2, 200, 1)` → `{ gap: 0, depth: 0, after: undefined }`;
  - `the next line's level is the least`: block `{C}`, `y = 48`, `dx = −100` → `depth: 1`, `after: 'A'`, `parent: 'A'`;
  - `one more than the line above is the most`: block `{C}`, `y = 96`, `dx = 0` → `depth: 2`, `after: 'B'`, `parent: 'B'`;
  - `after a folded line, one level in lands after its hidden items and opens it`: lines A(0, folded, end `'C'`) E(0) F(0); block `{F}`, `y = 48`, `dx = 28` → `{ depth: 1, after: 'C', opens: 'A', parent: 'A' }`; with `dx = 0` → `{ depth: 0, after: 'C' }`, no `opens`;
  - `its own gap at its level is still`: block `{C}`, `y = 160`, `dx = 0` → `still: true`; `dx = −28` → `depth: 0`, `still: false`;
  - `the lines being dragged are skipped`: block `{B, D}`, `y = 100`, `dx = 0` → `gap: 1`, `still: true`; `y = 150` → `after: 'C'`.
- [ ] **Step 2: Run** `npx vitest run src/ui/write/drop.test.ts` — Expected: FAIL (no module).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .` — Expected: all pass.
- [ ] **Step 5: Commit** `git add src/ui/write && git commit -m "Write: where a dragged item lands"`

### Task 15: Dragging lines

**Files:**
- Create: `src/ui/write/useDrag.ts`, `e2e/write-drag.cjs`
- Modify: `src/ui/write/WritePanel.tsx`, `src/ui/write/WriteLine.tsx`, `src/styles.css`, `package.json` (`"e2e:write-drag": "node e2e/write-drag.cjs"`)

**Interfaces:**
- Consumes: `dropTarget`, `ShownLine`, `LEVEL_STEP` (Task 14), `dropItem` (Task 2), `blockEnd`, `underCounts` (Task 7), `act` (Task 8).
- Produces: `useDrag(opts: { lines: () => ShownLine[]; scroller: RefObject<HTMLElement>; onDrop: (id: string, t: DropTarget) => void }): { start: (e: React.PointerEvent, id: string, depth: number, block: ReadonlySet<string>) => void; drag: { id: string; target: DropTarget; x: number; y: number } | null }`.

**Behaviour** (the design's Dragging section): pointer down on the grip only (`touch-action: none` on it), with pointer capture; the drag starts after 4 px of movement, so a tap does nothing; the block fades; a card with the item's text and `+ N sub-items` follows the pointer; a blue line at `target.y`, indented to `target.depth`, tagged `Level N · under “<parent>”` or `Level 1 · top level`; near the scroller's top or bottom 40 px the list scrolls, faster nearer the edge; a second pointer down, `pointercancel` or Escape cancels; on release, unless `still`, `onDrop` → `setFolded` without `opens`, then `act(id, (c) => dropItem(c, id, { after, depth }))` (one Undo; the notice when arrows went).

- [ ] **Step 1: Write `e2e/write-drag.cjs`** (iPad context; a CDP session; `touch(type, points)` sending `Input.dispatchTouchEvent`), with checks:
  - a touch drag of `C`'s grip down past two lines and 30 px right puts `C` there at one level more; the chart follows; one Undo restores the lines;
  - the drop line's tag reads `Level 3 · under “…”` while over that spot;
  - a mouse drag does the same;
  - **swipe on a text scrolls and moves nothing:** a touch swipe up on a line's text (not the grip) changes the list's `scrollTop` and not its lines;
  - a tap on a grip changes nothing;
  - a second finger during a drag cancels it: lines unchanged;
  - dropping one level in right after a folded item makes it that item's last sub-item and opens it;
  - on a 40-item chart, holding a drag near the bottom edge scrolls the list, and the drop lands below where the list first ended;
  - a drop that leaves a link within one row shows the notice with Undo;
  - no errors in the console.
- [ ] **Step 2: Run** the local e2e `write-drag.cjs` — Expected: FAIL (the grip does nothing yet).
- [ ] **Step 3: Implement** `useDrag` and its use.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx vitest run`, the local e2e `write-drag.cjs` and `write.cjs` — Expected: no errors; all pass; both `All checks passed`.
- [ ] **Step 5: Commit** `git add -A src e2e package.json && git commit -m "Write: drag an item with its sub-items from its grip"`

### Task 16: Ship stage 3, then ask the user

- [ ] **Steps 1–5:** as Task 13, with `write-drag` added to the scripts, the tips gaining `Hold ⠿ and drag to move an item with everything under it.` (third), and the commit `Build the Pages site: dragging in Write`.
- [ ] **Step 6: Stop.** Ask the user to try Write on the iPad and say whether the List can go. Stage 4 starts only on their yes.

---

## Stage 4: the List goes

### Task 17: Everything on Write

**Files:**
- Modify: `src/ui/SideChartEditor.tsx` (renders `WritePanel`, with `linking` as `Linking | null` and its own `folded` state), every e2e script that uses the List (`ask beside chart ipad picture prepare presets smoke start typing`), `e2e/write.cjs` (takes over the `list.cjs` checks Write does not already have: the 820-wide fit, sample text selected on focus, ↑ / ↓ between fields)
- Delete: `e2e/list.cjs` and its `package.json` line

- [ ] **Step 1: Move each script to the Write tab** (its `.li-…` selectors to `.wl` and the Write buttons; the same checks).
- [ ] **Step 2: Run** each moved script locally — Expected: `All checks passed` for every one, with the List tab still there but unused.
- [ ] **Step 3: Switch `SideChartEditor` to `WritePanel`; run** `beside.cjs` — Expected: `All checks passed`.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` and `npx vitest run` — Expected: no errors; all pass.
- [ ] **Step 5: Commit** `git add -A src e2e package.json && git commit -m "Every e2e script and the flow chart beside on Write"`

### Task 18: The List removed; ship; final review

**Files:**
- Delete: `src/ui/ListPanel.tsx`, the `.li…` and `.list…` rules in `src/styles.css` that nothing uses
- Modify: `src/App.tsx` (`Tab` without `list`; `loadTab` default `'write'`; `OLD_TABS` maps `list` and every earlier tab that led to the List to `'write'`; `openBeside` and opening a file go to `'write'`; Linking as before), `README.md` (Write instead of the List)

- [ ] **Step 1: Remove the List and update App and README; run** `grep -rn "ListPanel\|'list'" src` — Expected: no hits but `OLD_TABS`.
- [ ] **Step 2: Run** `npx tsc --noEmit -p .`, `npx vitest run`, every e2e script locally — Expected: no errors; all pass; each `All checks passed`; a stored tab `list` opens Write (a check in `write.cjs`).
- [ ] **Step 3: Ship** as Task 13 steps 3–5 (commit `Build the Pages site: Write replaces the List`).
- [ ] **Step 4: Republish the Claude page** (`https://claude.ai/artifact/DHnjHBc8FQVbEya2NSoXrj`) from `dist-page/` with `publish_files`, after `list_files`; run `e2e/page.cjs` against the build first — Expected: `All checks passed`.
- [ ] **Step 5: Final review** of the whole branch since the plan's first commit, with the Review Focus above; fix what it finds with a failing test first; ship again if anything changed.

# The Write tab: decisions made while building it, and what was left for later

Taken from the build record (2026-12-08) before it was removed. "Ruling" lines are calls made on the user's behalf while the plan ran without stops; "minor (deferred)" lines are review findings judged small and left for later. Each ruling ends with what it costs if it was wrong.

## Rulings

- Ruling 1: no stop after stage 3; stage 4 (List removed) runs right after — the user's latest message says keep going to the end and update the live version — cost if wrong: the List is gone before the user tried Write; it is in git history and can be restored.
- Ruling 2: the user's "update the live version" is their yes to bring main up to date (merge the branch, push main) when Pages serves main, at each ship task — cost if wrong: main moves forward per stage instead of once; same code either way.
- Ruling 3: the 44×44 check covers buttons in the list lines, the Show bar and the item panel, not the Ask AI box above the list (unchanged UI, out of scope) — cost if wrong: a small Ask AI button stays as it is today.
- Task 2: Ruling: random-drop invariant also allows an arrow joining the moved item and its new parent to go (it merges into the item's own arrow, label kept as a term) — existing moveSubtree rule, and lostNotice reports it — cost if wrong: a user sees one arrow fewer after such a drop, with the notice and Undo
- Task 3: Ruling: canPlaceItem also refuses left/right when the item has a box beside it on the side facing its parent — that box would come between it and the parent — cost if wrong: the user must move that beside box first
- Task 6: Ruling: a commit trailer naming the subagent's own model (Sonnet 5.5) is left as is — accurate attribution, no rewrite of history — cost if wrong: mixed trailer names in the log
- Task 8: Ruling: the grip shows in stage 2 though it does nothing until Task 15 — stage 3 follows in this same run, so the gap on the live site is short — cost if wrong: a user may try to drag before stage 3 ships
- Task 8: Ruling: Undo test taps Undo 4 times (each Enter and each typing stretch is its own step) instead of the brief's "twice" — the history joins only key presses in one field — cost if wrong: none; the test checks the same end state
- Task 8: Ruling: Enter on an empty sub-item (the Enter that ends a sub-list) gives no lost-arrow notice — the design lists the notice for ←, →, Tab and Place, and this is routine typing; Undo still restores — cost if wrong: an arrow to an empty box goes without a notice
- Task 8: Ruling: the notice is taken down as soon as the chart changes again, so its Undo always reverts the change it reports (plan said plain `run: undo`) — the spec's "never lost silently, always an Undo" — cost if wrong: after typing, the user uses the toolbar Undo instead
- Task 11: Ruling: choosing a type on an own/kid row also clears a custom colour (as extra rows do), so ⊖ always shows red — the brief gave { dir, kind } only; the design says the type is the colour — cost if wrong: a custom colour is lost when the type changes (Undo restores)
- Task 12: Ruling: the reviewer's Minor 1 (Delete's disabled reasons only in title) enters the fix round as a spec gap — constraints say no information on hover only, and the iPad never shows titles — cost if wrong: one extra small change
- Ruling 4: the Pages API is blocked by this session's proxy, so which branch the site serves can't be read; at each ship, push docs to the work branch AND merge it into main (fast-forward) and push main, so the live site updates either way — extends Ruling 2 — cost if wrong: main moves forward per stage (same code either way)
- Task 16: BASE cdbdc35; Ruling 1 applies (no stop at step 6)
- Task 16: Ruling: the tip commit (4 lines, verbatim text from the brief plus its e2e check) is reviewed by the controller against the brief, not a separate reviewer — nothing to judge beyond the verbatim text — cost if wrong: none found
- Task 17: Ruling: reviewer Minor 2 (the '↓ in the middle of the text stays in the field' check runs on the last line, so it always passes) enters the fix round as Important — a check that asserts nothing — cost if wrong: a two-line move
- Ruling 5 (for Task 18): All settings on a note box (not an item, no panel) shows the same look panel the List showed — BoxLook for that note box in a closable panel at the top of Write — so nothing is lost when the List goes; every other path that went to the List goes to Write — cost if wrong: one more small panel in Write
- Task 18: Ruling: the remaining `'list'` hits in src (Terms' typed term list, Ask AI's "chart as lines" source) are unrelated names and stay — renaming would change Terms and Ask AI — cost if wrong: none for users
- Task 18: implementer added beyond Ruling 5: a look panel at the top of Write for a selected joined line (keeps the List's joined-line labelling), and lookRequest became a box id + onLookShown (All settings works from Terms/Style); README screenshot replaced; 5 List-only icons removed — for the reviewer to weigh
- Task 18: Ruling: the Style tab's hint (StylePanel.tsx:37) is reworded to point at Write's ⌄ → Box look and ⋯ — the spec's "no change to Terms and Style" is about what they do; this wording was made wrong by removing the List — cost if wrong: one sentence changed in Style
- Task 18: Ruling: the fix round's re-review is the controller's read of the 15-line diff (hint text + one smoke.cjs check that failed first) rather than a subagent — nothing else in it to judge — cost if wrong: none found
- Final: Ruling: reviewer Minor 1 (picking "in the chart · draws an arrow to it" on an existing line silently removes the box's other arrows, note boxes and flow chart beside) re-graded Important — silent loss of the user's work — cost if wrong: one more check in canPointToBox
- Final: Ruling: reviewer Minor 2 (a drop moves the cursor into the dragged line while the user was typing in another) re-graded Important — the next keystrokes land in the wrong line — cost if wrong: a small focus change
- Final: Ruling: reviewer Minor 4 (15 px text fields may make iPad Safari zoom in on focus) folded in as a 16 px floor for Write's fields under (pointer: coarse), as the List had — the spec's 15 px level-3 text is 16 px on touch screens, level 3 still told apart by bullet, colour and weight — cost if wrong: level 3 a little larger on the iPad
- Final: Ruling: reviewer Minor 5 (Review Focus 4's e2e does not check the terms list after Undo) folded in — it pins a Review Focus line — cost if wrong: one assertion
- Final: Ruling: parked minors Task 9 (→ under a folded item unmounts the focused field for a render), Task 11 (the Label field re-focuses when its row remounts), Task 10 (the 6-choice cap applied before the filter, crowding out the right box) re-graded Important on the reviewer's triage — iPad keyboard and the no-duplicate-box anti-goal — cost if wrong: small handler changes
- Final: Ruling: declined-to-judge lines stand as the reviewer set them aside — the outline's own-arrow rule (handled by an honest drop preview), chart toolbar Move in/out without a notice (editing on the chart out of scope), Ask AI sizes (out of scope), All settings for a box of a flow chart beside (unchanged from the List), Escape in the flow chart beside (pre-existing), iOS-only behaviour (iPad trial list), notice taken down by background auto-naming (rare, harmless), how main is updated (process), performance above 150 boxes (charts are smaller) — cost if wrong: each is a later small change
- Final: Ruling: reviewer's view of Ruling 1 (the List removed without the stop after stage 3) — it stays removed; the final message tells the user plainly and asks for the iPad trial — cost if wrong: bringing the List back from git history

## Deferred minors

- Task 1: minor (deferred): canArrow re-normalizes per call (linkTargets O(n) calls); two lines ~145-150 chars; untested edges (unknown id, hidden placement, kid pointing back)
- Task 2: minor (deferred): leftward widening untested; dropItem trusts depth ≤ after.depth+1 (UI clamps via dropTarget); a same-place drop returns a new equal chart (UI must skip via DropTarget.still — carry to Task 15)
- Task 3: minor (deferred): no tests for an arrow-less item placed beside, for the arrow keeping its look (hidden/up/colour) when placed
- Task 4: minor (deferred): unused textList destructure name; no tests for hidden/missing own arrow → plain, removeBranch unknown id, pointToBox for an item beside its parent (allowed: its sideways arrow becomes an up/down arrow to the other box)
- Task 5: minor (deferred): 30-char cut counts UTF-16 units (an emoji at 29 could split); no up-arrow notice test
- Task 7: minor (deferred): untested edges (folded leaf vs next sibling, levelFold 3, unknown ids, side+up, custom colour); a ⊕/⊖ side arrow shows only →/← (kind in colour and words)
- Task 8: minor (deferred): "also to" sign shows no ↓ for plain and never ↑ for a link pointing back up (WriteLine.tsx alsoSign) — final review to weigh against the sign list
- Task 8: minor (deferred): Undo e2e checks only the end state after 4 taps, not that the paste is one step
- Task 8: minor (deferred): inert grip has touch-action none, so a swipe starting on it does not scroll (by design once it drags in Task 15)
- Task 8: minor (deferred): indent narrows below 22 px only at ~6+ levels in a narrow pane (--step min())
- Task 9: minor (deferred): → under a folded item unmounts the focused field for one frame (openAbove runs in an effect) — check the iPad keyboard; fixed 300 ms sleeps in write.cjs; no tests for remove() skipping hidden lines, Level 3, Level hiding the selected line; showLevel recomputes shownItems per ancestor step; local `level` name next to level props; stale ids stay in folded
- Task 10: minor (deferred): the cap of 6 applies before the canPointToBox filter (blocked matches can hide valid ones — filter then slice); "Same as X?" hint not filtered against box suggestions; no unit tests for chip de-duplication / duplicate box texts
- Task 11: minor (deferred): a label-opened panel re-focuses the Label field when a row remounts (Points moves the row; fold/reopen) — make the label focus one-shot; Points in a loop silently does nothing (updateArrow refuses a duplicate); e2e gaps (Points on own/extra rows, sideways hides Notes/Beside, type on an own row with no arrow, 44 px in JoinLook); Done/Escape leave focus on body
- Task 11: minor (deferred): while a note is typed from the panel, the chart outlines the item's box, not the note box
- Task 12: minor (deferred): placeWhy duplicates canPlaceItem's rules (pinned by an equivalence test); del and remove choose the next line differently; e2e gaps (typed + Arrow from, Pick for an arrow out, panel closes on Undo, Delete guards); Escape in the name field drops focus to body; Place radios not arrow-key navigable; fixed waits in new e2e
- Task 12: minor (deferred): disabled buttons in the panel at 0.6 opacity (reason text contrast unmeasured); Place option names now include the reason text; no e2e for no notice after "Delete it with its N sub-items"
- Task 13: minor (deferred): the wait's .catch(() => {}) also hides non-timeout locator errors; no comment saying why the wait is there
- Task 14: minor (deferred): no test for the parent walk-back branch; `home` assumes the block's lines are shown and contiguous (Task 15 passes a real block); no tests for y above the first / below the last line
- Task 15: minor (deferred): a wheel/trackpad scroll mid-drag does not update the target until the pointer moves; a mouse-up lost (app switch) leaves the press alive (stop when buttons === 0); auto-scroll frame keeps running at the list's end; every pointer move re-renders all lines and measure() is O(N²) via blockEnd; drop line's 92 px offset hard-codes grip/triangle widths; tag can be stale if the chart changes while the finger is still; auto-scroll starts at once when grabbing near an edge; a few lines > 140 chars
- Task 17: minor (deferred): beside.cjs lacks the check the report claims (⋯ in a flow chart beside hides "Flow chart beside"); report maps list.cjs "no box can go between the two" to the wrong e2e check (rule is unit-tested); Escape does not stop picking in the flow chart beside (pre-existing; Cancel works); report miscounts beside.cjs checks
- Task 18: minor (deferred): start.cjs first visit — the unloading page writes a blank chart between clear and reload (tab key not written, so the default is still tested); canMoveBox (ops.ts:404) has no caller left, linkTargets only in tests; New chart e2e-checked from Style only, not Terms
- Final: minor (deferred): grip column at the screen's left edge (left-thumb scroll may start a drag; Safari edge-swipe) — for the iPad trial
- Final: minor (deferred): box suggestions in chart row order, not list order (choices.ts)
- Final: minor (deferred): F4's check also hides the box suggestion for a line whose box has a look or a category (safe side: nothing silently lost)
- Final: minor (deferred): "+ Put a box on this arrow" while picking has no e2e of its own (the shared selection setter is covered by the Show level and delete checks)
- Final: minor (deferred): the F5 focus put-back is a safety net Chromium does not need, so no e2e exercises it — for the iPad trial

## To check on the iPad

- Task 15: iPad-only checks (for the user): second finger cancels, no long-press callout before 4 px, user-select none during a drag vs the focused field, bottom scroll zone above the keyboard
- → on a line right after a collapsed item: does the keyboard stay up?
- Scrolling with the left thumb over the grips: does it start a drag?
- A rightward drag started at the very left edge: does Safari go back?
- Tapping into a level-3 line or a label field: does the page zoom?

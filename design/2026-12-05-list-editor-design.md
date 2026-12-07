# One list instead of three tabs

## Why

The user, 5 Dec 2026: "The app is extremely difficult to use with a very
sophisticated user interface; do a complete overhaul". They asked for one big
multi-level list where a child item gets an arrow from its parent, a label
option next to each item, arrow colours beyond green and red, a **Prepare**
button that has the AI turn the text into the list and replace the terms,
terms checked for formatting by an API call (H1 → H₁), level up/down, a box
added to the left or right of a box, icons and borders that show each item's
setting, and fewer buttons. No change to exports: saving the chart is enough.

## Approaches

1. **A list that is a view of the chart (chosen).** The chart model (rows,
   boxes, arrows) stays; the list is derived from it and every list action is
   a chart operation. Layout, exports, Mermaid, terms and the AI keep working.
2. A new outline model compiled into a chart. Cleaner list code, but every
   existing feature (label boxes, joins, feedback lines, files) would need a
   second mapping. Rejected.
3. A plain text box with codes for arrows and labels. That is today's Lines
   tab, which is what the user finds hard. Rejected.

## The list

- Items in forest order (a box, then everything under it). An item is a box.
  Depth = its parent's depth + 1; a box with no parent sits at its row.
- An item's **own arrow** is the one from its parent (the box in the row
  above it hangs under). The round button left of the text shows it: ↓ down,
  ↑ up, ∅ none, with ⊕ / ⊖ for the type, in the arrow's colour. The text
  field's border takes that colour. A pill on the right holds the label.
- Tapping the button opens one popover: direction (down, up, no arrow), type
  (plain, stimulates, inhibits), line (solid, dashed, dotted, thick), colour
  (black, green, red, blue, orange, purple, grey), label.
- **Other arrows** out of a box (a second parent's child, feedback) are link
  rows under the box the arrow starts at: "↩ Hypothalamus", same popover.
- "No arrow" keeps the box where it is: the arrow is kept but hidden
  (`Arrow.hidden`), written to Mermaid as `~~~`.
- One bar for the selected item, above the list so the iPad keyboard never
  covers it: level up, level down, up, down, add, link, look (text, colours,
  border, category of the box), delete. Add opens a menu of four places for
  the new box, each with a picture and a line of words: below, under, to the
  left, to the right. (Four buttons in the bar left no room for the names on
  an iPad held upright.) Enter adds an item below,
  and on an empty item takes it a level up; Backspace on an empty item removes
  it; Tab / Shift+Tab change level on a keyboard.
- Typing is read when an item is left: "+ " or "- " at the start is the
  arrow's type, "(label)" its label, and "A -> B" makes B an item under A.
- A label too long to sit beside its item drops to the line below it. Note
  boxes beside a label, and the joined line's label, are in the arrow's
  settings.
- Level down: the item hangs under the item above it at its level, one row
  lower, with everything under it. Level up: it becomes the next item after
  its parent, one row higher. Delete: the items under it move up to its parent.
- Add left / add right: a box in the same row beside the selected one, joined
  to it by a sideways arrow (`Arrow.side`), or by none. Shown under its host,
  before the boxes that hang from it, with ← / → for the way the arrow points.
  The arrow points at the new box; its settings turn it round or hide it. One
  box on each side at most, and a line of boxes only goes outwards. The label
  stands above the line, between the two boxes; there are no note boxes on it.
  Level up makes it an ordinary item after its host; deleting it gives the
  boxes under it to its host. In "Type as lines" it is a line like any other,
  and stays beside its host while both boxes are in one row.
- Selecting an item selects its box on the chart, and the other way round.

## Prepare

- A notes box at the top of the List tab: big when the chart is empty, folded
  once there is a list. **Prepare** (top bar) sends the notes, or the list as
  text when there are none, through the existing draft + check requests, then
  replaces the list, the chart name and the terms. Undo brings everything back.
- The prompts gain a formatting rule (subscripts, superscripts, Greek
  letters: H₁, CO₂, Ca²⁺, β). Text typed by hand is checked by a small
  request a moment after typing stops: only texts that could hold notation
  (a number, a charge sign, a caret, a Greek letter's name), each once where
  it stands, and not the field being typed in. An answer that changes more
  than notation is not used. The fix is made in place with a notice that
  can undo it; a text put back by hand is left alone. It can be switched
  off in the AI settings.
- Prepare hands no old terms to the AI: the terms are the answer's alone,
  and the typed list of terms goes. The notes, settings and categories stay.
- New chart: empty notes, no terms.

## Shell

Top bar: name, undo, redo, Prepare, Save (the download menu), ⋯ (New, Open,
Writing check, Type as lines, Mermaid code, AI settings: the key, the
notation check, the test of the AI's answers). Left tabs: List, Terms,
Style (chart look and categories). The AI, Build and Lines tabs and the start
screen go; their engines stay.

## Model changes

- `Arrow.color?: string` — line, head and label colour; overrides the type's.
- `Arrow.hidden?: true` — counts for placement, draws nothing.
- `Arrow.side?: 'left' | 'right'` — both boxes in one row; `to` sits on that
  side of `from`; `up` points it back at `from`. One per side per box.
- `Chart.notes?: string` — the text Prepare reads.

## Stages

- [x] A: colour and hidden arrows (model, layout, scene, Mermaid, tests)
- [x] B: outline model and operations (`src/model/outline.ts`, tests)
- [x] C: List tab and new shell
- [x] D: Prepare, terms replaced, formatting check
- [x] E: boxes beside a box
- [x] F: e2e, README, Pages build, live check, review
- [x] G: presets (asked for on 2026-12-05, after F shipped)

## Presets (stage G)

The user asked for diagrams to choose from: (1) a simple flow chart that
branches or converges in one direction; (2) one that splits on the way
down, away from the midline, then comes back to meet in the centre; (3)
two diagrams, one top-down and one bottom-up, meeting halfway in common
boxes; and more where good for medical students.

- A preset is a starting chart with sample text, not a second layout mode:
  the three shapes are topologies the layout already draws (a box with
  several parents is centred between them; arrows can point up).
- `New chart…` opens a chooser: Blank first (it has the focus, so Enter
  gives an empty chart), then Flow chart, Split and rejoin, Two pathways
  that meet, Causes and effects, Feedback loop, Decision path, Drug on a
  pathway, Cycle. Each card is drawn by the layout from the preset itself,
  without its words.
- Sample text is typed over: a box whose id and text are still its
  preset's is selected whole when its field takes the focus.
- Ruling: lines stay right-angled. "With an angle of the arrows going away
  from the midline" is read as the shape (branches spreading out, then
  returning), since 90° lines were the user's own rule. If slanted lines
  were meant, that is a change to the layout engine, not to the presets.
- Ruling: Prepare does not take a preset as a wanted shape; it still
  builds the list from the notes alone.

## Final review (stage F)

A fresh reviewer read the whole overhaul (551430c..ff9be12): 2 Critical,
9 Important, the rest Minor. One fix pass, each fix test first. Suite at
the end: 437 passed, 1 skipped; all five e2e scripts pass.

- Final: fixed Prepare's answer replacing a chart started or opened while it ran — e2e/prepare.cjs "and its answer does not replace the new chart" RED→GREEN, suite 437/437
- Final: fixed an arrow that is not drawn losing its type, label and line in a saved file — mermaid.test.ts "keeps the type, label and line of an arrow that is not drawn" RED→GREEN, suite 437/437
- Final: fixed a box with no arrow listed under the wrong item, or in the middle of another item's branch — outline.test.ts "a box with no arrow from the row above" (4 tests) RED→GREEN, suite 437/437
- Final: fixed Enter and Add re-reading a text that was not typed ("T4 → T3 conversion" split in two, "(1) Check airway" made a label) — e2e/list.cjs "Enter in a text that was not typed leaves it whole", "so does Add under" RED→GREEN, suite 437/437
- Final: fixed brackets at the start of a name read as a label ("(R)-warfarin", "(Pro)renin") — outline.test.ts readTyped cases RED→GREEN, suite 437/437
- Final: fixed a held Backspace deleting the item and going on into the one above — e2e/list.cjs "Backspace held down empties the item and stops there" RED→GREEN, suite 437/437
- Final: fixed the notation fix moving the cursor to the end of the field being typed in — format.test.ts "the cursor in a text whose notation is fixed" and e2e/prepare.cjs "the cursor stays where it was" RED→GREEN, suite 437/437; the joined-line label field now counts as being typed in
- Final: fixed the notation check accepting changed signs, numbers, capitals and line breaks ("-80 mV" → "80 mV", "3-5" → "35", "pH" → "PH", two lines run together) — format.test.ts "never drops a sign, joins two numbers, or changes a capital or a line break" and "asks about a text of two lines on one line" RED→GREEN, suite 437/437
- Final: fixed a chart brought back by Undo after New, Open or Prepare having its texts checked and rewritten — e2e/prepare.cjs "with its texts as they were left, not changed again" RED→GREEN, suite 437/437
- Final: fixed Backspace or Delete on a focused button deleting the selected item, and Enter not pressing the button — e2e/list.cjs "Backspace on a button does not delete the selected item", "and Enter presses the button" RED→GREEN, suite 437/437
- Final: fixed deep items at 820 px wide (iPad upright) whose arrow settings were cut off — e2e/list.cjs "at 820 wide, the arrow settings of a level 9 item are all within reach" RED→GREEN, suite 437/437
- Final: fixed lists pasted from Word (levels given by the bullet, not by indents) — outline.test.ts "reads a list copied from Word, whose levels are its bullets" RED→GREEN, suite 437/437 (graded up from Minor: pasting from Word is a flow the app offers)
- Final: Ruling: a box with no arrow sits under the host, not under the box beside it — the box beside is part of the host's row, so the list reads the way the chart does — if wrong, such a box shows one level off in the list; the chart is unchanged
- Final: Ruling: Safari's confirm-Enter for an input method is left as is — it cannot be tried here, and `isComposing` already guards it — if wrong, Enter that confirms a word may also add an item
- Final: Ruling: "- " at the start of a line stays a bullet or an inhibit mark as before; "A -> B" still splits typed text into two items; "(1) Check airway" typed by hand still gives a label; Tab stays in the list; notes are kept in exported files; Prepare keeps an old arrow's hidden state and colour; the Type button resets a custom colour — each is how the list was designed to read — if wrong, each is a one-line change
- Final: minor (deferred): a wrong key fails without a word in the notation check, which keeps retrying every minute (`useFormatCheck.ts`, `client.ts`)
- Final: minor (deferred): Level up or down drops, without saying so, an arrow whose two boxes end up in one row
- Final: minor (deferred): the Link and Look buttons' accessible names lack the word they show (`ListPanel.tsx`)
- Final: minor (deferred): "Type as lines" can regroup a box with two parents in the list (`outline.ts`)
- Final: minor (deferred): the dialogs keep no focus inside them and do not give it back when they close


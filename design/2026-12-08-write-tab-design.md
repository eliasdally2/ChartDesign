# The Write tab — design

Status: written 2026-12-08 after the user approved the mockups; waiting for the user's approval of this document.
Mockups (private Claude canvas): https://claude.ai/artifact/82YwCK4YJGzAFNMu71cCd8 — board 1 is a clickable prototype, board 2 shows four moments it doesn't.

## Why

The user, 2026-12-08: "make the items in the same level appear in the same style, so it's easy to know what is happening; allow the option to collapse child items belonging to the same item … so editing can be easier. Also … add the option to write my own flowchart, with automatically generated list, composed of multi level, that understands if an item is written as a lower level (level 2 in row 2) while coming under level 1 bullet in the first row, then the item in level 2 is the child of the first item; of course as writing goes, the panels get updated as info is added to any of them."

On the List as it is: "The buttons are not very intuitive, so many settings to change despite not being helpful, the buttons saying move up or down can be misunderstood in moving the actual item up or down from a location point of view or from an order point of view as increasing or decreasing their levels."

On what the new panel holds: "For each item that is added, everything can be configured, using drop down lists, auto complete, toggling labels on or off and adjusting their text, adding other arrows, changing the arrow type, … this panel for the text adding has to cover all of the functionality of the app, but in an easy to understand user interface and easy to interact with; so it should be more intuitive and behave in a smart way."

ChartDesign has one user. They build medical flow charts (⊕ green stimulates, ⊖ red inhibits) on an iPad in Safari, mostly by touch, from the GitHub Pages build and the Claude page.

## What the user decided

- **A Write tab** beside Terms and Style, where the chart is written as a multi-level bulleted list: each line is a box; a line one level in is a child of the line above it, with an arrow from it.
- **Write replaces the List.** Built in stages: the List stays until Write does everything it does, then the List goes.
- **One look per level.** All items of one level look alike, whatever their arrow. The arrow type becomes a small sign before the text instead of colouring the whole item.
- **Collapse.** A button on an item with sub-items hides everything under it.
- **Reorder by dragging**, not with Move up / Move down buttons: "make these items (along with their children) draggable, it's more intuitive and easier to understand." (Earlier the user ruled out dragging boxes on the chart; that still holds. This is dragging lines of the list.)
- **Settings hidden until asked for:** "Keep the design of the arrows / labels / text / ... hidden by default unless the user clicks on a button to reveal the styling settings of that item."
- **The mockups, as drawn:** the user answered "Looks right" to the written proposal, to the drag and hidden-settings changes, and to both boards.

## Goals

- Write a chart as an indented list, with the chart redrawing as you type, and edits made on the chart showing in the list.
- Every function of today's List is reachable from Write, in plain words that can't be read two ways.
- Each level has one look; collapsing and dragging make long charts easy to edit on an iPad.
- Then the List goes, with nothing lost.

## Non-goals

- No change to the chart's layout engine, its look, or the Mermaid / JSON file formats.
- No change to the Terms and Style tabs, to editing on the chart (the + buttons and the toolbar there), or to Ask AI beyond moving it to the top of Write.
- Collapsing does not hide anything on the chart.
- No dragging of boxes on the chart.

## Anti-goals (a failure even if it works)

- A row of buttons on every line, or settings shown before they are asked for.
- Any control whose words could mean two things (the user's example: "move up" as up the chart or up the order).
- A drag that starts by accident while scrolling or typing on the iPad.
- Losing text: an item, a label or a link that disappears after a drag, a level change or a paste, other than what the user deleted.
- Two copies of one box because the user picked a name that was already in the chart.

## Constraints

- iPad Safari, touch first: every button at least 44 × 44 px; nothing shown only on hover.
- React 19, strict TypeScript, vitest; the custom layout engine; Mermaid stays the file format.
- The chart model stays the only copy: Write is a view of `outline(chart)` (`src/model/outline.ts`) and changes the chart only through model operations, through `apply` (so Undo, capitals and kept terms work as they do today).
- Works the same in the Claude page build (`--mode page`).

## Approaches

1. **A new Write panel beside the List, sharing parts; the List removed at the end** (chosen — it is the user's "Write replaces it", built in stages). The List keeps working until Write covers it. Parts both need (the arrow-type marks, the flow-chart-beside row, the box look) move to shared files first.
2. **Rework the List in place into Write.** Less duplicated code for a while, but the user has no working List during the change, and most of the List's row and toolbar code is replaced anyway.
3. **One big text box parsed into the chart.** Rejected with the user: when a line is edited, the app can't tell a renamed box from a new one, so arrows and looks could jump to the wrong box; and a per-level look and collapse buttons need separate lines.

## The design

### What a line shows

From left to right, each line is about 48 px tall:

1. **Grip ⠿** (44 px wide): hold and drag to move the item (below).
2. Indent of 22 px per level.
3. **Collapse ▾ / ▸** on an item with sub-items (44 px tall); an empty space of the same width otherwise, so texts of one level line up.
4. **Bullet** of its level: ● level 1, ○ level 2, ▪ level 3, ▫ level 4, then again from ●. Each level also has a colour (blue `#2459d6`, purple `#7a4fd0`, amber `#a15c07`, slate `#4b5563`) used for its bullet and for a thin guide line drawn down the left of its sub-items, and a text weight and size (17 px bold, 16 px medium, 15 px regular, 15 px regular).
5. **Arrow sign** of its own arrow, small, in the arrow's colour: ↓ plain, ⊕ stimulates, ⊖ inhibits, ↑ when it points back up (⊕↑, ⊖↑ for those types), · no arrow (a hidden arrow). A box beside another shows → or ← instead of ↓. None on a level-1 item.
6. **The text**, a growing text field: long text wraps onto more lines; nothing is cut off.
7. **The label** of its own arrow, if it has one, in grey italics.
8. **"+3 hidden"** when collapsed.
9. **⚙** (44 × 44): opens this item's settings under it.

Under the line, always shown: each **other arrow** that starts at this box, as a small grey line "→ also to *Glucagon release* ⊖", and the hints the List shows today under a line (capital letters "Keep as typed", "Another box has the same text — Make them one box", term suggestions while typing).

The selected item has a light blue background. A line the AI's last answer changed is marked as in the List today.

### Writing

These work as in today's List, through the same model functions (`addItemAfter`, `commitTyped`, `parseOutlineText` / `pasteItems`, `outdentItem`, `indentItem`, `removeItem`):

- **Enter** makes the next item at the same level. **Enter on an empty sub-item** moves it out one level.
- **Tab / Shift+Tab** (keyboard) move the item in or out a level, with its sub-items.
- **Backspace** in an empty item removes it.
- **Alt+↑ / Alt+↓** (keyboard) move it before or after its neighbour of the same level.
- **Pasting** several lines from Word, Notes or an email keeps their levels.
- **Typing shortcuts** are read when the line is left or Enter is pressed: `+ ` stimulates, `- ` inhibits, `(label) text`, `A → B → C`; a name already in the chart in a chain gets an arrow to that box.
- **Suggestions** under the line while typing: the chart's terms, as today. New: a suggestion that is the text of **another box in the chart** says "in the chart · draws an arrow to it"; picking it makes this line that box: the item is joined with the existing box (as "Make them one box" does today), so the box is not doubled and an arrow from this item's parent goes to it.
- An "Add an item" button at the end of the list, and the first-time tips, reworded for Write (no Move in / Move out; how to drag; the shortcuts).

### Collapse

- ▾ / ▸ on an item with sub-items hides or shows everything under it. Collapsed, it shows "+N hidden" (N = all items under it, at every level).
- **"Show: Level 1 · Level 2 · Level 3 · All"** above the list collapses every item of that level that has sub-items and opens the ones above it; All opens everything. The pressed button shows which applies until the user folds or opens an item by hand.
- Collapsing only tidies the list; the chart shows everything.
- When an item is selected on the chart, or becomes selected any other way (a search, a new item, an Undo), every item above it opens so it can be seen, and the list scrolls to it.
- What is collapsed is kept while the app is open, by box id. It is not saved in the chart file.

### Dragging

- Dragging starts **only from the grip**, with one finger, the mouse or the pen; anywhere else scrolls and selects text as usual. The grip has `touch-action: none`.
- While dragging: the item and its sub-items stay in place, faded; a small card with the item's text ("+ 3 sub-items" if it has some) follows the finger; a **blue line** shows where it will land. The line starts at the indent of the level it will land at, and a tag on it says "Level 3 · under “Insulin release”" (or "Level 1 · top level").
- **Where:** the gap is the one between the two visible lines nearest the finger. The block being dragged doesn't count, so its own gaps mean "the same place".
- **Which level:** the item's level plus one per 28 px the finger has moved right (minus to the left), kept within what that gap allows: from the level of the next visible line (so the next line never becomes its sub-item by accident) to one more than the previous visible line (so it can become that line's last sub-item; if that line is collapsed, it opens). At the top it can only be level 1.
- Moving the finger near the top or bottom edge of the list scrolls it.
- **Dropping** moves the item, with everything under it, to that place and level, in one step that one Undo takes back. Letting go where it started, at the same level, changes nothing. A drop at the same gap with another level is the same as Move in / Move out.
- A tap on the grip without moving does nothing.
- Its arrows: the item hangs from its new parent with its own arrow (keeping its type, label and look); with no arrow before, it gets a plain one, as Move in does today; at level 1 it has none. Its other arrows keep pointing at the same boxes, as when an item moves a level today (`moveSubtree` in `outline.ts`): one whose two boxes end up in one row goes, and its label stays as a term.
- The drag is cancelled by a second finger, the system taking the touch (pointercancel), or Escape on a keyboard.

### Settings (⚙)

Tapping ⚙ opens a card under the line; tapping ⚙ again, or Done, closes it. Only one card is open at a time; opening one does not bring up the keyboard. The card's title says what it is about: "Arrow from “Insulin release”", or "Top level: no arrow comes into it".

Shown first, for an item with an arrow:

- **Arrow type:** Plain · Stimulates · Inhibits · No arrow (four buttons with their signs).
- **Label:** a switch; on, a text field with term suggestions. Turning it off clears the label; its text stays as a term.

Then four sections, each closed until tapped (▸ with a short summary of what is set):

1. **More about this arrow** (items with an arrow): Line (Solid, Dashed, Dotted, and Thick); Colour (the type's colour, or one of the palette's other colours); Points (↓ Down, from “parent” / ↑ Back up to “parent”; for a box beside another: toward it or away from it); **+ Put a box on this arrow** (where the chart allows one, as + on an arrow does now); **+ Note box beside the label** and the list of note boxes with their texts; **+ Flow chart beside the arrow** / Edit it / Remove it; **Label the joined line…** when the arrow runs together with others into its box.
2. **Box look:** today's look panel for a box (keep as typed, text, fill and border colours, border width, corners, category, back to the chart's look).
3. **Arrows to other boxes** (summary: "2 arrows" or "none yet"): each other arrow as a row — "→ Glucagon release", its type, and × to remove it; tapping the row opens the same controls as the item's own arrow (type, label, line, colour). Below: a field "Type the name of a box" that suggests boxes as you type (up to 6; boxes in its own row, or already joined to it, shown greyed with why, as the List's picker does), and **Pick on the chart**, which starts today's "tap the box the arrow should go to" mode.
4. **Place, or delete:** Under “parent” · Left of “parent” · Right of “parent” (for an item with a parent; Left/Right disabled, with the reason, where a box is already on that side). **Delete “text”**: with no sub-items it goes at once; with sub-items it asks: "Delete only this one: its sub-items move up a level" / "Delete it with its N sub-items" / Cancel. Undo brings it back either way.

The chart's toolbar "All settings" for a box opens that item's card with Box look open.

### The rest of the tab

- **Tabs:** Write · Terms · Style. While both exist, List stays as a fourth tab; it goes in the last stage.
- **Ask AI** sits at the top of Write as one line ("Ask AI — notes, or a picture of a chart") that opens the Ask AI box as it is today.
- **Selection both ways:** tapping a box on the chart selects and shows its line; tapping a line selects its box. Tapping an arrow on the chart selects the line that owns it (its own arrow or one of its other arrows) without opening the card.
- **While picking the end of a new arrow** (Pick on the chart), lines show which boxes it can go to, as the List does today.
- The flow-chart-beside editor opens over the list as it does from the List today.

### Keeping list and chart in step

Write draws from `outline(chart)` on every change, so whatever changes the chart — the chart's own tools, Ask AI, Undo, Terms renaming a term — shows in the list at once; Write's own edits go through `apply` like the List's.

## New model operations

In `src/model/outline.ts`, each returning the chart unchanged when it can't apply:

- `dropItem(chart, id, spot: { after?: string; depth: number })` — moves the item with everything under it so that it is listed right after `after` (the last item before the gap, in the whole list, not counting the item's own block; none = the top) at list depth `depth` (0 = level 1). Its parent is the nearest item at or before `after` with depth `depth − 1`; it goes in the row under that parent, placed among that row's boxes after the last box listed before the gap in that row (else before the first listed after it); never between a box and a box beside it. Built on `moveSubtree` with `link: true`.
- `placeItem(chart, id, place: 'under' | 'left' | 'right')` — turns an item into a box beside its parent (its own arrow becomes the sideways one; its sub-items come up a row with it), or back under it.
- `canPlaceItem(chart, id, place)` — whether that is possible (the rules of `canAddBeside`).
- `removeBranch(chart, id)` — removes the item and everything under it; their texts stay as terms (as `removeItem` does).
- `useBoxFor(chart, id, otherId)` — makes the item the box `otherId`: joins the two as "Make them one box" does, for that one pair only.

## Testing

- Unit tests for each new operation (every box, arrow and label accounted for; nothing lost but what is removed; drops at the top, the end, into a collapsed item, beside boxes, items with links, items with no arrow).
- Unit tests for the pure parts of Write: which lines show when items are collapsed; the "Show level" sets; the gap and level a drag point gives.
- A component test or e2e for each part of the line, the card and its sections.
- e2e (`e2e/write.cjs`, `e2e/write-drag.cjs`) in Chromium with an iPad-sized touch viewport: typing with Enter, Tab, shortcuts and paste; collapse; Show level; ⚙ and each section; picking a name already in the chart; delete with sub-items; dragging by touch (pointer events from touch, not only the mouse), to a new place and a new level, with auto-scroll; dragging cancelled; the chart following each change; Undo after each.
- Every existing e2e script that uses the List is moved to Write before the List goes.

## Left to the builder

- Splitting Write into files, and which List parts move to shared files.
- Exact colours and spacing beyond what is given here, kept close to the mockup and the app's styles.
- How the auto-scroll speed grows near the edge.
- Whether a component test or an e2e covers each card section.

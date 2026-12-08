# A simpler editor: three ways in (M) — design

Status: draft for the user's approval, 2026-12-08.
Research behind it: `design/2026-12-08-editor-research.md`.

## Why

The user, 2026-12-08: "Right now there are multiple ways the diagram can be created, try to merge them into less ways, but make those panels smarter, with easier to edit values, more intuitive, and more helpful editing tools and buttons."

ChartDesign has one user. They build medical flow charts (⊕ green stimulates, ⊖ red inhibits) on an iPad in Safari, from the GitHub Pages build, mostly by touch. Asked where they do most of the work, they agreed with: **the list, plus editing on the chart, with typed lines working inside the list.** They added: "make the typing more intuitive, so using buttons like tab / control tab moves the bullet point inward or outward just like Word … this makes the app understand that those stuff written after the tab belong to the item above them."

Today there are eight ways to make or change a chart: the list, the Notes box with Prepare, Type as lines, Chart from a picture, the New chart dialog with presets, Open a file, the Mermaid code view, and double-tap editing on the chart. They overlap, and the best of them are hidden (double-tap, Tab).

## What the user decided

Each point of the proposal was marked by the user; these are theirs.

- **One chart, several views.** Tapping a box on the chart highlights its item in the list, and the other way round; a change made on the chart shows in the list. Implement.
- **Big + buttons around the selected box**, adding a connected box below or beside it; and **a + on an arrow** to add a step in between. Implement.
- **Edit right on the chart:** a box's or an arrow's text typed on the chart, with a small toolbar next to it for type, colour and delete. Implement.
- **AI as one box in the editor:** it takes notes, a picture or a change, and shows what changed with **Keep / Undo** instead of rebuilding everything. Implement.
- **Never** allow dragging boxes. Don't build controls that only appear on hover, or typed code as the main way in.
- **Three ways in:**
  1. **Build:** the list, where any item also accepts `A → B`, so Type as lines folds in; plus the editable chart.
  2. **Ask AI:** one box for notes, a picture or a change, checked before keeping.
  3. **Start:** one screen for a blank chart, a preset, a picture, notes or a file. Mermaid code moves under Save and Open.
- **The list is the centre**, with the chart beside it and editable.
- **Typing like Word's SmartArt text pane:** Tab moves an item in, under the item above (it gets an arrow from it); the opposite key moves it out.
- **Built in stages, list first** (approach A below; the how was left to me and the user was told).

## Goals

- Three ways in instead of eight, each doing more.
- Everything can be done by touch with the on-screen keyboard, which has no Tab key. Keys are a bonus for a hardware keyboard, never the only way.
- What is already good stays: the list as a view of the chart, undo for every change, the layout rules, Mermaid as the file format.

## Non-goals

- New kinds of chart, free positioning, sharing or collaboration.
- Changes to the layout rules or to the saved file format (Mermaid plus `%% cd:` lines).
- A new AI provider: the OpenAI client with the user's own key stays.

## Anti-goals (a failure even if it works)

- An AI change that replaces the chart and loses careful edits without the user seeing what changed.
- A control that only shows on hover, or a tap target smaller than 44 × 44 px.
- A second copy of the chart that can drift from the list. The chart model stays the only copy; the list and the drawing are views of it.
- Dragging boxes to place them.
- A stage that leaves the live app worse to use than before it.

## Constraints

- iPad Safari, touch first; the on-screen keyboard has no Tab key. Safari keeps Ctrl+Tab for switching browser tabs, so it cannot be used: **Shift+Tab** moves out, as in Word.
- The layout engine places every box and line. Buttons on the chart are drawn over the layout; they never move anything.
- Every change goes through the app's `apply` with undo; an AI change is one undo step.
- Each stage ships to GitHub Pages (`npm run build:pages`) and passes the unit tests and every e2e script, including the iPad ones.
- Old saved settings keep working: a saved tab that no longer exists opens the list.

## Approaches

- **A. In stages, list first (chosen).** Four stages, each live before the next: typing in the list; editing on the chart; the Ask AI box; the Start screen and Mermaid under Save. The user can try each on the iPad and correct course. Costs more releases.
- **B. Chart editing first.** The most visible change comes first, but the list, where the user works most, waits.
- **C. All at once.** One switch at the end; nothing to try for a long time, and harder to tell which part went wrong.

## The design

### Stage 1: typing in the list (Build)

Today a list item already reads `+ ` / `- ` at its start as the arrow's type, `(label) ` as its label, and `Stress -> CRH -> Cortisol` as a chain of items, each under the one before. Tab and Shift+Tab already move an item in and out, and a pasted indented outline already becomes nested items. Stage 1 makes these visible, adds what Type as lines can do, and removes the Lines tab.

- **Move in / move out by touch.** While an item is being typed in, two buttons sit at the start of its row: move out (⇤) and move in (⇥), each at least 44 px. They do what Shift+Tab and Tab do. The list toolbar's *Level up* / *Level down* are renamed **Move out** / **Move in** with the same icons, so the words match.
- **Tab on an empty new item** (after Enter) puts it under the item above, so what is typed next belongs to that item, as in Word. This works today with a keyboard; it is kept and tested.
- **Everything Type as lines understands, inside an item:**
  - arrow words after an arrow: `Insulin → inhibits → Glucose output`, `ACTH → leads to Cortisol` (type and label, as `parseNL` reads them);
  - `(stimulate)` / `(inhibit: label)` after the arrow, as well as before the text as today;
  - **a name that is already a box** in the chart makes an arrow to that box instead of a new box with the same text. The item shows it as a link ("also to …"), as links show today. Matching is the same as Type as lines uses (same text, ignoring case and spacing).
  - an arrow up: if the named box is higher in the chart, the arrow points up, as Type as lines decides today.
- **Pasting several lines** into an item accepts both indented outlines (tabs, spaces, bullets, numbers) and lines of connections (`a → b`), mixed.
- **The Lines tab goes.** A saved `lines` tab opens the list.
- The *Check the writing* view stays under ⋯; it is not a way in.

### Stage 2: editing on the chart (Build)

- **Selection in step both ways.** Tapping a box or arrow on the chart selects its item in the list and scrolls the list to it (as today). Selecting an item in the list now also scrolls the chart to show that box, if it is out of view, and marks it.
- **+ buttons around a selected box**, at least 44 px, drawn over the chart beside the box (outside it, never over its text):
  - **below:** a new box under it, with an arrow from it (as *Add* under an item in the list);
  - **left / right:** a new box in the same row, beside it, under the same box above (a sibling, as Enter adds in the list). For a box in the top row, a new top box beside it;
  - **above:** a new box between it and the box above it, the arrow running through the new box; for a top-row box, a new box above it with an arrow down to it.
  The new box is selected and its text editor opens at once on the chart, so the user can type straight away.
- **+ on a selected arrow,** at the middle of its line: a step in between (a new box in a new row between the two, the arrow running through it). Same result as *above* on the arrow's lower box.
- **Typing on the chart.** A tap on a box that is already selected opens its text editor on the box (today this needs a double tap, which stays). Tapping an arrow's label, or *Label* in the toolbar, edits the label on the chart in the same way. Enter or a tap elsewhere finishes. What is typed is read as in the list (stage 1), so `A → B` works here too.
- **A toolbar by the selection,** one row of buttons of at least 44 px, placed above the selection (below it when there is no room above), never covering it:
  - for a box: Edit text, the type of the arrow into it (plain / ⊕ / ⊖), category colour, Note box, Move in / Move out, Delete;
  - for an arrow: type (plain / ⊕ / ⊖), Label, colour, line (solid / dashed), direction (down / up), Delete.
  Anything else stays in the list's settings, reached with a **More** button on the toolbar that opens the item's settings in the list.
- Nothing is dragged; nothing appears on hover. The + buttons and toolbar show only while something is selected, and go when the selection is cleared (a tap on empty space).

### Stage 3: the Ask AI box

- **One box at the top of the list**, replacing the Notes box, the *Prepare* button in the top bar and *Chart from a picture…* in the ⋯ menu. It holds text and has two buttons: **Ask** and a camera / picture button.
- **What it does with the text:**
  - **Notes** (on a blank chart, or several sentences of notes): what Prepare does today, two requests (a draft, then a check), the chart's terms and the medical notes. On a chart that already has boxes, the notes are **added** to it, not used to replace it.
  - **A change** ("add cortisol under ACTH, and make it inhibit CRH"): a new request that sends the current chart and the instruction and gets back a list of changes (add, rename, remove, re-type an arrow, move under another box), applied to the chart.
  - The app decides which by the text: a short instruction (one or two sentences) on a chart that has boxes is a change; anything else is notes. A wrong guess costs one Undo, and the result card says which it did.
- **A picture**, from the picture button: the chart-from-a-picture request as today; on a chart with boxes it is added, not replacing.
- **Check before keeping.** After any AI answer, the new and changed boxes and arrows are marked on the chart (a coloured outline) and in the list, and a bar shows what was done ("Added 4 boxes, changed 1 arrow") with **Keep** and **Undo**. Undo puts the chart back as it was, in one step. Keep clears the marks. Editing the chart also counts as Keep.
- The text stays in the box after Ask, so it can be changed and asked again.
- AI settings (the key) stay under ⋯.

### Stage 4: the Start screen, and Mermaid under Save and Open

- **New chart…** (in ⋯) opens one Start screen with: **Blank**, the **presets**, **From a picture**, **From notes** (a blank chart with the Ask AI box focused), and **Open a file** (`.md`, `.mmd`, `.json`). It also opens on the first visit, when there is no saved chart. Undo brings the previous chart back, as today.
- **Mermaid code** leaves the views: the Save menu gets **Mermaid code…** (show, copy, and edit it, as the Mermaid view does today), and Open accepts pasted Mermaid code as well as a file.
- The ⋯ menu ends with: New chart…, Check the writing, AI settings.

## Keeping list and chart in step

The chart model is the only copy. The list (`outline`) and the drawing are read from it after every change; selection is one shared value. Every button, on the chart or in the list, calls the same model operations (`addChildItem`, `addItemAfter`, `indentItem`, `insertRowAbove`, `removeItem`, …), so both views always agree.

## Testing

- Model operations (sibling, step in between, a name that is a box becoming a link, arrow words in items) get unit tests first.
- Each stage gets e2e steps on iPad sizes with touch: tap targets ≥ 44 px, nothing that needs hover, the on-screen-keyboard path (buttons, not Tab), and the keyboard path (Tab, Shift+Tab).
- AI change requests are tested against recorded answers, like the other AI features; the decision between notes and a change gets unit tests.
- After each stage: whole suite, every e2e script, Pages build, the e2e scripts again against the live site.

## Left to the builder

Icons, exact wording, colours of the marks, how the toolbar flips near the edges, the change request's prompt and answer schema, and how the notes-or-change rule is written, within what this document says.

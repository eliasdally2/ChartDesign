# A simpler editor: three ways in (M) — design

Status: approved by the user, 2026-12-08. Shipped in four stages, each live on GitHub Pages: typing in the list (stage 1), editing on the chart (stage 2), the Ask AI box (stage 3), and the Start screen with the Mermaid code under Save (stage 4).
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

### Added by the user later on 2026-12-08

- **Every edit shows in every panel.** "Ensure that any edit / text typing / arrow / .. is always mirrored in the other app's panels, so that I can start editing a graph in one panel and continue in the other panels as long as it is the same diagram."
- **Terms, important phrases and categories are kept until a new chart.** When boxes are deleted but the chart is still the same one, the terms, phrases and categories written in their panels stay, "since they can get reused", and stay in the drop-down list. They go only when deleted in their own panel, or when a new chart is made.
- **Capital letters, done correctly.** Every box's text is capitalized, wherever it was typed, and shows capitalized in every panel. Next to the capitalized text is a button **"Don't capitalize this"**; pressing it keeps the user's own input, in every panel.
- **Answers to the two questions left after the review:** notes asked again on a chart that has boxes **add** to it (the user's edits stay), with a separate one-line field for changes (my proposal, taken); capital letters are **sentence case**, and **arrow labels are capitalized too**.
- **Changed by the user after reading the plan (2026-12-08):** asking with notes should "make the ai recreate the diagram I have with the extra notes, so it adds more information, so it should be allowed to recreate it entirely … even if it will move some boxes." So notes no longer add box by box: the AI rebuilds the whole chart from the current chart and the notes.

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

### Every panel is a view of the one chart (all stages)

The chart model is the only copy of the chart; every panel reads it and writes to it through `apply`. No panel keeps its own copy of a text beyond the field being typed in, and that field writes through on every keystroke, as the list does today. So an edit started in one panel can be carried on in any other: the box being typed in the list can be tapped on the chart and typing goes on there, with the same text and one undo step.

- Typing in a list item shows in the chart at once. What the typing means beyond its text (`A → B` making an item under it, `+ ` making the arrow ⊕) is read when the item is left or Enter is pressed, as today, so items do not appear and move while the user is still typing.
- The panels that keep text of their own today are folded in: the Lines tab goes (stage 1); the Mermaid code view (stage 4) follows the chart while it is open, and an edit there changes the chart.
- Each stage's e2e tests make an edit in one panel and check every other: list ↔ chart (text, arrow type, label, new and deleted boxes), chart toolbar ↔ list settings, Terms ↔ boxes, Style ↔ boxes, Ask AI ↔ list and chart, Mermaid code ↔ chart; and they start an edit in one panel and finish it in another.

### Terms, phrases and categories are kept until a new chart (stage 1)

- When a change takes a text out of the chart (a box, note box or arrow label is deleted, from any panel or by an AI change), the text **stays a term**: it is kept with the chart, saved in its file, listed in the Terms panel as not used in the chart, and offered in the drop-down suggestions as today's unused terms are.
- Changing a text (typing, fixing a typo, renaming) does not keep the old text; only deleting does. (My call: otherwise every half-typed word would become a term.)
- A kept term goes only when it is deleted in the Terms panel, or when a **new chart** is started (New chart, the Start screen, a chart from a picture). Opening a file brings that file's own terms.
- Notes asked in the Ask AI box add the answer's terms to the chart's terms and take none away (today's Prepare replaces them), even though the chart itself is rebuilt. (My call, following the user's rule that terms go only with a new chart.)
- Meanings and other names given to a term already stay; categories already stay when their boxes are deleted. Both get tests so it stays that way.

### Capital letters (stage 1)

- **What is capitalized:** sentence case, the first letter only ("Insulin resistance"), of every text that names something in the chart: chart boxes, note boxes, the boxes of a flow chart beside an arrow, arrow labels and the labels where lines join, terms and their other names, category names, and the chart's name. The rest of the text is left as typed. (The user chose sentence case and labels. Category names, other names and the chart's name are my call, from "in all text fields".) The notes in the Ask AI box are the user's own writing and are not changed.
- **Correctly:** the first word is judged once it is finished (a space, an arrow or the end of typing follows it), so names that start with a small letter stay as they are: a first word with a capital or a digit after its first letter (`cAMP`, `pH`, `mRNA`, `p53`, `mTORC1`), one starting with a Greek letter (`α-cells`, `β-blockers`), one on a short list of small-letter medical names (`iNOS`, `eNOS`, `siRNA`, `kDa`, …), or a term the chart's Terms list spells with a small letter.
- **Wherever the text comes from:** typing in any panel, pasting, the AI, presets, and files opened (a box saved as kept-as-typed stays so).
- **"Don't capitalize this":** a button next to the text, shown on the item being typed and in the chart's text editor right after the app capitalizes it, and in the box's toolbar and settings afterwards. Pressing it puts the first letter back as typed and marks the text to be kept as typed (`keepCase` on the box, arrow, join or term, saved in the file); every panel then shows the typed form. The same place offers to capitalize it again.
- The writing check's "starts with a small letter" warning skips texts kept as typed.

### Stage 1: typing in the list (Build)

Today a list item already reads `+ ` / `- ` at its start as the arrow's type, `(label) ` as its label, and `Stress -> CRH -> Cortisol` as a chain of items, each under the one before. Tab and Shift+Tab already move an item in and out, and a pasted indented outline already becomes nested items. Stage 1 makes these visible, adds what Type as lines can do, and removes the Lines tab.

- **Move in / move out by touch.** While an item is being typed in, two buttons sit at the start of its row: move out (⇤) and move in (⇥), each at least 44 px. They do what Shift+Tab and Tab do. The list toolbar's *Level up* / *Level down* are renamed **Move out** / **Move in** with the same icons, so the words match.
- **Tab on an empty new item** (after Enter) puts it under the item above, so what is typed next belongs to that item, as in Word. This works today with a keyboard; it is kept and tested.
- **Everything Type as lines understands, inside an item:**
  - arrow words after an arrow: `Insulin → inhibits → Glucose output`, `ACTH → leads to Cortisol` (type and label, as `parseNL` reads them);
  - `(stimulate)` / `(inhibit: label)` after the arrow, as well as before the text as today;
  - **a name that is already a box** in the chart makes an arrow to that box instead of a new box with the same text. The item shows it as a link ("also to …"), as links show today. Matching is the same as Type as lines uses (same text, ignoring case and spacing). Only a name typed after an arrow (`… → Cortisol`) is matched: typing or renaming an item's own text to a name another box has never merges the two, and two boxes may still have the same text. (My call: a merge the user did not ask for would be hard to notice and undo.)
  - an arrow up: if the named box is higher in the chart, the arrow points up, as Type as lines decides today.
- **Pasting several lines** into an item accepts both indented outlines (tabs, spaces, bullets, numbers) and lines of connections (`a → b`), mixed.
- **The Lines tab goes.** A saved `lines` tab opens the list.
- The *Check the writing* view stays under ⋯; it is not a way in.

### Stage 2: editing on the chart (Build)

- **Selection in step both ways.** Tapping a box or arrow on the chart selects its item in the list and scrolls the list to it (as today). Selecting an item in the list now also scrolls the chart to show that box, if it is out of view, and marks it.
- **+ buttons around a selected box**, at least 44 px, drawn over the chart beside the box (outside it, never over its text):
  - **below:** a new box under it, with an arrow from it (as *Add* under an item in the list);
  - **left / right:** a new box beside it, joined to it by a sideways arrow, as the list's *To the left* / *To the right* do (the boxes beside a box the user asked for earlier). A second box in the same row under the same box above comes from **below** on that box above. (My call: "a connected box beside it", and one meaning for left/right in both panels.);
  - **above:** a new box takes its place, with an arrow from the new box down to it. The arrow that came into it from the box it hangs under in the list now comes into the new box instead; other arrows into it stay as they are. It and everything that hangs below it move down one row, and the rows below are pushed down where needed so no arrow ends up running inside a row. For a top-row box, a new top box above it. (My call: today's `insertRowAbove` sends every arrow between two rows through a new box, which would join boxes the user did not touch.)
  The new box is selected and its text editor opens at once on the chart, so the user can type straight away.
- **+ on a selected arrow,** at the middle of its line: a step in between. The arrow's lower box and what hangs below it move down a row, the new box takes the lower box's place, and only this arrow runs through it (its type and label stay on the part into the new box). Shown on down arrows between neighbouring rows; a long, upward, loop or sideways arrow has no + (where a new row would go is not clear). (My call.)
- **Typing on the chart.** A tap on a box that is already selected opens its text editor on the box (today this needs a double tap, which stays). Tapping an arrow's label, or *Label* in the toolbar, edits the label on the chart in the same way. Enter or a tap elsewhere finishes. What is typed is read as in the list (stage 1), so `A → B` works here too.
- **A toolbar by the selection,** one row of buttons of at least 44 px, placed above the selection (below it when there is no room above), never covering it:
  - for a box: Edit text, the type of the arrow into it (plain / ⊕ / ⊖), category colour, Note box, Move in / Move out, Delete;
  - for an arrow: type (plain / ⊕ / ⊖), Label, colour, line (solid / dashed), direction (down / up), Delete.
  Anything else stays in the list's settings, reached with a **More** button on the toolbar that opens the item's settings in the list.
- Nothing is dragged; nothing appears on hover. The + buttons and toolbar show only while something is selected, and go when the selection is cleared (a tap on empty space).

### Stage 3: the Ask AI box

- **One box at the top of the list**, replacing the Notes box, the *Prepare* button in the top bar and *Chart from a picture…* in the ⋯ menu. It has two fields, each with its own button, and a camera / picture button:
  - **Notes** (the notes field, kept with the chart as `chart.notes` is today) and **Ask**: two requests as Prepare makes today (a draft, then a check), giving boxes, arrows, the chart's terms and the medical notes. On a blank chart this builds the chart. On a chart that already has boxes, the request sends the **current chart** (its lines) with the notes, and the AI **recreates the whole chart** from both (the user's choice): it keeps what the current chart shows unless the notes say otherwise, adds what the notes add, and may rearrange it, so boxes can move. The new chart takes the old one's place; boxes with the same text keep their look, category and kept-as-typed choice, and the chart keeps its terms, categories, notes and settings. Undo brings the old chart back. So notes can grow a sentence at a time and be asked again.
  - **A change** (a one-line field under the notes, "add cortisol under ACTH, and make it inhibit CRH") and **Change**: a new request that sends the current chart and the instruction and gets back a list of changes (add, rename, remove, re-type an arrow, move under another box), applied to the chart. It never touches the notes. The field empties once the change is kept.
- **A picture**, from the picture button: the chart-from-a-picture request as today, which makes a new chart in place of the old one (its terms go, as with any new chart); Undo brings the old chart back. (My call: as today, and the same as *From a picture* on the Start screen.)
- **Check before keeping.** After any AI answer, the new and changed boxes and arrows (judged by their text, since a rebuilt chart has new ids) are marked on the chart (a coloured outline) and in the list, and a bar shows what was done ("Added 4 boxes, changed 1 arrow") with **Keep** and **Undo**. Undo puts the chart back as it was, in one step. Keep clears the marks. Editing the chart also counts as Keep.
- The notes stay after Ask, so more can be written and asked again.
- AI settings (the key) stay under ⋯.

### Stage 4: the Start screen, and Mermaid under Save and Open

- **New chart…** (in ⋯) opens one Start screen with: **Blank**, the **presets**, **From a picture**, **From notes** (a blank chart with the Ask AI box focused), and **Open a file** (`.md`, `.mmd`, `.json`). It also opens on the first visit, when there is no saved chart. Undo brings the previous chart back, as today.
- **Mermaid code** leaves the views: the Save menu gets **Mermaid code…** (show, copy, and edit it, as the Mermaid view does today), and Open accepts pasted Mermaid code as well as a file.
- The ⋯ menu ends with: New chart…, Check the writing, AI settings.

## Keeping list and chart in step

The chart model is the only copy. The list (`outline`) and the drawing are read from it after every change; selection is one shared value. Every button, on the chart or in the list, calls the same model operations (`addChildItem`, `addItemAfter`, `indentItem`, `insertRowAbove`, `removeItem`, …), so both views always agree.

## Testing

- Model operations (sibling, step in between, a name that is a box becoming a link, arrow words in items, kept terms, capitalization and its exceptions) get unit tests first.
- Each stage gets e2e steps on iPad sizes with touch: tap targets ≥ 44 px, nothing that needs hover, the on-screen-keyboard path (buttons, not Tab), and the keyboard path (Tab, Shift+Tab).
- AI requests (notes asked on a chart with boxes, and changes) are tested against recorded answers, like the other AI features; the notes request must carry the current chart's lines.
- After each stage: whole suite, every e2e script, Pages build, the e2e scripts again against the live site.

## Left to the builder

Icons, exact wording, colours of the marks, how the toolbar flips near the edges, the change request's prompt and answer schema, and how the prompts ask the AI to keep the current chart while adding the notes, within what this document says.

# ChartDesign

A web app for building simple medical flowcharts without writing Mermaid by hand.

You build the chart **row by row** on the left. On the right, the chart is **drawn live**, and you can restyle and retype it there. The app always decides where everything goes, so you never drag boxes around. Mermaid is the file format, so every chart is also plain Mermaid code.

![Builder on the left, live chart on the right](media/screenshot.png)

## Open it in a browser

**https://eliasdally2.github.io/ChartDesign/**

It works in Safari on iPad (and in any current browser). Nothing is installed, and your chart never leaves the device.

The site is served by GitHub Pages from the `docs/` folder. To turn it on once: on GitHub, open the repository's **Settings → Pages**. Under *Build and deployment*, set *Source* to **Deploy from a branch**, pick the branch that holds this code and the **/docs** folder, then **Save**. The address above is live a minute or two later.

After changing the code, rebuild the site with `npm run build:pages` and commit `docs/`.

### On iPad

- **Tap** a box or an arrow to select it; **double-tap** a box to type its text right on the chart.
- **Pinch** on the chart to zoom it.
- Drag the line between the two halves to give either side more room. In a narrow Split View window the halves stack, with the editor above the chart.
- **Download** saves to the *Downloads* folder in the Files app. Safari asks first. From Files, open the `.md` in your Markdown-to-PDF app.
- **Open** reads a `.md` made here (or a Mermaid file) from Files.
- *Share → Add to Home Screen* gives it an app icon.
- The chart you are working on is kept in Safari's storage for this site. Safari can clear that storage for a site you haven't opened for a while (about a week), so keep the `.md` downloads: opening one brings the chart back, ready to edit.

## Running it on your own computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # opens on http://localhost:5173
```

For a static build that can go on any web host (GitHub Pages, Netlify, a shared drive behind a web server):

```bash
npm run build      # writes dist/
npm run preview    # serves dist/ on http://localhost:4173
```

`dist/index.html` has to be served over http(s). Browsers block the app if you open the file directly from disk.

Your chart is saved in the browser automatically (local storage) and comes back when you reopen the page.

## Using it

### Left half: build the structure

- **Row 1** holds the top box. **Add row** puts a new row below. A new row's box gets an arrow from the box above when there is only one box there.
- **Add box to row N** adds another box to that row. It gets an arrow from the same parent as the row's other boxes, so it becomes their sibling.
- **⤓ (Add box below)** on a box adds a box in the next row with an arrow from it.
- Each box card lists the arrows that join it to a box higher up:
  - **↓ From / ↑ To**: the arrow's direction. *↓ From* means it comes down into this box from the box you pick. *↑ To* means it points up from this box to the box you pick. Either way the other box can be in any higher row.
  - The arrow type: **black**, **⊕ green** or **⊖ red**.
  - An optional **label**.
  - **+ Box pointing to the label** adds a *label box*: a box beside the label with a short arrow pointing at it (for a note, a drug, a receptor…). It has its own text, its own arrow type, and can be styled like any box. On an arrow without a label it points at the line.
  - **↓ Add arrow from…** connects one more box from a higher row, pointing down into this box (several boxes can feed one box).
  - **↑ Add arrow up to…** adds an arrow from this box up to any box in a higher row.
  - **Joined line**: where two or more arrows run together into this box (several arrows coming down into it, or several arrows coming up into it from the row below), the card shows a *Joined line* block. Its label and type belong to the shared stretch of line only, apart from each arrow's own label (whose field then says *This arrow only*). A green or red joined line also colours that stretch and its arrowhead.
  - Between neighbouring rows an arrow runs straight between the two rows. An arrow that **skips rows** runs around the outside of the chart instead: it leaves the bottom of the box it starts from and comes down into the top of the box it points at. Pointing up, that is a **feedback loop**.
- **‹ ›** reorder boxes within a row. Boxes always stay grouped under their parent, so arrows never cross, and moves that would break that are greyed out.
- **Row above** inserts a row. Arrows that crossed that gap now pass through its new box (A → B becomes A → new → B). Deleting a row joins the rows above and below the same way.
- The **Natural language** tab builds the chart from plain lines, redrawing it as you type. Write one connection per line:
  ```
  a → b
  a → c
  b → d
  d → c
  a → e
  ```
  - `a → b` puts **a** above **b**. The same text is the **same box** wherever it appears, whatever the order of the lines (capitals and spacing don't matter). If the box after the arrow is already higher up (here **c**, in the row under **a**, while **d** is below it), the arrow **points up** to it. In a loop of arrows, the line that closes the loop points back up.
  - `(stimulate)` right after the arrow makes it **green ⊕**, `(inhibit)` **red ⊖**. Add a label after a colon: `(inhibit: gluconeogenesis)`, or `(label: text)` for a black arrow with a label. `->` and `←` work too, and so do chains (`a → b → c`). A line with no arrow is a box on its own; `//` starts a comment. Put a box's text in double quotes if it contains an arrow.
  - The buttons above the text insert `→`, `(stimulate)`, `(inhibit)` and `(label: …)` at the cursor, so there's no need to find an arrow on the iPad keyboard.
  - Under the text, each line lists its boxes and arrows. Each box has a **row** menu (*auto* shows the row the app picked) and each arrow a **direction** menu (↓ down / ↑ up). Setting a box's row by hand turns its arrows to match (a box set above the box it was pointing at gets an upward arrow); *auto* goes back to the app's choice.
  - Box colours, label boxes and joined-line labels set in the other tabs are kept as long as the box (same text) and the arrow (same two boxes) are still in the lines. The arrow's type and label come from its line. If you change the boxes or arrows in another tab, the tab says so and offers to **rewrite the lines from the chart** or **rebuild the chart from the lines**; until you choose, what you type is kept but not drawn.
  - The lines are saved with the chart and in the `.md` and `.mmd` downloads.
- The **Text list** tab holds the texts a chart needs: type or paste them once, **one per line** (blank lines, bullets and numbers at the start of a line are left out). Then the **list button** next to any box text or arrow label, on the left or on the chart, picks one from a dropdown instead of typing it again. Items already in the chart are ticked. The list is saved with the chart (also inside the `.md` and `.mmd` downloads), and **New** keeps it, so you can paste the list first.
- The **Mermaid code** tab shows the chart's code live, can paste in an existing Mermaid flowchart, and can show how a plain Mermaid renderer would draw the code.

### Right half: the live chart

- **Click a box** to change text size, bold or italic, text, fill and border colours, border thickness, and round or square corners. *Use for all boxes* makes that look the default for every box.
- **Double-click (double-tap) a box** (or press Enter) to edit its text in place. Ctrl/⌘+Enter, Esc, or clicking elsewhere finishes.
- **Click an arrow or its label** to change its type, label or direction, to add a label box, or to delete it.
- **Click a label box** to style it, change its arrow's type, or delete it; double-click it to edit its text.
- **Click the stretch where arrows join** (or its label) to label that joined line, change its type, or clear it. An arrow that runs into a joined line has a *Joined line…* button too.
- With nothing selected, the toolbar sets chart-wide defaults: box text size, label size, and the width at which box text wraps.
- Zoom with the buttons in the corner, by pinching (iPad, trackpad), or with Ctrl+scroll. Boxes cannot be moved.
- Undo and redo: Ctrl/⌘+Z and Ctrl/⌘+Shift+Z. Delete or Backspace removes the selected box or arrow.

### Downloads

| Format | What you get |
| --- | --- |
| **Markdown (.md)** | The exact drawing embedded as an SVG image. Works in most Markdown-to-PDF apps. |
| **Markdown (.md), inline SVG** | The exact drawing as SVG markup, for apps that allow HTML but not data images. |
| **Markdown (.md), Mermaid code only** | A plain ```` ```mermaid ```` block. Your app draws it with Mermaid's own layout, so placement will differ. |
| **SVG** | Vector image that scales to any size. |
| **PNG** | Image at 3× resolution. |
| **PDF** | Vector, one page sized to the chart, text kept as real (searchable) text. |
| **Mermaid code (.mmd)** | The chart's source. |

The SVG and Markdown files carry only the letters the chart uses (a few KB), so the text looks and wraps identically in any app, even one without the font installed. The first two Markdown options also keep the Mermaid source in a hidden comment: **Open** that `.md` file here and the chart comes back, ready to edit.

## Layout rules the app enforces

- Every box in a row has the **same width and height**. Text wraps onto new lines, and the line breaks are balanced so no line is left with one word dangling, as in a word processor table. The row takes the width its widest content needs, up to the "Wrap at" width.
- Arrows join the **middle of a box's bottom edge** to the **middle of the next row's top edge**, pointing down, or up when you turn them round. They are straight or bend only at 90°.
- An arrow that **skips rows** (pointing up, a **feedback loop**) leaves the middle of its starting box's bottom edge, runs around the outside of the chart, and enters the middle of the top edge of the box it points at. Shorter ones run closer to the chart, so longer ones wrap around them. Its label sits outside it, level with a row it passes.
- The children of a box are **spaced evenly and centred under it**, so branches on either side mirror each other.
- A box fed by several boxes sits **centred between them** when there is room.
- A label sits **beside its arrow**, level with the middle of the arrow's own vertical stretch. In the **left half** of the chart it goes on the **left** of the line, in the **right half** on the **right**, so mirrored arrows have mirrored labels and labels face outwards. A ⊕/⊖ preset puts its coloured symbol between the line and the label.
- A **label box** sits further out than its label, on the same side, and the chart makes room for it so it never covers other text, boxes or lines.
- An arrow's own label never sits beside a **joined line**. Where an arrow's start is shared with its parent's other arrows and its end with the other arrows into its box, its label sits above its own horizontal run, by the corner where it turns into the box. A joined line's label sits beside the shared stretch: below the horizontal runs, just above the box when an arrow from around the outside joins in, or under the box when upward arrows join into it.
- Where arrows share a stretch of line (the stem of a fork, or the end of a merge), it is drawn once. A shared stretch is black if the arrows on it have different colours, otherwise it takes their colour.
- Rows are evenly spaced, with enough room for the tallest label.

## Current limits

- An arrow joins boxes in **different rows**. Opening Mermaid code with an arrow between two boxes the app puts in the same row keeps everything else and lists what was dropped. Arrows that point back up in Mermaid code become upward arrows.
- Two boxes are joined by one arrow each way at most: with an arrow down already there, the arrow back up runs around the outside of the chart.
- One label box per arrow; a joined line has a label but no label box.
- Only boxes and arrows. Subgraphs and other Mermaid shapes are drawn as boxes.

## How it works

```
src/
  model/      chart data, edit operations, row ordering (graph.ts), natural language lines (nl.ts)
  layout/     the layout engine (layout.ts) and text wrapping (text.ts)
  render/     layout → drawing primitives → SVG; shared by preview and exports
  mermaid/    Mermaid writer and reader
  export/     SVG, PNG, PDF, Markdown downloads; font subsetter
  ui/         React panels
```

- **Layout.** Each box with parents gets one *primary* parent (the middle one), which turns the chart into a tree. A tidy-tree pass then places it bottom-up. Each subtree keeps its outline per row (boxes, plus arrow lines and labels in the gaps), and siblings are spaced evenly at the smallest distance that keeps every pair of outlines apart. A box with several parents is then slid to their midpoint, together with everything below it, as far as its neighbours allow. Arrows get horizontal "tracks" so runs from different parents never overlap.
- **Mermaid format.** The output is a standard `flowchart TD` with `style`, `classDef` and `linkStyle` lines, so any Mermaid renderer can draw it. `%% cd:` comment lines, which Mermaid ignores, store the exact rows, label boxes, joined-line labels and settings. ⊕/⊖ arrows are written as labels starting with ⊕/⊖ and coloured with `linkStyle`. An upward arrow is written the way it points (`lower --> upper`). A label box is an ordinary node, tied to its arrow's box by an invisible `~~~` link written after all real arrows.
- **Gap zones.** Each gap between rows has zones above the arrows' horizontal runs, below them, and just above the next row. Lines run through the zones they really cross, and a label is only kept apart from what shares its zone, so labels above and below the runs never push boxes apart for nothing.
- **Label sides.** The layout runs once with each label on the outer side of its branch, then moves every label to the side of its half of the chart and runs again (at most three times in all), since moving labels can move boxes.
- **Arrows that skip rows** sit outside the chart in their own lanes: each gap between rows has room at the top for those leaving the row above and at the bottom for those entering the row below, so their lines never run through labels.
- **Natural language.** Lines are read into boxes (by text, ignoring case and spacing) and connections. Each connection, in line order, points down unless that would close a loop with the lines before it, or its target already sits higher up through earlier lines or a row set by hand; then it points up. Rows are the longest path down from the top, with boxes nothing points into pulled down next to the box they point at, and rows set by hand kept. The lines and the rows and directions set by hand are saved with the chart (a `%% cd:nl` line in Mermaid code), together with a fingerprint of the boxes and arrows they built, which is how the tab notices a change made elsewhere. Writing lines from an existing chart sets directions, then rows, by hand only where the lines alone would give a different chart.
- **Fonts.** Everything uses Liberation Sans (SIL Open Font License, see `public/fonts/`), which has the same letter widths as Arial. Text is measured in the browser with that font, so wrapping is exact.

## Tests

```bash
npm test           # unit tests, including randomized checks of the layout rules
npm run build && npx vite preview --port 4173 &
npm run e2e        # drives the real app in Chromium (needs Playwright installed)
npm run e2e:ipad   # touch and layout checks at iPad sizes (Chromium standing in for Safari)
```

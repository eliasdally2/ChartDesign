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
- Each box card lists its incoming arrows:
  - **Arrow from:** which box in the row above the arrow comes from.
  - The arrow type: **black**, **⊕ green** or **⊖ red**.
  - An optional **label**.
  - **+ Add arrow from…** connects one more box from the row above (several boxes can feed one box).
- **‹ ›** reorder boxes within a row. Boxes always stay grouped under their parent, so arrows never cross, and moves that would break that are greyed out.
- **Row above** inserts a row. Arrows that crossed that gap now pass through its new box (A → B becomes A → new → B). Deleting a row joins the rows above and below the same way.
- The **Text list** tab holds the texts a chart needs: type or paste them once, **one per line** (blank lines, bullets and numbers at the start of a line are left out). Then the **list button** next to any box text or arrow label, on the left or on the chart, picks one from a dropdown instead of typing it again. Items already in the chart are ticked. The list is saved with the chart (also inside the `.md` and `.mmd` downloads), and **New** keeps it, so you can paste the list first.
- The **Mermaid code** tab shows the chart's code live, can paste in an existing Mermaid flowchart, and can show how a plain Mermaid renderer would draw the code.

### Right half: the live chart

- **Click a box** to change text size, bold or italic, text, fill and border colours, border thickness, and round or square corners. *Use for all boxes* makes that look the default for every box.
- **Double-click (double-tap) a box** (or press Enter) to edit its text in place. Ctrl/⌘+Enter, Esc, or clicking elsewhere finishes.
- **Click an arrow or its label** to change its type or label, or to delete it.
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
- Arrows **leave the middle of a box's bottom edge** and **enter the middle of the next box's top edge**. They are straight or bend only at 90°.
- The children of a box are **spaced evenly and centred under it**, so branches on either side mirror each other.
- A box fed by several boxes sits **centred between them** when there is room.
- A label sits **beside its arrow**, level with the middle of the arrow's own vertical stretch, on the **outer side** of its branch, so mirrored arrows have mirrored labels. A ⊕/⊖ preset puts its coloured symbol between the line and the label.
- Where arrows share a stretch of line (the stem of a fork, or the end of a merge), it is drawn once. A shared stretch is black if the arrows on it have different colours, otherwise it takes their colour.
- Rows are evenly spaced, with enough room for the tallest label.

## Current limits

- Arrows only go from a row to the row **directly below**. There are no upward arrows (feedback loops) and no arrows that skip a row. Opening Mermaid code that has them keeps everything else and lists what was dropped.
- Only boxes and arrows. Subgraphs and other Mermaid shapes are drawn as boxes.

## How it works

```
src/
  model/      chart data, edit operations, row ordering (graph.ts)
  layout/     the layout engine (layout.ts) and text wrapping (text.ts)
  render/     layout → drawing primitives → SVG; shared by preview and exports
  mermaid/    Mermaid writer and reader
  export/     SVG, PNG, PDF, Markdown downloads; font subsetter
  ui/         React panels
```

- **Layout.** Each box with parents gets one *primary* parent (the middle one), which turns the chart into a tree. A tidy-tree pass then places it bottom-up. Each subtree keeps its outline per row (boxes, plus arrow lines and labels in the gaps), and siblings are spaced evenly at the smallest distance that keeps every pair of outlines apart. A box with several parents is then slid to their midpoint, together with everything below it, as far as its neighbours allow. Arrows get horizontal "tracks" so runs from different parents never overlap.
- **Mermaid format.** The output is a standard `flowchart TD` with `style`, `classDef` and `linkStyle` lines, so any Mermaid renderer can draw it. `%% cd:` comment lines, which Mermaid ignores, store the exact rows and settings. ⊕/⊖ arrows are written as labels starting with ⊕/⊖ and coloured with `linkStyle`.
- **Fonts.** Everything uses Liberation Sans (SIL Open Font License, see `public/fonts/`), which has the same letter widths as Arial. Text is measured in the browser with that font, so wrapping is exact.

## Tests

```bash
npm test           # unit tests, including randomized checks of the layout rules
npm run build && npx vite preview --port 4173 &
npm run e2e        # drives the real app in Chromium (needs Playwright installed)
npm run e2e:ipad   # touch and layout checks at iPad sizes (Chromium standing in for Safari)
```

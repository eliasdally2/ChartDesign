# ChartDesign

A web app for building simple medical flowcharts without writing Mermaid by hand.

Paste a paragraph of your notes and the **AI** (OpenAI's GPT-6.2 Sol) picks out the causes and effects and draws them, or build the chart yourself **row by row** or **as lines of text** on the left. On the right, the chart is **drawn live**, and you can restyle and retype it there. The app always decides where everything goes, so you never drag boxes around. Mermaid is the file format, so every chart is also plain Mermaid code.

![The AI tab with a checked chart: what the paragraph says, its steps, the check’s fix and a medical note on the left, the live chart on the right](media/screenshot.png)

## Open it in a browser

**https://eliasdally2.github.io/ChartDesign/**

It works in Safari on iPad (and in any current browser). Nothing is installed, and your chart never leaves the device, except the paragraphs you send to OpenAI from the AI tab.

The site is served by GitHub Pages from the `docs/` folder. To turn it on once: on GitHub, open the repository's **Settings → Pages**. Under *Build and deployment*, set *Source* to **Deploy from a branch**, pick the branch that holds this code and the **/docs** folder, then **Save**. The address above is live a minute or two later.

After changing the code, rebuild the site with `npm run build:pages` and commit `docs/`.

### On iPad

- **Tap** a box or an arrow to select it; **double-tap** a box to type its text right on the chart.
- **Pinch** on the chart to zoom it.
- Drag the line between the two halves to give either side more room. In a narrow Split View window the halves stack, with the editor above the chart. **Full width** (bottom right of the chart) hides the editor; **Show editor** brings it back.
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

The editor on the left has five tabs: **AI**, **Build**, **Lines**, **Categories** and **Terms**, with **Writing** and **Mermaid code** under **More**. A chart made in any of them shows up in all the others, and on the right. **New** starts an empty chart and offers the ways to begin: from your notes, typing lines, box by box, or opening a file (Undo brings the old chart back).

### AI: a chart from your notes

Paste a paragraph and tap **Make chart**. OpenAI's GPT-6.2 Sol model works in stages: it first says in two or three sentences what the paragraph says, lists its **terms** (each with what it stands for and other names), and writes out the **steps** in order. Only then does it build the chart from those terms:

- the **key steps** as boxes: short (a few words), each box exactly one of the terms, one box per thing;
- each **cause → effect** connection, including feedback back up the chain: **stimulates** becomes a green ⊕ arrow, **inhibits** (suppresses, blocks, negative feedback…) a red ⊖ arrow, and anything else a black arrow;
- an **arrow label** where the text names how one leads to the other, such as the hormone or enzyme in between (*CRH*, *ACE in the lungs*), and none where it doesn't;
- a short **title**, which names the chart.

It keeps to what the paragraph says: no steps from outside the text, and side remarks (history, dates) left out.

Then a **second request checks the chart against your paragraph**: every arrow (which way it points, ⊕ or ⊖, its label), every box (missing, extra, or one thing in two boxes), and that the wording comes from the terms. It puts right what was wrong, and only the checked chart is used. It also writes **medical notes** where the paragraph itself looks wrong, leaves out a step or is unclear; a note never changes the chart by itself.

While it works, the tab shows what it is doing (*Reading the paragraph…*, *Writing the chart…*, *Checking it against your paragraph…*) and how long it has taken; **Stop** cancels. The chart appears on the right, in **Build** and as **Lines**, all editable as if you had made it by hand. Causes sit above their effects, and feedback arrows run around the outside. The tab then shows:

- what the paragraph says, and **How it goes**: the steps, numbered;
- **The connections** it drew (tap to open the list);
- **Used your term ACTH for “adrenocorticotropic hormone”**, wherever the answer wrote a thing another way than your Terms do (see below);
- **Fixed by the check**: what the check changed, one line each, or that the chart matched your paragraph;
- the **medical notes**, each marked *Looks wrong*, *Missing step* or *Unclear*, with the change it proposes (arrows to add and to take out). **Apply** makes that change through the lines (a new term becomes a new box) and **Undo** takes it back; **Dismiss** hides the note;
- anything it had to tidy in the answer (a repeated box, an arrow to itself…), with **Edit in Build**, **Edit as lines** and **Undo**.

- **Make chart** replaces the chart on the right; **Add to chart** adds to it, and a box with the same text as one already there becomes that box, so you can build a chart a paragraph at a time.
- **Your terms.** Both requests are sent the chart's terms, with what each stands for and its other names, and must reuse them word for word for the same things. If the answer still writes one of your terms another way (its full name, or one of its other names), the app puts your term in its place, so the box joins the one already there. The meanings and other names the AI gives fill in the **Terms** tab where you have not written your own.
- **Your API key.** The AI tab uses your own OpenAI API key. Make one at [platform.openai.com](https://platform.openai.com/api-keys) (*API keys → Create new secret key*), add some credit to the account (*Settings → Billing*), then paste the key in and tap **Save key**. It is kept in this browser on this device only and sent only to OpenAI's API (`api.openai.com`), straight from the page: there is no server in between. **Forget key** removes it. (A key saved by the earlier, Claude-based version of the AI tab is removed, not sent to OpenAI.)
- **Cost.** Each chart is two requests (the draft and its check), charged to your OpenAI credit at the model's list price ($2 per million tokens read, $10 per million written, thinking included). A paragraph usually costs about 5 or 6 US cents; the tab shows the cost of both requests after it. If the check fails, the chart is not used, and the message says so.
- **When it fails.** OpenAI does not let a web page see why it turned a request away, so in the browser a wrong key, an account with no credit and a lost connection all show the same message: check the key, the credit and the connection. The request asks OpenAI not to store the response (`store: false`).
- **Check the AI's answers** sends five test paragraphs (stress hormones, blood pressure, insulin, inflammation, and one that writes out a term the chart already has as *ACTH*) and scores each checked answer against what that chart must show: every key step is a box, each cause leads to its effect with the right sign (through at most one box in between), the hormones that should be named are named, the chart's own term is used, and nothing from outside the text is added. Each answer can be opened as a chart, and **Copy report** copies the results, with what each check fixed and its notes. It costs about as much as five charts.

### Build: the structure, box by box

- **Row 1** holds the top box. **Add row** puts a new row below. A new row's box gets an arrow from the box above when there is only one box there.
- **Add box to row N** adds another box to that row. It gets an arrow from the same parent as the row's other boxes, so it becomes their sibling.
- **⤓ (Add box below)** on a box adds a box in the next row with an arrow from it.
- Each box card lists the arrows that join it to a box higher up:
  - **↓ From / ↑ To**: the arrow's direction. *↓ From* means it comes down into this box from the box you pick. *↑ To* means it points up from this box to the box you pick. Either way the other box can be in any higher row.
  - The arrow type: **black**, **⊕ green** or **⊖ red**. A red (inhibiting) arrow ends in a **flat bar** (⊣) instead of an arrowhead, and keeps its ⊖.
  - The **line** (under **Style**): a menu of presets (main pathway, thick; indirect, dashed; weak or indirect stimulation or inhibition, dashed; possible or proposed, dotted; and the three plain types), or solid / dashed / dotted and a *Width* of thin, normal, thick or heavy on their own. Where arrows share a stretch of line, it keeps a dash or width only if all of them have it.
  - An optional **label**.
  - **+ Box pointing to the label** adds a *label box*: a box beside the label with a short arrow pointing at it (for a note, a drug, a receptor…). It has its own text, its own arrow type, and can be styled like any box. On an arrow without a label it points at the line. Add as many as you like: they stack beside the label.
  - **+ Box pointing to this box** on a label box adds a box further out whose short arrow points at that label box, and so on, so a chain grows outward from the label. Each label box has a **Level** (− / +): its column out from the label, counted only within that label's own boxes. Raising a level moves the box, and the boxes pointing at it, a column further out; a box can't come nearer than the box it points at.
  - **↓ Add arrow from…** connects one more box from a higher row, pointing down into this box (several boxes can feed one box).
  - **↑ Add arrow up to…** adds an arrow from this box up to any box in a higher row. Two boxes can be joined **both ways**: with an arrow down already there, the arrow back up runs around the outside of the chart, like a loop.
  - **Joined line**: where two or more arrows run together into this box (several arrows coming down into it, or several arrows coming up into it from the row below), the card shows a *Joined line* block. Its label and type belong to the shared stretch of line only, apart from each arrow's own label (whose field then says *This arrow only*). A green or red joined line also colours that stretch and its arrowhead.
  - Between neighbouring rows an arrow runs straight between the two rows. An arrow that **skips rows** runs around the outside of the chart instead: it leaves the bottom of the box it starts from and comes down into the top of the box it points at, or, where another line is already there, leaves or enters the middle of the box's side. Pointing up, that is a **feedback loop**.
- **‹ ›** reorder boxes within a row. Boxes always stay grouped under their parent, so arrows never cross, and moves that would break that are greyed out.
- **Row above** inserts a row. Arrows that crossed that gap now pass through its new box (A → B becomes A → new → B). Deleting a row joins the rows above and below the same way.
- The **Lines** tab builds the chart from plain lines, redrawing it as you type. (The AI tab writes its answer as these lines too.) Write one connection per line:
  ```
  a → b
  a → c
  b → d
  d → c
  a → e
  ```
  - `a → b` puts **a** above **b**. The same text is the **same box** wherever it appears, whatever the order of the lines (capitals and spacing don't matter). If the box after the arrow is already higher up (here **c**, in the row under **a**, while **d** is below it), the arrow **points up** to it. In a loop of arrows, the line that closes the loop points back up.
  - `(stimulate)` right after the arrow makes it **green ⊕**, `(inhibit)` **red ⊖**. Add a label after a colon: `(inhibit: gluconeogenesis)`, or `(label: text)` for a black arrow with a label. `->` and `←` work too, and so do chains (`a → b → c`). A line with no arrow is a box on its own; `//` starts a comment. Put a box's text in double quotes if it contains an arrow.
  - **Arrow words** work too. A word between two arrows sets the type and is not a box: `a → stimulates → b` is one green ⊕ arrow (also *activates, promotes, enhances, induces, upregulates*), `a → inhibits → b` one red ⊖ arrow (also *suppresses, blocks, downregulates*). A phrase right after the arrow becomes the label and sets the colour: `a → leads to b` is a green arrow labelled *leads to* (also *causes, results in, triggers, produces, increases, raises, drives…*), `a → reduces b` a red one (also *prevents, decreases, lowers, impairs, opposes, limits…*). At the start of a box's text, nouns such as *increase in heart rate* stay text.
  - `b → a` after `a → b` adds the arrow **back up**, around the outside of the chart.
  - **How to write lines** opens and closes this help.
  - The setting **A new box pointing at a box already in the chart goes**: *above it* (the default: a cause sits above its effect) or *below it, the arrow pointing up* (for feedback). It applies to lines typed from then on; nothing already drawn moves.
  - The buttons above the text insert `→`, `(stimulate)`, `(inhibit)` and `(label: …)` at the cursor, so there's no need to find an arrow on the iPad keyboard.
  - Under the text, each line lists its boxes and arrows. Each box has a **row** menu (*auto* shows the row the app picked) and each arrow a **direction** menu (↓ down / ↑ up). Setting a box's row by hand turns its arrows to match (a box set above the box it was pointing at gets an upward arrow); *auto* goes back to the app's choice.
  - Box colours, label boxes and joined-line labels set in the other tabs are kept as long as the box (same text) and the arrow (same two boxes) are still in the lines. The arrow's type and label come from its line. A change made in another tab (Build, the chart, Writing, Terms, the AI) shows up in the lines at once, and typing goes on from there.
  - In the lines the same words are one box. If two boxes in the chart have the same text, the tab says so, and **Join them** makes them one box, keeping the arrows in and out of each. Build marks such boxes too, with the same button.
  - The lines are saved with the chart and in the `.md` and `.mmd` downloads.
- The **Terms** tab lists every word the chart uses (box texts, arrow labels, joined-line labels and label boxes) as you type them anywhere, ticked as used, plus terms you add before using them (**Add term**, or **Paste a list**, one per line: bullets, numbers and terms already there are left out).
  - For each term you can say what it **stands for** (ACTH: *adrenocorticotropic hormone*) and give **other names** for it, separated by commas. The AI is given them, so it uses your exact words for the same things and they land in the same box. The AI also says what its terms stand for, and that fills in meanings and other names you have left empty (yours are never replaced).
  - **Renaming** a term there renames it everywhere: boxes, labels and label boxes. Renamed to another term, their boxes become one box. A term no box uses any more leaves the list, unless it has a meaning or other names; unused terms can be deleted.
  - The **list button** next to any box text or arrow label, on the left or on the chart, picks a term from a dropdown instead of typing it again.
  - **While you type** a box text or a label (in Build, on the chart, or in Lines for the box at the cursor), matching terms show under the field: tap one to put it in (the keyboard stays up). If what you type looks like a term already in the chart (what it stands for, one of its other names, the same words with other capitals, marks or a plural s, or a likely typo of a longer term), a hint asks *Same as Cortisol?* with a button that puts that term in. Names told apart by a number, a Roman numeral, a Greek letter or a one-letter word (Angiotensin I and II, H1 and H2, α- and β-cells), or by opposite beginnings (hyper-/hypo-, de-/re-polarisation), are never offered as the same.
  - Terms, meanings and other names are saved with the chart (also inside the `.md` and `.mmd` downloads), and **New** keeps them, so you can set up your terms first.
- The **Categories** tab groups the chart into main parts, such as *Physiology* or *Treatment*. Name a category, pick its colour (nine presets, or any colour) and tick its boxes: they take that background colour, and a **legend** under the chart names each category in use. A box is in one category at most (boxes already in another category are greyed out in the list). A box's category can also be set from the chart toolbar. Categories are kept in the downloads and the Mermaid code (as `classDef` colours).
- The **Writing** tab checks all the chart's text: boxes, label boxes, arrow and joined-line labels, category names, the title and the terms added in the Terms tab, and so the Lines and the Mermaid code made from them. It finds:
  - a box that starts with a small letter, and a small letter after a full stop (not after *e.g.*, *etc.*, *et al.*…);
  - a lone `i` (as dictation writes it), and capitals in the middle of a known word (`HEart`);
  - spacing slips (spaces at the start or end, two spaces, a space before a comma, no space after one), a word written twice, doubled punctuation;
  - a bracket left open or never opened, and a full stop at the end of a box or label (dictation adds one);
  - arrows and signs typed with keys: `->` → `→`, `>=` → `≥`, `<=` → `≤`, `+/-` → `±`, `5 ug` → `5 µg`, `^` → `↑`; chemical formulas such as `CO2` → `CO₂`, `HCO3` → `HCO₃`, `PaO2` → `PaO₂`;
  - misspellings of common and medical words (*hypothalmus*, *pituatary*, *seratonin*, *myocardial infraction*…), from a word list built into the app. Nothing is sent anywhere, so it works offline.

  Each finding shows the text with the slip marked, and has **Fix** (changes that stretch only) and **Ignore** (not flagged again on this iPad; *Check ignored again* brings them back). **Fix all** does every fix at once, as one step you can undo. When the Lines are in step with the chart, they are fixed too. Terms with odd capitals (cAMP, mRNA, pH, iNOS, HbA1c, IgG…), gene and ion names (p53, Ca2+, Na+/K+) and British spellings are left alone. The lines box in the Lines tab also underlines misspelt words, without changing anything.
- The **Mermaid code** tab (under **More**) shows the chart's code live, can paste in an existing Mermaid flowchart, and can show how a plain Mermaid renderer would draw the code.

### Right half: the live chart

- **Click a box** to change text size, bold or italic, text, fill and border colours, border thickness, and round or square corners. *Use for all boxes* makes that look the default for every box.
- **Double-click (double-tap) a box** (or press Enter) to edit its text in place. Ctrl/⌘+Enter, Esc, or clicking elsewhere finishes.
- **Click an arrow or its label** to change its type, line style, label or direction, to add a label box, or to delete it.
- **Click a label box** to style it, change its arrow's type or its **Level**, add a **box pointing here**, or delete it; double-click it to edit its text.
- **Click a box** with categories in the chart to pick its **Category**; its fill then shows *Fill: category*.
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
- Arrows join a box's **bottom edge** to the **next row's top edge**, pointing down, or up when you turn them round. They are straight or bend only at 90°.
- **Lines always come out of boxes, never out of other lines.** Each line meets a box at a point of its own: two lines out of one box start a small gap apart, with the gap in the true middle of the box, and three or more are spread evenly around the middle. A line running straight to a box directly above or below keeps the middle, and so does a joined line. Lines heading the same way take their own horizontal runs (the one going further runs higher), so no two run on top of each other.
- An arrow that **skips rows** (pointing up, a **feedback loop**) runs around the outside of the chart. Where it is the only line on its box's edge (the bottom of the box it starts from, the top of the box it points at), it meets the middle of that edge. Where that edge already has a line, it leaves or enters the **middle of the box's side** facing the way it goes round, straight out; several on one side are spread around the middle so they never cross. If another box or another loop's label is in the way of the side, it uses a point of its own on the edge, beside the lines already there. Shorter ones run closer to the chart, so longer ones wrap around them. Its label sits outside it, level with a row it passes.
- The children of a box are **spaced evenly and centred under it**, so branches on either side mirror each other.
- A box fed by several boxes sits **centred between them** when there is room.
- A label sits **beside its arrow**, level with the middle of the arrow's own vertical stretch. In the **left half** of the chart it goes on the **left** of the line, in the **right half** on the **right**, so mirrored arrows have mirrored labels and labels face outwards. A ⊕/⊖ preset puts its coloured symbol between the line and the label.
- A **label box** sits further out than its label, on the same side, and the chart makes room for it so it never covers other text, boxes or lines. Label boxes in a chain sit in columns by level, each level with the middle of the boxes pointing at it; boxes of the same level share a column.
- A **red** arrow ends in a flat bar across the line. Where green and red arrows share an end, the shared tip is black.
- **Category colours** fill the whole box; the legend sits under the chart, left-aligned, in the order the categories were made.
- An arrow's own label never sits beside a **joined line**. Where an arrow's start is shared with its parent's other arrows and its end with the other arrows into its box, its label sits above its own horizontal run, by the corner where it turns into the box. A joined line's label sits beside the shared stretch: below the horizontal runs, or under the box when upward arrows join into it. An arrow from around the outside never joins: it comes into its box on a line of its own.
- Arrows into one box from the row above (or up into it from the row below) **join** into one stretch, drawn once. That stretch is black if the arrows on it have different colours, otherwise it takes their colour.
- Rows are evenly spaced, with enough room for the tallest label.

## Current limits

- An arrow joins boxes in **different rows**. Opening Mermaid code with an arrow between two boxes the app puts in the same row keeps everything else and lists what was dropped. Arrows that point back up in Mermaid code become upward arrows.
- Two boxes are joined by one arrow each way at most: with an arrow down already there, the arrow back up runs around the outside of the chart.
- A joined line has a label but no label box.
- The writing check knows the words in its built-in lists and their usual endings. A word it doesn't know is not flagged unless it is one letter away from a medical term on its list (so it won't catch every slip), and its spelling suggestions are suggestions: tap Ignore for any you don't want.
- Only boxes and arrows. Subgraphs and other Mermaid shapes are drawn as boxes.

## How it works

```
src/
  ai/         the request to OpenAI, checking the answer, turning it into lines, test paragraphs and scoring
  model/      chart data, edit operations, row ordering (graph.ts), natural language lines (nl.ts)
  layout/     the layout engine (layout.ts) and text wrapping (text.ts)
  render/     layout → drawing primitives → SVG; shared by preview and exports
  mermaid/    Mermaid writer and reader
  export/     SVG, PNG, PDF, Markdown downloads; font subsetter
  ui/         React panels
```

- **Layout.** Each box with parents gets one *primary* parent (the middle one), which turns the chart into a tree. A tidy-tree pass then places it bottom-up. Each subtree keeps its outline per row (boxes, plus arrow lines and labels in the gaps), and siblings are spaced evenly at the smallest distance that keeps every pair of outlines apart. A box with several parents is then slid to their midpoint, together with everything below it, as far as its neighbours allow. Each line then gets its point on its box's edge, in the order of the boxes at its other end, and its own horizontal "track": a run with another line's start inside it goes below that line's run, one with another line's end inside it goes above, so lines cross as little as they can and never overlap.
- **Mermaid format.** The output is a standard `flowchart TD` with `style`, `classDef` and `linkStyle` lines, so any Mermaid renderer can draw it. `%% cd:` comment lines, which Mermaid ignores, store the exact rows, label boxes (with the box each points at and its level), joined-line labels, categories and settings. ⊕/⊖ arrows are written as labels starting with ⊕/⊖ and coloured with `linkStyle`; dashed and dotted arrows are written `-.->`, thick ones `==>`, with the exact dash and width in `linkStyle`. An upward arrow is written the way it points (`lower --> upper`). A label box is an ordinary node, tied to its arrow's box by an invisible `~~~` link written after all real arrows.
- **Gap zones.** Each gap between rows has zones above the arrows' horizontal runs, below them, and just above the next row. Lines run through the zones they really cross, and a label is only kept apart from what shares its zone, so labels above and below the runs never push boxes apart for nothing.
- **Label sides.** The layout runs once with each label on the outer side of its branch, then moves every label to the side of its half of the chart and runs again (at most three times in all), since moving labels can move boxes.
- **Arrows that skip rows** sit outside the chart in their own lanes: each gap between rows has room at the top for those leaving the row above and at the bottom for those entering the row below, so their lines never run through labels.
- **Lines.** Lines are read into boxes (by text, ignoring case and spacing) and connections. Each connection, in line order, points down unless that would close a loop with the lines before it, or its target already sits higher up through earlier lines or a row set by hand; then it points up. Rows are the longest path down from the top, with boxes nothing points into pulled down next to the box they point at, and rows set by hand kept. The lines and the rows and directions set by hand are saved with the chart (a `%% cd:nl` line in Mermaid code), together with a fingerprint of the boxes and arrows they built. When the chart no longer matches that fingerprint (it was changed in another tab), the tab writes the lines afresh from the chart, keeping the box placement setting, and typing starts from those lines. Writing lines from an existing chart sets directions, then rows, by hand only where the lines alone would give a different chart.
- **AI.** The page calls OpenAI's Responses API with the OpenAI TypeScript SDK, straight from the browser with the user's key, twice. Each request streams, which keeps Safari from dropping a long wait, uses medium reasoning effort, and asks for **structured output** in strict mode, so the answer always parses. The **draft** (`flowchart_draft`) is JSON in the order summary, terms (term, stands for, other names), progression, title, boxes (id, text) and connections (cause, effect, type, label), so the model reads and plans before it draws. The **check** (`flowchart_check`) is sent the paragraph, the chart's terms and the draft, and answers with its fixes, the corrected title, terms, boxes and connections, and medical notes (text, kind, and connections to add and remove by box text). Both carry the chart's terms (`src/ai/prompt.ts`). The checked chart is read like any answer; a box or label written as what one of the chart's terms stands for, or as one of its other names, becomes that term (`mapToTerms`), and so do the names in the notes. A note is applied (`applyNote`) by taking its arrows out of the chart's lines and adding its new ones as lines. Every answer is checked and tidied (`checkExtraction`): boxes with the same text are merged, connections to unknown boxes or to themselves and repeats are dropped, labels that only repeat the type are cleared. Its connections are written as Lines-tab lines, causes before effects and feedback last (a depth-first pass marks the arrows that close a loop), and built like typed lines, so the chart has causes above effects and keeps the look of boxes and arrows already in it. The test paragraphs (`src/ai/fixtures.ts`) list the boxes, cause → effect paths with their sign, names and left-out steps each answer must have; `src/ai/score.ts` checks an answer against them.
- **Terms.** The term list is worked out from the chart each time: its texts in reading order, then the text list's lines, then terms that only have a meaning; texts that differ only in capitals and spacing are one term. Meanings and other names are stored by term (`%% cd:terms` in Mermaid code). Renaming swaps every text with the term's key, and joins boxes by writing the chart as lines and building it again.
- **Writing check.** Rules run on each piece of text and return the stretch to change and its replacement, so a fix never touches anything else; a fix is skipped if the text changed since it was found. Word lists (`src/model/words.ts`) hold everyday words, a medical vocabulary, frequent misspellings and terms whose capitals are correct. A long word in neither list that is one edit (a wrong, missing, extra or swapped letter) from exactly one medical term, with the same first and last letter, is offered that term. When fixing a box or label that the Lines name, the same text is changed in the lines, and kept only if the lines still build the same chart.
- **Fonts.** Everything uses Liberation Sans (SIL Open Font License, see `public/fonts/`), which has the same letter widths as Arial. Text is measured in the browser with that font, so wrapping is exact.

## Tests

```bash
npm test           # unit tests, including randomized checks of the layout rules
npm run build && npx vite preview --port 4173 &
npm run e2e        # drives the real app in Chromium (needs Playwright installed)
npm run e2e:ipad   # touch and layout checks at iPad sizes (Chromium standing in for Safari)
npm run e2e:ai     # the AI tab, with the API played by the test (saved answers; no key needed)
```

The unit tests check the requests the app sends and how it reads the answers, against a stand-in for the API that streams saved drafts and checks: a check that puts a sign right wins over the draft, notes are returned but not applied, the long name of a term becomes the chart's term, and a failed check means no chart. A good answer for each test paragraph must pass every check, and a poor one (a step from outside the text, feedback drawn as stimulating, a missing box) must fail the right ones. To check the model's real answers, run the live test with your own key (it makes ten requests, about 30 cents in all):

```bash
OPENAI_API_KEY=sk-... npm run test:ai
```

It sends the five test paragraphs and passes when every answer has all its boxes and cause → effect paths and passes at least 90% of all its checks. The AI tab's **Check the AI's answers** runs the same test on the iPad.

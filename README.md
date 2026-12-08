# ChartDesign

A web app for building simple medical flowcharts without writing Mermaid by hand.

Write the chart as a **multi-level list** on the left: an item one level down gets an arrow from the item it sits under, and the arrow's label goes in the field next to it. Or paste your notes in the **Ask AI** box and tap **Ask**: the **AI** (OpenAI's GPT-6.2 Sol) makes the chart, its name and its terms from them, and later makes it again from the chart and your added notes, or makes a change you ask for in a sentence. On the right, the chart is **drawn live**. The app always decides where everything goes, so you never drag boxes around. Mermaid is the file format, so every chart is also plain Mermaid code.

![The List tab: the chart as a multi-level list with an arrow button and a label beside each item, the arrow settings of a box placed to the right of another, and the live chart on the right](media/screenshot.png)

## Open it in a browser

**https://eliasdally2.github.io/ChartDesign/**

It works in Safari on iPad (and in any current browser). Nothing is installed, and your chart never leaves the device, except the text you send to OpenAI: the notes, the chart written as lines and the changes you ask for in the **Ask AI** box, a picture you choose and, with the notation check on, the short texts it checks.

The site is served by GitHub Pages from the `docs/` folder. To turn it on once: on GitHub, open the repository's **Settings → Pages**. Under *Build and deployment*, set *Source* to **Deploy from a branch**, pick the branch that holds this code and the **/docs** folder, then **Save**. The address above is live a minute or two later.

After changing the code, rebuild the site with `npm run build:pages` and commit `docs/`.

### As a page in Claude

`npm run build:page` builds the same app into `dist-page/`, to be published as a page in Claude (the files beside `index.html` are loaded from it by relative path). Such a page may not reach OpenAI or start a download by itself, so there:

- the AI (Ask AI, a picture, chart names, the notation check at Save) runs on Claude, with your own Claude account: no key is needed, and Claude asks you to allow the page the first time. No cost is shown, as there is no OpenAI credit involved;
- **Save** hands the file to Claude's own save prompt. Mermaid code is saved as `.mmd.txt`, which Claude takes and the app opens again;
- the chart you are working on is kept in the browser's storage for the page, as on the site.

`npm run e2e:page` tests that build, playing Claude's page runtime: nothing is sent to OpenAI and no download is started by the page.

### On iPad

- In the list, tap an item to select it; the bar above the list then works on it, and the keyboard stays up while you use the bar.
- On the chart, **tap** a box or an arrow to select it, and **tap it again** to type its text right on the chart. The big **+** buttons round a selected box add a box below, beside or above it; the **+** on a selected arrow puts a box on it; the toolbar by the selection changes it. **Pinch** to zoom. Nothing on the chart is dragged.
- Drag the line between the two halves to give either side more room. In a narrow Split View window the halves stack, with the editor above the chart. **Full width** (bottom right of the chart) hides the editor; **Show editor** brings it back.
- **Save** saves to the *Downloads* folder in the Files app. Safari asks first. From Files, open the `.md` in your Markdown-to-PDF app.
- **⋯ → New chart… → Open a file** reads a `.md` made here (or a Mermaid file) from Files.
- *Share → Add to Home Screen* gives it an app icon.
- The chart you are working on is kept in Safari's storage for this site. Safari can clear that storage for a site you haven't opened for a while (about a week), so keep the `.md` files: opening one brings the chart back, ready to edit.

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

### The Start screen

The first time you open the app (or whenever nothing has been written in the saved chart), the **Start screen** asks how to begin; **⋯ → New chart…** opens it again later. Its ways in:

- **Blank**: one empty box. Type the list.
- **From notes**: a blank chart with the cursor in the Ask AI box's notes. Paste or write your notes and tap **Ask**.
- **From a picture**: a photo or screenshot of a chart, read by the AI (see below).
- **Open a file**: a `.md` made here, a Mermaid `.mmd` file or a `.json` chart, from Files.
- **Paste Mermaid code**: opens the Mermaid code window at its paste field.

Below them are the **presets**, shapes to type over (see below). Starting a chart from any of them puts it in place of the one you have, and **Undo** brings that one back, with its terms. On the first visit there is nothing to go back to, so the screen has no Close: closing it is Blank.

The top bar has the chart's **name** (also the file name), **Undo** and **Redo**, **Save** and **⋯** (More). The editor on the left has three tabs, **List**, **Terms** and **Style**; the chart is on the right. Everything you change shows up in both halves at once.

### List: the chart as a multi-level list

Each item is a box. An item **one level down** sits under the item above it: its box goes in the next row, with an arrow from that box. Items at the same level under one item are side by side in one row.

- Type a box and press **Enter** for the next one at the same level.
- The **round button** beside an item is its arrow, and shows it: which way it points, and its type and colour. The item's field takes a border in the arrow's colour (green for an arrow that stimulates, red for one that inhibits, or the colour you picked), so the list reads like the chart. Tap the button for the arrow's settings:
  - **Direction**: *Down* (from the box above to this one), *Up* (the way back), or *No arrow* (no line; the box keeps its place).
  - **Type**: *Plain*, *Stimulates* (green ⊕) or *Inhibits* (red ⊖, ending in a flat bar instead of an arrowhead).
  - **Line**: solid, dashed or dotted, and *Thick*.
  - **Colour**: black, green, red, blue, orange, purple or grey, for any type of arrow.
  - **Notes**: *Note box beside the label* adds a small box with a short arrow pointing at the label (for a drug, a receptor, a remark…).
  - **Beside**: *Flow chart beside this arrow* starts a small flow chart of its own next to the arrow (see below).
- The **label** field on the right of an item is the label of its arrow.
- The bar above the list works on the selected item:

  | Button | What it does |
  | --- | --- |
  | **Move out** / **Move in** | One level out (after the box it was under), or one level in (under the item above it, with an arrow from it). Everything under the item moves with it. |
  | **Up** / **Down** | Moves the item among the items of its level. |
  | **Add** | *Below*: the next item at the same level. *Under*: a box one level down. *To the left* / *To the right*: a box in the **same row**, beside this one, with an arrow to it. |
  | **Link** | Another arrow from this box to any box in another row: tap Link, then the box, in the list or on the chart. It is listed under the item as *also to …*, with its own arrow button and label. |
  | **Look** | Text size, bold, italic, colours, border, corners and category of this box. *Use for all boxes* makes that look the default. |
  | **Delete** | Deletes the item; the items under it move up a level. With an *also to* arrow selected, removes that arrow. |

- A box **beside** another (Add → To the left / To the right) is listed under the box it is beside, before the boxes under that one. Its arrow points *Left* or *Right*, or is *No arrow*. A box has one box on each side at most; a box beside a box can have one beside it in turn, so a line of boxes grows outwards.
- While an item is typed in, **Move out** (⇤) and **Move in** (⇥) sit at the start of its row: they do what Shift+Tab and Tab do, and the iPad keeps its keyboard up. **Enter** then **Move in** (or Tab) on the new empty item puts it under the item above, as in a Word or SmartArt list.
- **While typing** an item:
  - `+ ` or `- ` at the start makes its arrow stimulate or inhibit;
  - `(label)` at the start is the arrow's label, and `(inhibit: label)` or `(stimulate: label)` sets the type too;
  - `A → B → C` (or `->`) makes B under A and C under B. Right after an arrow, `(inhibit)`, `(stimulate: label)` and **arrow words** work too: `Insulin → inhibits → Glucose output` is one red ⊖ arrow, `ACTH → leads to Cortisol` one green ⊕ arrow labelled *leads to*;
  - a name after an arrow that is **already a box** in another row gets an arrow to that box (pointing up when it is higher) instead of a second box, and the chain goes on from there. The item's own text is never merged into another box.
- **Pasting** several lines makes an item of each: a deeper indent is a level down, and bullets and numbers are dropped. A pasted line with arrows (`Stress → CRH`) is read as if typed: the boxes after the arrows hang under its first box, and so do the indented lines below it. This is how to bring in a list from Word or Notes.
- With a keyboard: **Tab** and **Shift+Tab** move in and out, **Alt+↑** and **Alt+↓** move the item, **Backspace** in an empty item deletes it.
- **Capital letters.** Every text that names something is written in **Title Case** (*Hepatic Glucose Output*), in every panel: boxes, note boxes, arrow and joined-line labels, terms and their other names, categories and the chart's name. Small joining words stay small unless they come first (*Uptake into Muscle and Fat*), and a small word typed with a capital is made small; in a hyphenated word only the first part gets a capital (*Self-limiting Infection*). What a term stands for is a meaning, not a name, so it keeps sentence case. **Style → Capital letters** switches every chart on this device to **Sentence case** (*Insulin resistance*): the other words are made small, while you type too. Charts made before open in Title Case. A word is judged once it is finished, so names that start small stay as typed (cAMP, pH, mRNA, p53, α-cells, iNOS…). Right after the app gives a text its capital, **Don't capitalize this** shows under the field: tap it to keep the text as you typed it, everywhere in the chart; the box's **Look** settings have *Keep as typed (don't capitalize)* for later. It is saved with the chart, in the `.md` and `.mmd` files too.
- While you type a box or a label, matching **terms** show under the field: tap one to put it in. If what you type looks like a term already in the chart (what it stands for, another name for it, a likely typo), a hint asks *Same as Cortisol?*.
- Where arrows run together into one box, their arrow settings have **Label the joined line…**: the shared stretch of line can have its own label and type.
- Where two or more arrows point at one box, they come into it **apart**: each on its own, with the same gap between each two, spread evenly either side of the middle of the box. The box's **Look** settings say how many arrows there are, set the **Gap** (8–80 px, 24 to start), and offer **Joined** to run them together into one line instead, for that box only. A joined-line label is kept while they are apart and comes back with *Joined*.

### A flow chart beside an arrow

An arrow can have a small flow chart of its own beside it: how a drug acts on that step, what a receptor sets off, a side pathway. It is drawn in a dashed frame beyond the arrow's label, with a short arrow from the frame to the label, and the main chart makes room for it.

- Open the arrow's settings and tap **Flow chart beside this arrow**. The list switches to the new flow chart, with the cursor in its first box: type it like the main list (Enter, Tab, Move in and out, Add, Link, Look, note boxes all work the same).
- **Arrows into the main chart**, above its list, let its boxes point at boxes **or arrows** of the main chart: pick the box, the type (*points at*, *stimulates* ⊕, *inhibits* ⊖) and what it points at, then **Add arrow**. They are drawn with right angles, the way that crosses the fewest boxes, labels and lines; one into an arrow ends just short of its line, away from its label.
- **Main chart** goes back to the main list. Tapping a box of the flow chart on the chart opens it again, at that box; tapping a box of the main chart goes back to the main list.
- In the arrow's settings, **Flow chart beside it** opens it and the bin removes it (Undo brings it back).

### Ask AI: the chart from your notes, or a change in a sentence

The **Ask AI** box at the top of the list has three ways to ask:

- **Notes**: the text the chart is about (a paragraph from your notes, a page of a textbook, or a rough list). Tap **Ask** and the AI reads it and makes the chart: the key steps as boxes (short, one box per thing), each cause above its effect, with *stimulates* as a green ⊕ arrow, *inhibits* as a red ⊖ arrow, and a label where the text names how one leads to the other; the chart's **name**; and its **terms**, each with what it stands for and its other names. On a chart that already has boxes, Ask sends the chart too, written as lines, and the AI makes the **whole chart again from the chart and the notes**: it keeps every box and arrow the chart shows, in its words, unless the notes say otherwise, and adds what the notes add. Boxes may move. Your terms stay, with what they stand for; a box with the same text keeps its look and category, and the chart keeps its name. With no notes, Ask reads the list itself, tidies it and fills in its terms.
- **Change the chart…**: a change in a sentence (*make cortisol inhibit CRH*, *add insulin under the pancreas*, *remove the immune response*), then **Change**. The AI answers with the smallest list of changes (add a box, rename, remove, set or draw an arrow, move a box under another), and the app makes them; a change naming a box the chart does not have is skipped and said so.
- **Chart from a picture** (the picture button): see below.

After each answer a bar says what changed (*Added 2 boxes and 4 arrows, changed 1 arrow*), and the new and changed boxes and arrows are **outlined in amber** on the chart and marked in the list. **Keep** puts the bar and the outlines away; **Undo** takes the whole answer back in one step. Any other change takes the outlines away too.

Asking with notes is two requests. The first reads the text (and the chart) and writes the chart. The second **checks it against your text**: every arrow (which way it points, ⊕ or ⊖, its label), every box (missing, extra, or one thing in two boxes), the notation, and that the current chart's boxes and arrows are still there, and puts right what was wrong. Only the checked chart is used. Both keep to what the text and the chart say: no steps from outside them.

While it works, the box shows what it is doing and **Stop** cancels. Then it shows:

- what changed, with **Keep** and **Undo**, and *“name”: N boxes, N arrows, N terms*;
- **What the AI understood**: the text in two or three sentences, and its steps in order;
- **Put right by the check**: what the check changed, one line each;
- **Medical notes**, where the text itself looks wrong, leaves out a step or is unclear. Each is marked *Looks wrong*, *Missing step* or *Unclear* and proposes a change; nothing changes unless you tap **Apply** (**Undo** takes it back, **Dismiss** hides the note);
- the model, the time it took and what it cost.

**Notation.** The AI writes notation the way a textbook prints it (H₁ receptor, CO₂, Ca²⁺, TNF-α). What you type yourself is left as typed while you type, and checked **when you save** (see *Save*): texts with numbers, charges or Greek letter names are sent to OpenAI, and each correction is offered for you to accept or skip. Only the notation changes, never a word or a number, and numbers that are part of a name stay (*Type 2 diabetes*, *IL-6*, *GLUT4*). **⋯ → AI settings… → Check notation when saving** switches this off.

**Your API key.** The AI uses your own OpenAI API key. Make one at [platform.openai.com](https://platform.openai.com/api-keys) (*API keys → Create new secret key*), add some credit to the account (*Settings → Billing*), then paste it in under **⋯ → AI settings…**. It is kept in this browser on this device only and sent only to OpenAI's API (`api.openai.com`), straight from the page: there is no server in between. **Forget key** removes it.

**Cost.** Requests are charged to your OpenAI credit at the model's list price ($2 per million tokens read, $10 per million written, thinking included). Preparing a paragraph usually costs about 5 or 6 US cents; a notation check costs a fraction of a cent.

**When it fails.** OpenAI does not let a web page see why it turned a request away, so in the browser a wrong key, an account with no credit and a lost connection all show the same message: check the key, the credit and the connection. If the check fails, the list is not used, and the message says so. Requests ask OpenAI not to store the response (`store: false`).

**Check the AI's answers** (in AI settings) sends five test paragraphs (stress hormones, blood pressure, insulin, inflammation, and one that writes out a term the chart already has as *ACTH*) and scores each checked answer against what that chart must show. Each answer can be opened as a chart, and **Copy report** copies the results. It costs about as much as five charts (about 30 cents).

### The chart's name

Once a chart has a few boxes, the AI gives it a short name from what it shows (*Histamine and itch*), shown at the top for a moment. Every download takes that name as its file name. It is asked once per chart, never over a name you typed yourself, and **Save** waits a few seconds for it if it is not there yet. **⋯ → AI settings… → Name my charts** switches this off.

### Chart from a picture

The **picture button** in the Ask AI box (or **From a picture** on the Start screen) reads a photo or screenshot of a flow chart, from a book, slides, a handwritten page or another app, and makes it a chart you can edit: the same boxes with the same words, the same rows, and the arrows with their direction, ⊕ or ⊖ and labels. The picture is made smaller and sent to OpenAI with your key, in one request; **Stop** cancels it. Arrows between boxes the picture has side by side become *beside* arrows where they can, else the box they point at goes into a row of its own just below. Check the result against the picture; Undo brings back the chart from before.

### Presets: a shape to start from

The Start screen (**⋯ → New chart…**) also shows the shapes a chart can start from, each with a small drawing: pick one and you get that chart with sample text in its boxes. Tap a box in the list and its sample text is selected, so typing replaces it. Everything else works as in any chart: add, delete and move boxes, change arrows.

| Preset | Its shape | Good for |
| --- | --- | --- |
| **Blank** | One empty box. | Typing the list yourself, or pasting notes for the AI. |
| **Flow chart** | One step leads to the next, branching on the way down. | A mechanism, a classification. |
| **Split and rejoin** | Branches spread out from one start, away from the midline, then come back to one end in the middle. | Several mechanisms with one outcome. |
| **Two pathways that meet** | One chart runs down from the top, one runs up from the bottom, and they meet in shared boxes halfway. | Two systems acting on the same steps. |
| **Causes and effects** | Several causes, one condition, several effects. | Risk factors, a disease, its complications. |
| **Feedback loop** | A chain whose end product inhibits its start, around the outside. | Hormone axes, homeostasis. |
| **Decision path** | Questions with a *Yes* and a *No* branch. | Diagnostic and treatment algorithms. |
| **Drug on a pathway** | A pathway with a drug beside the step it inhibits. | Where a drug blocks or boosts a mechanism. |
| **Cycle** | Steps that lead back to the first one. | The cardiac cycle, a vicious circle. |

### Terms

The **Terms** tab lists every word the chart uses (box texts, arrow labels, joined-line labels and note boxes), ticked as used, plus terms you add before using them (**Add term**, or **Paste a list**, one per line).

- For each term you can say what it **stands for** (ACTH: *adrenocorticotropic hormone*) and give **other names** for it. The AI fills these in, and you can change them.
- **Renaming** a term renames it everywhere as you type: the list and the chart follow each keystroke. Renamed to another term, their boxes become one box once you leave the field; left empty, the old name comes back.
- **Deleted texts stay as terms.** A box, label or note box you delete keeps its words in Terms, marked as not used, and typing still offers them. They go when you delete them here or start a new chart.
- Names told apart by a number, a Roman numeral, a Greek letter or a one-letter word (Angiotensin I and II, H₁ and H₂, α- and β-cells), or by opposite beginnings (hyper-/hypo-), are never offered as the same term.
- Terms are saved with the chart, also inside the `.md` and `.mmd` files.

### Style

- **Capital letters**: **Title Case** (the default) or **Sentence case**, for all your charts on this device.
- **Whole chart**: the size of box text and of labels, and the width at which box text wraps.
- **Categories** group the chart into main parts, such as *Physiology* or *Treatment*. Name a category, pick its colour and tick its boxes: they take that background colour, and a **legend** under the chart names each category in use. A box is in one category at most.

For one box, select it in the list and tap **Look**. For one arrow, tap its round button.

### More (⋯)

It holds three things:

- **New chart…** opens the Start screen: blank, from notes, from a picture, a file, Mermaid code, or a **preset**. Undo brings the old chart back.
- **Check the writing** goes through all the chart's text and finds:
  - a box that starts with a small letter, a lone `i`, capitals in the middle of a known word (`HEart`);
  - spacing slips, a word written twice, doubled punctuation, a bracket left open, a full stop at the end of a box or label;
  - arrows and signs typed with keys: `->` → `→`, `>=` → `≥`, `+/-` → `±`, `5 ug` → `5 µg`;
  - misspellings of common and medical words (*hypothalmus*, *pituatary*, *myocardial infraction*…), from a word list built into the app. Nothing is sent anywhere, so it works offline.

  With an OpenAI key and the notation check on, it lists the AI's notation corrections too (*H1 receptor → H₁ receptor*). These are the same changes the check at Save offers. Each shows the text as it is and as it will be, with **Accept** and **Skip**; **Accept all** makes every change at once, as one step you can undo. **Skip** means that change is not offered again, on this device; **Check ignored again** offers everything you skipped once more. Terms with odd capitals (cAMP, mRNA, pH, HbA1c…), gene and ion names and British spellings are left alone.
- **AI settings…**: your key, *Check notation when saving*, *Name my charts*, and *Check the AI's answers*.

### Right half: the live chart

- **Tap a box** to select it; it is selected in the list too, so the bar and **Look** work on it. Round it are four **+** buttons: **below** adds a box under it with an arrow, **left** and **right** add a box beside it with a sideways arrow, and **above** puts a new box between it and the box it hangs from. The new box opens for typing.
- **Tap the selected box again** (or double-tap a box, or press Enter) to type its text on the chart. It is read as an item of the list is: `CRH → cortisol` draws an arrow to the *Cortisol* already there, `(via portal) CRH` puts a label on its arrow, and the first letter gets its capital. Ctrl/⌘+Enter, Esc, or a tap elsewhere finishes.
- **The toolbar** by a selected box (above it, or below the top boxes): **Edit text**; its arrow **plain**, **⊕ stimulating** or **⊖ inhibiting**; its **category colour**; a **note box** on its arrow; **Move out** and **Move in**; **Keep as typed** (don't capitalize); **Delete**; **All settings** (⋯) opens its look in the list.
- **Tap an arrow** to select it; its settings open in the list. A **+** on it puts a new box on the arrow, and its toolbar sets the type, the **label**, the **colour**, a **solid** or **dashed** line and which way it points, or deletes it. **Tap the label** of a selected arrow to type over it on the chart.
- **Picking an item in the list** brings its box or arrow into view on the chart.
- **Tap the stretch where arrows join** (or its label) to label that joined line.
- **Tap a flow chart beside an arrow** to edit it in the list.
- Zoom with the buttons in the corner, by pinching (iPad, trackpad), or with Ctrl+scroll. **Fit to width** fits the chart to its half. Boxes cannot be moved.
- Undo and redo: Ctrl/⌘+Z and Ctrl/⌘+Shift+Z. Delete or Backspace removes the selected box or arrow.

### Save

| Format | What you get |
| --- | --- |
| **Markdown (.md)** | The exact drawing embedded as an SVG image. Works in most Markdown-to-PDF apps. |
| **Markdown (.md), inline SVG** | The exact drawing as SVG markup, for apps that allow HTML but not data images. |
| **Markdown (.md), Mermaid code only** | A plain ```` ```mermaid ```` block. Your app draws it with Mermaid's own layout, so placement will differ. |
| **SVG** | Vector image that scales to any size. |
| **PNG** | Image at 3× resolution. |
| **PDF** | Vector, one page sized to the chart, text kept as real (searchable) text. |
| **Mermaid code (.mmd)** | The chart's source. |

**The check at Save.** Choosing a format opens a panel, *Before saving as PNG* (or SVG, PDF…), that lists the changes the checks offer: the writing check's at once, and, with a key and the notation check on, the AI's notation corrections as they come (*Checking notation…*). Each row shows where the text is, the text as it is and as it will be, with **Accept** and **Skip**; **Accept all** takes them all, as one Undo step. The chart behind the panel shows each change as you accept it. With nothing to change, the panel says *All good: nothing to change.* **Save PNG** (or SVG, PDF…) saves at any time, even while the AI is still checking; **Back to editing**, ✕, Escape or a tap outside closes the panel without saving. Without a key, only the writing check's changes are listed, with a note and a way to **AI settings**; if the AI cannot be reached, the panel says so and Save still works. **Mermaid code…** opens its window with no check.

**Save → Mermaid code…** opens the chart's code in a window over the chart, with the list still in view. The code follows every change to the chart, and you can edit it: while you type in it, code that reads as a flowchart changes the chart at once (the whole edit is one Undo), and code that cannot be read says why and changes nothing. **Copy** copies it; below it you can paste an existing Mermaid flowchart to open as a new chart, and see how a plain Mermaid renderer would draw the code.

The SVG and Markdown files carry only the letters the chart uses (a few KB), so the text looks and wraps identically in any app, even one without the font installed. The first two Markdown options also keep the Mermaid source in a hidden comment: **Open** that `.md` file here and the chart comes back, ready to edit, with its notes and terms.

## Layout rules the app enforces

- Every box in a row has the **same width and height**. Text wraps onto new lines, and the line breaks are balanced so no line is left with one word dangling, as in a word processor table. The row takes the width its widest content needs, up to the "Wrap at" width.
- Arrows join a box's **bottom edge** to the **next row's top edge**, pointing down, or up when you turn them round. They are straight or bend only at 90°.
- **Lines always come out of boxes, never out of other lines.** Each line meets a box at a point of its own: two lines out of one box start a small gap apart, with the gap in the true middle of the box, and three or more are spread evenly around the middle. A line running straight to a box directly above or below keeps the middle, and so does a joined line. Lines heading the same way take their own horizontal runs (the one going further runs higher), so no two run on top of each other.
- **An arrow alone in pointing into an edge comes into its middle**, wherever it comes from: down into the top, up into the bottom, or around the outside into a side. The lines leaving the box at that edge move aside for it, and where so many leave that they would run off the box, they squeeze closer (down to 6 px) before the arrow gives up any of the middle. Two or more arrows into one edge are spaced apart as below. An arrow from a flow chart beside an arrow comes into the middle of an edge too, unless a line leaving the box is there already or every way there runs through a box.
- An arrow that **skips rows** (pointing up, a **feedback loop**) runs around the outside of the chart. Where it is the only line on its box's edge (the bottom of the box it starts from, the top of the box it points at), it meets the middle of that edge. Where that edge already has a line, it leaves or enters the **middle of the box's side** facing the way it goes round, straight out; several on one side are spread around the middle so they never cross. If another box or another loop's label is in the way of the side, it uses a point of its own on the edge, beside the lines already there. Shorter ones run closer to the chart, so longer ones wrap around them. Its label sits outside it, level with a row it passes.
- The children of a box are **spaced evenly and centred under it**, so branches on either side mirror each other.
- A box fed by several boxes sits **centred between them** when there is room.
- A label sits **beside its arrow**, level with the middle of the arrow's own vertical stretch. In the **left half** of the chart it goes on the **left** of the line, in the **right half** on the **right**, so mirrored arrows have mirrored labels and labels face outwards. A ⊕/⊖ preset puts its coloured symbol between the line and the label.
- A **note box** sits further out than its label, on the same side, and the chart makes room for it so it never covers other text, boxes or lines. Note boxes in a chain sit in columns by level, each level with the middle of the boxes pointing at it; boxes of the same level share a column.
- A **flow chart beside an arrow** follows these same rules inside its frame. The frame stands where a note box would, below the arrow's note boxes, and is kept clear of everything else. Its arrows into the main chart bend only at 90°, meet a box away from the points its arrows use, and end just short of an arrow's line.
- A box placed **beside** another sits in its row, right next to it on that side, and the two are joined by a short straight arrow at mid-height, with its label above the line. The boxes under each of them stay under it, and the two keep enough distance for the label.
- An arrow that **inhibits** ends in a flat bar across the line, whatever its colour. An arrow drawn with **No arrow** takes no room: its box keeps its place and nothing is drawn. Where arrows of different colours share an end, the shared tip is black.
- **Category colours** fill the whole box; the legend sits under the chart, left-aligned, in the order the categories were made.
- An arrow's own label never sits beside a **joined line**. Where an arrow's start is shared with its parent's other arrows and its end with the other arrows into its box, its label sits above its own horizontal run, by the corner where it turns into the box. A joined line's label sits beside the shared stretch: below the horizontal runs, or under the box when upward arrows join into it. An arrow from around the outside never joins: it comes into its box on a line of its own.
- Arrows into one box from the row above (or up into it from the row below) meet it **apart**, the box's gap from each other, evenly either side of its middle. The gap shrinks to keep them all on the box, 12 px in from its corners, but never so far that two arrowheads (or bars) touch.
- Where a box **joins** its arrows, they run into one stretch, drawn once. That stretch is black if the arrows on it have different colours, otherwise it takes their colour. A chart saved before arrows came in apart keeps its labelled joined lines joined.
- Rows are evenly spaced, with enough room for the tallest label.

## Current limits

- An arrow joins boxes in **different rows**, except the one between a box and the box placed beside it. Opening Mermaid code with any other arrow between two boxes the app puts in the same row keeps everything else and lists what was dropped. Arrows that point back up in Mermaid code become upward arrows.
- A box has one box on its left and one on its right at most, and the arrow between them has no note boxes.
- Two boxes are joined by one arrow each way at most: with an arrow down already there, the arrow back up runs around the outside of the chart.
- A joined line has a label but no note box.
- A flow chart beside an arrow cannot have flow charts beside its own arrows, and the arrow between a box and the box beside it has none. Its text is not in the Terms tab or the writing check, and plain Mermaid apps do not draw it (it is kept in the file for this app).
- Chart from a picture reads one chart per picture, and its arrows only as far as the picture shows them clearly.
- The writing check knows the words in its built-in lists and their usual endings. A word it doesn't know is not flagged unless it is one letter away from a medical term on its list (so it won't catch every slip), and its spelling suggestions are suggestions: tap Skip for any you don't want.
- Only boxes and arrows. Subgraphs and other Mermaid shapes are drawn as boxes.

## How it works

```
src/
  ai/         the requests to OpenAI, checking the answers, asking with notes (prepare.ts), a change in a sentence (change.ts), the notation check (format.ts), test paragraphs and scoring
  model/      chart data, edit operations, row ordering (graph.ts), the chart as a list (outline.ts), lines (nl.ts)
  layout/     the layout engine (layout.ts) and text wrapping (text.ts)
  render/     layout → drawing primitives → SVG; shared by preview and exports
  mermaid/    Mermaid writer and reader
  export/     SVG, PNG, PDF, Markdown files; font subsetter
  ui/         React panels: the list (ListPanel.tsx), the Ask AI box (AskBox.tsx, useAsk.ts), terms, style, the chart (PreviewPanel.tsx)
```

- **Layout.** Each box with parents gets one *primary* parent (the middle one), which turns the chart into a tree. A tidy-tree pass then places it bottom-up. Each subtree keeps its outline per row (boxes, plus arrow lines and labels in the gaps), and siblings are spaced evenly at the smallest distance that keeps every pair of outlines apart. A box with several parents is then slid to their midpoint, together with everything below it, as far as its neighbours allow. Each line then gets its point on its box's edge, in the order of the boxes at its other end, and its own horizontal "track": a run with another line's start inside it goes below that line's run, one with another line's end inside it goes above, so lines cross as little as they can and never overlap.
- **Flow charts beside arrows** (`src/model/sideChart.ts`) are stored on their arrow (`sideChart`: rows, arrows, note boxes, links into the main chart), with ids of their own. They are edited through a view: a chart with the main chart's settings and colours, written back on every change, so the list editor and the layout work on them unchanged. The layout lays each out as a chart of its own and treats its frame as one more note box of the arrow; then it tries routes with up to four bends for each link, from its box to free points on the target box's edges or along the target line, through channels near the target, beside the box and outside the frame, and keeps the one that runs through the fewest boxes and labels and along or across the fewest lines. In Mermaid code they are kept in a `%% cd:beside` line, with a link into an arrow naming that arrow by its place among the links.
- **Naming** (`src/ai/naming.ts`, `src/ui/useAutoName.ts`) sends the chart as lines, with the notes, once it has two boxes and has been still for 3 seconds, and asks for a title in a small structured answer. A name typed by the user, or a new chart started meanwhile, wins over a late answer.
- **Pictures** (`src/ai/picture.ts`, `src/ui/usePicture.tsx`) are drawn onto a canvas at most 2048 px across and sent as a JPEG with one structured request: boxes with their text, row (from the top) and place across, connections with cause, effect, type and label, terms and a title. Rows come from the picture; the order within a row is the app's own, so arrows do not cross.
- **Mermaid format.** The output is a standard `flowchart TD` with `style`, `classDef` and `linkStyle` lines, so any Mermaid renderer can draw it. `%% cd:` comment lines, which Mermaid ignores, store the exact rows, note boxes (with the box each points at and its level), joined-line labels, boxes that join their arrows (`%% cd:joined`) and gaps between arrows kept apart (`%% cd:apart`), categories, settings, the notes and the terms. ⊕/⊖ arrows are written as labels starting with ⊕/⊖ and coloured with `linkStyle`; dashed and dotted arrows are written `-.->`, thick ones `==>`, with the exact dash and width in `linkStyle`. An upward arrow is written the way it points (`lower --> upper`). A note box is an ordinary node, tied to its arrow's box by an invisible `~~~` link written after all real arrows. An arrow with *No arrow* is an invisible link too, and a `%% cd:arrow` line keeps what a link cannot say: an arrow's own colour, that it is hidden, and for a box beside another the side it sits on.
- **Gap zones.** Each gap between rows has zones above the arrows' horizontal runs, below them, and just above the next row. Lines run through the zones they really cross, and a label is only kept apart from what shares its zone, so labels above and below the runs never push boxes apart for nothing.
- **Label sides.** The layout runs once with each label on the outer side of its branch, then moves every label to the side of its half of the chart and runs again (at most three times in all), since moving labels can move boxes.
- **Arrows that skip rows** sit outside the chart in their own lanes: each gap between rows has room at the top for those leaving the row above and at the bottom for those entering the row below, so their lines never run through labels.
- **The list** (`src/model/outline.ts`) is a view of the chart, not a second copy of it. An item is a box; it sits one level under the box in the row above whose arrow to it came first, and that arrow is the item's own arrow. Every other arrow is a link, listed under the box it starts at. A box with no arrow from the row above sits at the level of its row. Each list action (level up or down, move, add, delete, link) is a change to the rows and arrows, after which the list is read from the chart again, so the two cannot drift apart. What is typed into an item is read when it is left (`readTyped`): a sign or brackets at the start set its arrow, and `->` starts an item under it.
- **Presets** (`src/model/presets.ts`) are ordinary charts, written as rows of box texts and arrows the way they point, and drawn by the same layout: the small drawings in the chooser are those charts laid out without their words. A box still holding its preset's sample text is recognised by its id and text, so nothing extra is saved with the chart.
- **A box beside a box** is a same-row arrow that says which side its box is on (`side` on the arrow). Row ordering (`graph.ts`) puts that box right next to its host; the layout places the pair as one unit and draws the short arrow between them.
- **Lines** (`src/model/nl.ts`). There is no Lines view any more: this reading serves typed list items (arrow words) and the Ask AI box, which sends the chart written as lines. Lines are read into boxes (by text, ignoring case and spacing) and connections. Each connection, in line order, points down unless that would close a loop with the lines before it, or its target already sits higher up through earlier lines or a row set by hand; then it points up. Rows are the longest path down from the top, with boxes nothing points into pulled down next to the box they point at, and rows set by hand kept. The lines and the rows and directions set by hand are saved with the chart (a `%% cd:nl` line in Mermaid code), together with a fingerprint of the boxes and arrows they built. When the chart no longer matches that fingerprint (it was changed in the list or on the chart), the view writes the lines afresh from the chart, and typing starts from those lines. A sideways arrow is an ordinary line there, and stays sideways as long as its two boxes are still in one row. Writing lines from an existing chart sets directions, then rows, by hand only where the lines alone would give a different chart.
- **Asking with notes.** `src/ai/prepare.ts` picks what is sent (the notes with the chart written as lines, or with no notes the list written as lines) and what the answer leaves: the boxes and arrows are the answer's; the terms, the typed list of terms, the texts kept as typed, the notes, settings, categories and a name of the chart's own stay, and a box with the same text keeps its look and category. Both prompts say to keep every box and arrow of the current chart (sent as `<current_chart>`) unless the notes say otherwise. The page calls OpenAI's Responses API with the OpenAI TypeScript SDK, straight from the browser with the user's key, twice. Each request streams, which keeps Safari from dropping a long wait, uses medium reasoning effort, and asks for **structured output** in strict mode, so the answer always parses. The **draft** (`flowchart_draft`) is JSON in the order summary, terms (term, stands for, other names), progression, title, boxes (id, text) and connections (cause, effect, type, label), so the model reads and plans before it draws. The **check** (`flowchart_check`) is sent the paragraph, the chart's terms, the current chart and the draft, and answers with its fixes, the corrected title, terms, boxes and connections, and medical notes (text, kind, and connections to add and remove by box text). Both carry the formatting rule for notation (`src/ai/prompt.ts`). The checked chart is read like any answer; a box or label written as what one of its terms stands for, or as one of its other names, becomes that term (`mapToTerms`), and so do the names in the notes. A note is applied (`applyNote`) by taking its arrows out of the chart's lines and adding its new ones as lines. Every answer is checked and tidied (`checkExtraction`): boxes with the same text are merged, connections to unknown boxes or to themselves and repeats are dropped, labels that only repeat the type are cleared. Its connections are written as lines, causes before effects and feedback last (a depth-first pass marks the arrows that close a loop), and built like typed lines, so the chart has causes above effects. The test paragraphs (`src/ai/fixtures.ts`) list the boxes, cause → effect paths with their sign, names and left-out steps each answer must have; `src/ai/score.ts` checks an answer against them.
- **The check at Save** (`src/model/checks.ts`, `src/ui/useNotation.ts`, `src/ui/ChangeList.tsx`, `src/ui/SaveCheck.tsx`). `listChanges` puts every written text's changes in one list, in reading order: the writing check's fixes, then the notation answer for that text. Notation is asked for only while the panel at Save or Check the writing is open: texts that may hold notation (a number, a charge sign, a caret, a Greek letter written out), without an answer yet and not skipped, go in one small request at a time (`src/ai/format.ts`), and the answers are kept for the visit, so a text is asked about once. An answer is offered only if it changed formatting and nothing else: with subscripts, superscripts and Greek letters written plainly again, it must be the same text, character for character, with every sign, digit, capital and line break where it was. Accept makes the change only if the text is still as it was listed; Skip is stored on the device (`chartdesign.writing.ignore`).
- **Capital letters** (`src/model/capitals.ts`). Every change to the chart goes through one step that writes its names in the chosen style (Title Case or sentence case) and its meanings in sentence case; the field being typed in waits until a word is finished. Texts kept as typed keep the form they were typed in.
- **Terms.** The term list is worked out from the chart each time: its texts in reading order, then the text list's lines, then terms that only have a meaning; texts that differ only in capitals and spacing are one term. Meanings and other names are stored by term (`%% cd:terms` in Mermaid code). Renaming swaps every text with the term's key, and joins boxes by writing the chart as lines and building it again.
- **Writing check.** Rules run on each piece of text and return the stretch to change and its replacement, so a fix never touches anything else; a fix is skipped if the text changed since it was found. Word lists (`src/model/words.ts`) hold everyday words, a medical vocabulary, frequent misspellings and terms whose capitals are correct. A long word in neither list that is one edit (a wrong, missing, extra or swapped letter) from exactly one medical term, with the same first and last letter, is offered that term. When fixing a box or label that the lines name, the same text is changed in the lines, and kept only if the lines still build the same chart.
- **Fonts.** Everything uses Liberation Sans (SIL Open Font License, see `public/fonts/`), which has the same letter widths as Arial. Text is measured in the browser with that font, so wrapping is exact.

## Tests

```bash
npm test             # unit tests, including randomized checks of the layout rules
npm run build && npx vite preview --port 4173 &
npm run e2e          # drives the real app in Chromium (needs Playwright installed)
npm run e2e:list     # the list editor: levels, arrows, links, boxes beside a box
npm run e2e:ask      # the Ask AI box: notes, the chart made again, a change in a sentence, the marks, Keep and Undo (API played by the test)
npm run e2e:prepare  # asking with notes in detail, and notation left as typed until Save, with the API played by the test (saved answers; no key needed)
npm run e2e:start    # the Start screen, and the Mermaid code window under Save
npm run e2e:presets  # New chart: the presets
npm run e2e:ipad     # touch and layout checks at iPad sizes (Chromium standing in for Safari)
npm run e2e:picture  # Chart from a picture, with the API played by the test
npm run e2e:beside   # a flow chart beside an arrow: making it, arrows into the main chart, the file
npm run e2e:typing   # typing in the list by touch: Move in/out, arrow words, capitals, kept terms
npm run e2e:chart    # editing on the chart by touch: + buttons, a box on an arrow, the toolbar, no dragging
npm run e2e:page       # the build for a Claude page (npm run build:page first): AI through Claude, saves through Claude's prompt
npm run e2e:savecheck  # the check at Save: Accept, Skip, Accept all, Save, Back to editing, no key, a failed check (API played by the test)
```

A first visit opens the Start screen, so the scripts that edit the sample chart save it first, through `e2e/sample.cjs` (a unit test keeps `e2e/sample-chart.json` equal to the app's sample chart).

The unit tests check the requests the app sends and how it reads the answers, against a stand-in for the API that streams saved drafts and checks: a check that puts a sign right wins over the draft, notes are returned but not applied, the long name of a term becomes the chart's term, and a failed check means no chart. A good answer for each test paragraph must pass every check, and a poor one (a step from outside the text, feedback drawn as stimulating, a missing box) must fail the right ones. To check the model's real answers, run the live test with your own key (it makes ten requests, about 30 cents in all):

```bash
OPENAI_API_KEY=sk-... npm run test:ai
```

It sends the five test paragraphs and passes when every answer has all its boxes and cause → effect paths and passes at least 90% of all its checks. **Check the AI's answers** in AI settings runs the same test on the iPad.

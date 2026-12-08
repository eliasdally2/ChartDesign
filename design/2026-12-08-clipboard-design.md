# From the clipboard: a Start tile (short design)

Approved by the user on 2026-12-08 ("yes it's ok").

## Why

The user asked whether an Apple Shortcut could send the iPad's clipboard (a picture or text) to the chart maker, so the chart can be
seen in the app on the same iPad. They use the app as a Home Screen web app on an iPad. That app keeps its own saved charts and AI
key, apart from Safari, and a Shortcut opens links in Safari, so a chart sent by a Shortcut would land where the key and the charts
are not.

## Approaches

1. **A "From the clipboard" tile in the app (chosen by the user).** One tap in the Home Screen app reads the clipboard, picture or
   text, and makes the chart. The iPad shows its own Paste prompt first. No Shortcut is needed, pictures work, and the chart lands
   where the other charts are.
2. **A real Shortcut.** It opens the website with the clipboard text in the link. That works for text only: a picture does not fit in
   a link, so for pictures the Shortcut would itself call OpenAI with a stored key. Either way it opens in Safari, not the Home
   Screen app.

## The design

A new way-in tile on the Start screen, after "From notes" and "From a picture":

```
┌──────────────────────────┐
│ 📋 From the clipboard     │
│ Copy text or a picture    │
│ anywhere, then tap here.  │
└──────────────────────────┘
```

On a tap:

- The iPad's own Paste prompt appears first (once per tap; the app cannot skip it).
- **A picture** makes a chart as From a picture does (the same reading, status bar, Stop, Try again and toast).
- **Mermaid code** (text whose first line is `flowchart …` or `graph …`, or Markdown with a ```` ```mermaid ```` block or a ChartDesign
  source tag) opens as a chart at once, with no AI, as Paste Mermaid code does.
- **Any other text** starts a new chart with that text as its notes and asks the AI at once (as From notes, then Ask), so nothing
  more needs a tap.
- **An empty clipboard** (or one with neither text nor a picture): the Start screen stays open and says so.
- **No AI key** (website only; the Claude page needs none): as the other AI tiles do, the AI settings open with a short toast. For
  text, the notes are kept in the new chart, so after adding the key one tap on Ask makes the chart.
- **The chart starts as from the other Start tiles**: Undo brings back the chart before.
- **The clipboard cannot be read** (the Paste prompt was dismissed, the browser has no clipboard reading, or the Claude page's frame
  does not allow it): the Start screen stays open with a short message saying to paste into From notes or Paste Mermaid code
  instead. It never fails silently.

## Non-goals

- No Apple Shortcut, no link that carries the chart, no Share-sheet target.
- No change to From notes, From a picture, Paste Mermaid code or the AI requests themselves.

## Left to the builder

- Where the reading code lives (a small `src/ui/clipboard.ts` with unit tests is the expected shape) and the tile's drawing.
- The exact wording of the messages, in the app's existing plain voice.

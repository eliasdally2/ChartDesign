# How similar apps make creating a diagram easy (research, 2026-12-08)

Asked by the user: "look through GitHub for other similar repos, especially focusing on the user interface of similar apps, to try to improve the current user interface of the app so the diagram is created in an easier way … merge them into less ways, but make those panels smarter, with easier to edit values, more intuitive, and more helpful editing tools and buttons".

Checked from GitHub pages, raw source and search summaries. flowchart.fun and producthunt.com are blocked from this environment, so Flowchart Fun was read from its source. Lines marked "(search)" come from search summaries, not from the project itself. Star counts are as of 2026-12-08.

## Projects

| Project | Stars | How you build | What makes it quick |
|---|---|---|---|
| [Flowchart Fun](https://github.com/tone-row/flowchart-fun) | 3.4k | Indented text | Tapping a box highlights its line; double-click jumps to it; right-click styles write into the line. Pasting 3+ lines asks "Convert?". AI bar: Prompt / Convert / Edit, shown as a diff with Accept / Reject. |
| [Mermaid Live Editor](https://github.com/mermaid-js/mermaid-live-editor) | 6.9k | Code + live preview | Samples, pan/zoom, history snapshots every 60 s. No editing on the chart. |
| [draw.io](https://github.com/jgraph/drawio) | 9.8k | Free canvas | (search) Four arrows around a shape add a connected copy in that direction; "From Text" builds a tree from an outline and keeps the outline for re-editing. |
| [Excalidraw](https://github.com/excalidraw/excalidraw) | 137k | Canvas | Ctrl+arrow adds the next connected box; text-to-diagram dialog with Mermaid preview and "Fix" that never applies itself. |
| [tldraw](https://github.com/tldraw/tldraw) | 51.8k | Canvas, touch | (search) "+" handles on four sides of the selected shape add a connected shape; they keep their size at any zoom. |
| [React Flow](https://github.com/xyflow/xyflow) | 39.3k | Library | (search) Tree layout with "+" placeholders and buttons on arrows; touch mode with larger handles; toolbar beside a node. |
| [D2](https://github.com/terrastruct/d2) / [playground](https://github.com/terrastruct/d2-playground) | 26.1k | Text | `x -> y: label`; warnings shown in the editor. |
| [Markmap](https://github.com/markmap/markmap) | 13.3k | Markdown | Text to map only; folding branches. |
| [Mind Elixir](https://github.com/SSShooter/mind-elixir-core) | 3.2k | Mind map | Enter: sibling, Tab: child, Ctrl+Enter: insert a parent, F2: edit a box or an arrow label, Alt+↑/↓: reorder. Touch events. |
| [simple-mind-map](https://github.com/wanglin2/mind-map) | 13.2k | Mind map | Outline side panel, org-chart layout, cross-links, AI generation, Mermaid export. |
| [Graphviz Visual Editor](https://github.com/magjac/graphviz-visual-editor) | 821 | Text and canvas, both ways | Edits on the chart rewrite the text; selection shows in the text. |
| [Visimer](https://github.com/inkeep/visimer) | 160 | Visual Mermaid editor | Double-click a label to type on the chart; small pop-ups for shape, arrow, colour; rewrites only what changed; selection synced. |
| [Next AI Draw.io](https://github.com/DayuanJiang/next-ai-draw-io) | 37.4k | Chat beside a canvas | AI works on the selection; pictures go in the same chat; each AI change is a version card; one undo takes back a whole AI change. |
| [Flowy](https://github.com/alyssaxuu/flowy), [Drawflow](https://github.com/jerosoler/Drawflow) | 12.2k, 6.2k | Drag blocks | Snap under a parent; long-press to delete; pinch zoom. |

## Patterns that fit ChartDesign

1. One source of truth (the chart model, shown as the list); the chart and Mermaid are views of it.
2. Tapping a box selects its list item, and the other way round. (Done today.)
3. Large "+" buttons around the selected box on the chart: below adds a box under it with an arrow; left / right adds one in the same row.
4. A "+" on an arrow puts a step in between; tapping an arrow edits its label and type.
5. Editing a box's or an arrow's text on the chart itself.
6. One small toolbar by the selection: ⊕ / ⊖ / colour, note box, level up / down, delete.
7. Keys and buttons for the same actions: Enter sibling, Tab child, Shift+Tab up a level, insert a parent, reorder.
8. "Also to…": pick the box an arrow goes to from a searchable list of box names.
9. AI as one command in the editor (notes, a picture, or a change), not a separate mode.
10. AI changes shown for review, with the changed boxes marked, Keep / Undo, and one undo for the whole change.
11. Presets open as a starting chart in the normal editor.
12. Code that cannot be read: the bad line marked, a fix offered, never applied by itself.
13. Automatic snapshots of the chart, as a safety net against Safari clearing site data.
14. Zoom to fit that stays on while the chart changes.

## Patterns that would not fit

- Dragging boxes anywhere: fights the automatic layout, and positions cannot be kept in Mermaid.
- Controls that appear on hover: an iPad has none.
- Dragging from one connection point to another: fiddly by touch; arrows meet boxes at set points anyway.
- Typing syntax as the main way in: too technical as the first way; fine as an advanced view.
- AI that rebuilds the whole chart for a small change: it loses careful edits.

## How text and canvas stay in step elsewhere

Flowchart Fun keeps the text as the only copy and redraws from it; each box knows its line, so taps and styles on the chart write back to the text. Graphviz Visual Editor and Visimer edit both ways and keep selection in step. draw.io's From Text keeps the outline with the drawing and rebuilds from it. Markmap goes one way only.

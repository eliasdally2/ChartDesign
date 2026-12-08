# Arrow styles, categories, label-box chains, writing check — plan

Goal: the six requests of 2026-12-05 plus two extras, each shipped as its own commit with unit tests and e2e steps.

Stack: Vite + React + TypeScript, vitest, Playwright e2e (`e2e/smoke.cjs`, `e2e/ipad.cjs`). Layout stays in our own engine (`src/layout/layout.ts`); everything drawn goes through `buildScene`, so exports match the preview.

## Global constraints
- Works by touch on iPad Safari; no online services.
- Old charts and old Mermaid files open unchanged (all new fields optional).
- Mermaid output stays valid plain Mermaid; exact details go in `%% cd:` lines.
- Natural language rebuilds keep looks (line style, category, label boxes).

## Tasks (in order)
1. **Inhibition bar + line styles.**
   - `ArrowHead.shape: 'arrow' | 'bar'`. Negative arrows, red joined lines and red pointers end in a bar ⊣, with the ⊖ kept.
   - `Arrow.line?: { dash?: 'dashed' | 'dotted'; width?: number }`. `LineSeg` gets `dash`/`width`; a shared stretch keeps a style only if every arrow on it agrees.
   - Presets (one select): Black, ⊕ Green, ⊖ Red, Main pathway (thick), Indirect (dashed), Weak/indirect ⊕, Weak/indirect ⊖, Possible/proposed (dotted).
   - Also a solid/dashed/dotted control and a width stepper.
   - Mermaid: `-.->`/`==>` plus `linkStyle stroke-dasharray`/`stroke-width`; reads both.
2. **NL arrow words.**
   - `a → stimulates → b` merges into one green arrow with no label. `a → leads to b` gives a green arrow labelled "leads to"; red words do the same in red.
   - The setting "a new box pointing at a placed box goes above / below it" lives in `NaturalText.newBelow`.
3. **Categories.**
   - `Chart.categories: {id,name,color}[]`, `Box.category`. The category colour overrides the box fill.
   - Legend below the chart; a Categories tab with name, preset colours and a box checklist (one category per box).
   - Mermaid `cd:cat` + `classDef`.
4. **Label-box chains.**
   - `SideBox.target?` (another label box; absent = the label) and `level?`. Several per arrow.
   - Laid out as a small tree growing outward from the label, columns by level.
   - Level stepper per box.
5. **Back-and-forth arrows.** One down and one up arrow may join the same two boxes; the up one is drawn around the outside like a loop.
6. **Writing check.**
   - `src/model/writing.ts` holds rules: capitals, stray caps, lone "i", spacing, repeated words, symbols (→ ≥ ≤ ± ²⁺ ₂), brackets, common misspellings and medical words.
   - A Writing tab with Fix / Ignore / Fix all; fixes also patch the NL lines when they are in sync.

## Review focus
- Old saved charts and Mermaid files load and look the same.
- NL rebuild after any of these edits keeps styles, categories and chains.
- Shared line stretches with mixed styles draw solid, never twice.
- A label-box chain never overlaps the chart (its reach feeds the contours).
- A writing fix never changes text the user didn't tap.

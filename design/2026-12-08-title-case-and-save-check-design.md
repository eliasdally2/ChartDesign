# Title Case, and the check at Save (P) — design

Status: approved by the user, 2026-12-08; shipped 2026-12-08.

## Why

The user, 2026-12-08: "Make the capitalization styling by default follow Title capitalization not sentence capitalization, and the check AI writing should run when the chart is getting saved, and when the user presses to save, the check runs show up in a panel of the terms that were written and how they will get changed, and the user accepts each change one by one and then can click save or go back to the editing".

ChartDesign has one user. They build medical flow charts on an iPad in Safari, mostly by touch, and save them as files (PNG, PDF, SVG, Markdown, Mermaid) for notes and study. Box texts are names ("Hepatic Glucose Output"), and the user wants them to read like headings. Today the app gives a text only a capital first letter (sentence case) as you type, and an AI request fixes notation (H1 → H₁, Ca2+ → Ca²⁺) by itself a moment after you stop typing, with a toast and Undo. The user wants to see and approve each change instead, at the moment the chart leaves the app: when they save it.

## What the user decided

Asked one question at a time; these answers are theirs.

1. **What the check covers: B.** The AI notation check *and* Check the writing (spelling and wording), in one list at Save.
2. **When the panel shows: after the format.** Save → a format (say PNG) → the panel lists each change → **Save PNG** or **Back to editing**. The Mermaid code window (Save → Mermaid code…) opens without a check: it is not a file.
3. **Nothing to change: show "All good" first.** The panel opens anyway and says nothing needs changing; one tap on Save PNG saves.
4. **While the AI is still checking: Save works any time.** The spelling and wording changes show at once; the panel says "Checking notation…" and the AI's changes join the list when they arrive. Save can be tapped before then.
5. **Skip: never again for that text.** A skipped change is not offered again while the text stays as it is. Check the writing (⋯) can show skipped ones again.
6. **While typing: nothing.** The AI no longer changes notation as you type. Every notation change is offered in the panel, for you to accept.
7. **No OpenAI key: spelling only, with a note.** The spelling and wording changes show, with a line: "The notation check needs an OpenAI key — AI settings".
8. **Title Case keeps small words small unless first:** "Uptake into Muscle and Fat", "Via SNS".
9. **Which texts: names Title Case, meanings sentence case.** Boxes, arrow labels, the chart name, categories and terms get Title Case. A term's meaning ("Stands for") is a description and keeps sentence case: "The hormone that lowers blood glucose".
10. **Old charts switch to Title Case when opened.** Their words change the first time they are opened.
11. **The switch: one setting for all charts.** Title Case or Sentence case, for every chart, on this device. Title Case is the default.
12. **⋯ → Check the writing stays, with notation too.** It becomes the same check as at Save, usable any time without saving, and it can show skipped changes again.
13. **Accept all as well.** Each change has Accept and Skip, and an "Accept all" button sits above the list.
14. **A small word typed with a capital is made small** in Title Case: "Uptake Into Muscle" → "Uptake into Muscle". "Don't capitalize this" keeps a text exactly as typed.
15. **Switching to sentence case makes the other words small:** "Uptake into Muscle and Fat" → "Uptake into muscle and fat". Names the app knows (Krebs, Golgi, Cushing…), abbreviations (ACTH, SNS) and symbols (Na⁺, pH) keep their capitals.
16. **Sentence case holds while typing too:** "Insulin Receptor" typed in sentence case becomes "Insulin receptor".
17. **Hyphens: only the first part** gets the Title Case capital: "Insulin-dependent Uptake", "Glucose-6-phosphate".

Earlier decisions that still hold: touch first (44 px targets, no hover-only controls, no dragging boxes), the app's own layout engine with Mermaid as the file format, "Don't capitalize this" on every field the app capitalizes.

## Goals

- Box texts, labels, names, categories and terms read as headings (Title Case) without the user doing anything.
- Nothing changes the user's words behind their back except the capital letters of the chosen style; every other correction (notation, spelling, wording) is shown and accepted one by one before a file is saved.
- Saving stays quick: one extra screen, and Save never waits for the notation check.

## Non-goals

- No AI on the capital letters: the style is a fixed rule that runs on the device, as today.
- No check on the Mermaid code window, on the browser's own autosave, or on Ask AI's answers as they arrive (they are checked at the next save like any text).
- No change to how Ask AI builds charts.

## Anti-goals (a failure even if it works)

- The app capitalizing or lowering letters inside a name, abbreviation, symbol or unit: "pH" → "PH", "ACTH" → "Acth", "mg" → "Mg", "Na⁺" → "na⁺", "cAMP" → "CAMP".
- Words changing under the cursor while a word is still being typed.
- A save blocked or slowed by the notation check (offline, no key, a slow answer).
- A skipped change coming back at every save.

## Approaches considered (for the panel)

1. **After the format (chosen).** Save → format → panel → Save <format> or Back to editing. One extra screen; the format is already known, so the panel's Save button saves in it.
2. **Before the format.** Save → panel → "Choose a format…" → menu. One more step every time, and the panel shows even when the user only wants the code window.
3. **Inside the Save menu**, above the formats. No extra screen, but long lists push the formats off an iPad screen, and accepting one by one in a menu is cramped.

Title Case had one sensible way: extend today's capital-letter rule (`src/model/capitals.ts`, applied to every chart text when an edit is finished) from the first word to every word.

## The design

### 1. Capital letters: a style for every chart

One setting, **Capital letters: Title Case / Sentence case**, stored on the device (like the other preferences in `src/ui/stored.ts`), default Title Case. It is shown at the top of the Style tab, marked as applying to all charts. Changing it restyles the open chart at once, as one Undo step; other charts follow when they are opened.

The style applies where today's sentence case applies (`mapChartTexts`): the chart name, box texts, arrow labels, joined-line labels, label boxes, note boxes, the flow charts beside arrows, the typed list of terms, terms and their other names, and category names. A term's meaning keeps today's rule in both styles: only its first letter gets a capital, and no other word is changed (decision 9; a meaning is prose and holds names, of people, drugs and places, that no list knows, so lowering its words would break the first anti-goal). The notes are never touched.

**Title Case**, word by word:
- The first word gets a capital.
- Every other word gets a capital, except the small words, which are made small (decision 14): *a, an, the, and, but, or, nor, as, at, by, for, from, in, into, of, off, on, onto, per, to, up, via, vs, with*.
- Only the first part of a hyphenated word (decision 17).
- Left exactly as they are: a word that starts small on purpose (today's `keepsSmallStart`: pH, cAMP, mg, mmHg, α-cells, e.g.), a word with capitals or digits after its first letter (ACTH, IL-6, Na⁺, CO₂, H₁), a word starting with a digit or a non-Latin letter, and a text kept as typed.

**Sentence case**, word by word (decisions 15, 16):
- The first word gets a capital, as today.
- Every other word is made small, unless the app knows it keeps its capital: a word with capitals or digits after its first letter (ACTH, IL-6, Na⁺), a chemical element symbol (Na, K, Ca, Cl, Mg, Fe, …), a proper name from a new list of names used in medicine and biology (Krebs, Golgi, Cushing, Addison, Langerhans, Starling, Frank, Purkinje, Parkinson, Alzheimer, Graves, Hashimoto, Conn, Bowman, Henle, …), or the pronoun I.

**When:** as today, a word is judged once it is finished (a space follows it, or the edit is finished by leaving the field), so a word being typed is never changed under the cursor (anti-goal). A chart opened from storage or a file is restyled on opening (decision 10), with no Undo step, as charts are capitalized on opening today.

**"Don't capitalize this"** stays on every field. It puts back the text exactly as it was typed and keeps it so: the style no longer touches that text, in either direction, wherever it appears.

The writing check's own capital rules ("Starts with a small letter", "Small letter after the end of a sentence") must never suggest something the style would undo.

### 2. The check at Save

**Which saves:** every file in the Save menu (the three Markdown kinds, SVG, PNG, PDF, Mermaid .mmd). Not "Mermaid code…" (decision 2).

**Which texts:** every text the user wrote that goes into a saved file ("the terms that were written"): the chart name, boxes, arrow and joined-line labels, label boxes, note boxes, the flow charts beside arrows (their boxes and labels), category names, the typed list of terms, terms, their other names and their meanings. Both checks cover all of them; today `checkChart` misses the flow charts beside arrows and the terms' other names and meanings, and `chartSpots` (notation) covers only boxes and labels, so both are widened. Accepting a change to a term renames the term everywhere it stands (`renameTerm`), as editing it in Terms does.

**Flow:** tapping a format opens a panel over the chart, titled for the format ("Before saving as PNG"). It lists:
- every Check the writing finding (`checkChart` in `src/model/writing.ts`, built in, instant), and
- every notation change from the AI (`checkFormatting` in `src/ai/client.ts`, for the texts `mayNeedFormatting` picks), which join the list when the answer comes (decision 4).

Each row shows where the text is (Box, Arrow label, Chart name, Category, Term…), the text as it is, and the text as it will be, with the changed part marked, and two buttons, **Accept** and **Skip** (44 px). **Accept all** sits above the list (decision 13). At the bottom: **Back to editing** and **Save PNG** (the format's name).

```
Before saving as PNG                                       ✕
Checking notation…                              [Accept all]
Box        H1 receptor   →  H₁ receptor        [Accept] [Skip]
Box        Ca2+ influx   →  Ca²⁺ influx        [Accept] [Skip]
Label      glucagone     →  glucagon           [Accept] [Skip]
                 [Back to editing]   [Save PNG]
```

- **Accept** changes that text in the chart at once (the chart behind the panel shows it) and removes the row. Each Accept is one Undo step; Accept all is one Undo step.
- **Skip** removes the row and remembers the change for that text on this device, so it is not offered again while the text stays as it is (decision 5). A skip is stored for that kind of change and that exact text (so "glucagone → glucagon" skipped in one box is still offered in a box with another text), in the writing check's ignore list (`src/ui/writingIgnore.ts`), so ⋯ → Check the writing → "Check ignored again" brings skipped ones back. Ignore entries saved before this change keep hiding what they hid.
- **Save <format>** saves the chart as it is now, with whatever was accepted, in that format, and closes the panel. Rows not answered are left as they are (neither accepted nor skipped). It works while the AI is still checking (decision 4).
- **Back to editing** (or ✕, Escape, a tap outside) closes the panel without saving. What was accepted stays accepted.
- **Nothing to change:** the panel says "All good: nothing to change." with Save <format> and Back to editing (decision 3). While the AI is still checking it says "Checking notation…" instead, and becomes "All good" when the answer adds nothing.
- **No key:** the writing changes show, with the line "The notation check needs an OpenAI key — AI settings", the last two words a button to the AI settings (decision 7).
- **The AI fails** (offline, key refused, credit out, a slow answer): a line says the notation check could not run and why; the writing changes and Save are unaffected.
- **The chart's name:** as today, a chart with boxes but no name is named by the AI before it is saved (`autoName.ready()`, up to 6 s). The naming starts when the panel opens, so it is usually done before Save is tapped; a name that arrives while the panel is open is checked like any other text.
- **Asked once per text:** the AI's answer for each text is remembered for the visit, so saving again, or opening Check the writing, does not ask again about a text it has already judged.

### 3. ⋯ → Check the writing

The same check and the same list as the Save panel, with Accept, Skip and Accept all, opened from ⋯ at any time (decision 12). It has no Save button; it keeps "Check ignored again". It runs the notation check when opened (with a key), so the count shown on ⋯ stays the built-in check's count until it has run.

### 4. The notation check while typing

`useFormatCheck` no longer changes texts as you type (decision 6): no request while editing, no "Notation fixed" toast. The AI settings switch "Fix notation as I type" becomes "Check notation when saving" (on by default); when it is off, the panel shows only spelling and wording.

## Constraints

- iPad Safari, by touch: every button at least 44 px; no hover-only controls; the panel fits an iPad in both orientations and scrolls inside itself.
- The AI is OpenAI, with the user's own key stored on the device; nothing is sent without a key; only the texts that may hold notation are sent.
- Existing files keep opening: the style is a device setting, not part of the Mermaid file, so files are unchanged.
- Tests first (unit tests with vitest; the browser tests in `e2e/` with the AI mocked).
- Code style: single quotes, lines up to about 140 characters, no reformatting by prettier.

## Calls I made (not asked)

- The Save panel and ⋯ → Check the writing share one list component and the same words (Accept, Skip, Accept all); today's "Fix" and "Ignore" become Accept and Skip.
- The small-word list above (articles, short conjunctions, prepositions up to four letters, plus via and vs). A capital single letter "A" typed by the user is left as typed, because it often names something (Vitamin A, Hepatitis A, Protein Kinase A); the app never capitalizes a small "a" after the first word.
- No "last word gets a capital" rule (some book styles have it): a label being typed would flip its last word back and forth.
- The proper-name and element-symbol lists live with the other word lists (`src/model/words.ts`).
- A term's meaning keeps today's first-letter-only rule in both styles (the reviewer's question: the new sentence case would lower names in prose).
- The check covers every text that goes into a saved file, with both checks widened to the flow charts beside arrows and to terms' other names and meanings (the reviewer's question; from "the terms that were written").
- A Skip hides that change for that exact text only; older Ignore entries keep working as before (the reviewer's question).
- The AI still names an unnamed chart before it is saved, as today; only the notation check never holds Save back (the reviewer's question).

## Left to the builder

- How "Don't capitalize this" stores a kept text's typed form (today `keepCase` stores only lowercase keys, which cannot hold "kept exactly as typed" for several words), keeping old charts' kept texts working.
- How the panel marks the changed part of a text, and its layout on a narrow screen.
- The exact proper-name list.
- How the panel's AI request is cancelled when the panel closes or the chart changes underneath.

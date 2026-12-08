# Title Case, and the check at Save (P) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chart texts follow Title Case by default (sentence case by a setting for all charts). The AI notation check and Check the writing move to Save: one panel lists every change, each to Accept or Skip, then Save or Back to editing.

**Architecture:** The capital-letter rule stays a pure function applied to every chart text when an edit finishes (`capitalizeChart`, run by the history), now with a style. Both checks feed one list model (`src/model/checks.ts`) over one widened set of chart texts (`textItems` in `src/model/writing.ts`). The AI notation answers come from one cached hook (`useNotation`). One list component serves the Save panel and ⋯ → Check the writing.

**Tech Stack:** React 19, TypeScript (strict), Vite 8, vitest (environment node), Playwright browser scripts in `e2e/` with the OpenAI API mocked.

**Spec:** `design/2026-12-08-title-case-and-save-check-design.md` (approved 2026-12-08). Decisions are cited as D1–D17 from its "What the user decided" list.

## Global Constraints

- Develop and push only on `claude/fervent-archimedes-iwe3rw`. No pull request.
- Commits end with the two lines `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01DpWfqhPUBCc9uXudNCPwue`. No model names in code or commits.
- Touch first (iPad Safari): every new button at least 44 px high (and wide for icons); no hover-only controls; no dragging.
- Single quotes, lines up to about 140 characters, do not run prettier.
- Tests first for every change: `npx vitest run` (unit), `npx tsc --noEmit -p .` (types), and the browser scripts: `npx vite build --outDir $S/dist --emptyOutDir`, `npx vite preview --port 4173 --strictPort --outDir $S/dist` in the background, then `OUT_DIR=$S/e2e node e2e/<name>.cjs` (`S` = the session scratchpad).
- The style setting is stored on the device under `chartdesign.case`: `''` (empty, the default) means Title Case, `'sentence'` means sentence case. It is not saved in charts or files.
- Small words (D8, D14): `a an the and but or nor as at by for from in into of off on onto per to up via vs with`.
- Button words: **Accept**, **Skip**, **Accept all**, **Back to editing**, **Save <format>** (e.g. "Save PNG"), "All good: nothing to change.", "Checking notation…", "The notation check needs an OpenAI key — AI settings".
- The Mermaid code window (Save → Mermaid code…) never gets the check (D2).

## Review Focus

1. **Line breaks inside a text** ("insulin\nrelease"): each word after a break is styled like any other word; only the text's first word counts as first. Pinned in Task 1.
2. **Words with symbols around them** (apostrophes, slashes, brackets, charges: "cushing's disease", "Na+/K+ pump", "(via SNS)", "Ca²⁺ influx"): the capital goes on the first letter of the word, never after an apostrophe, and charge signs and brackets stay. Pinned in Task 1.
3. **Switching back and forth** (Title → sentence → Title): names the app knows, abbreviations and single capital letters come back unchanged ("Krebs Cycle Rate", "Vitamin A Deficiency"). Pinned in Task 1.
4. **A row gone stale**: a change accepted after its text was edited, or after another change in the same text was accepted, does nothing to the newer text, and the list is rebuilt from the chart as it is now. Pinned in Task 4.
5. **More texts than one request takes** (over 60 texts that may need notation): they are asked in several requests, and none is asked twice. Pinned in Tasks 4 and 5.

---

### Task 1: The two styles in the model

**Files:**
- Modify: `src/model/words.ts` (add `SMALL_WORDS`, `ELEMENTS`, `PROPER_NAMES`)
- Modify: `src/model/capitals.ts`
- Test: `src/model/capitals.test.ts`

**Interfaces:**
- Consumes: `keepsSmallStart`, `boxKey`, `LIST_LINE` (exist).
- Produces:
  - `type CaseStyle = 'title' | 'sentence'` (exported from `capitals.ts`)
  - `styleText(text: string, finished: boolean, style: CaseStyle): string`
  - `sentenceCase(text: string, finished: boolean, keep?: ReadonlySet<string>): string`: unchanged, first letter only. From now on it is used only for term meanings.
  - `unstyle(text: string): string`: every word's first letter made small where a style could have made it capital.
  - `mapChartTexts(chart: Chart, f: (text: string) => string, meaning: (text: string) => string = f): Chart`: meanings go through `meaning`.
  - `capitalizeChart(chart: Chart, finished: boolean, before?: Chart, style: CaseStyle = 'title'): Chart`
  - `wasCapitalized(typed: string, shown: string, style: CaseStyle): boolean`: `shown !== typed && shown === styleText(typed, true, style)`.

The rule, word by word (a word is a run of non-space characters; its letters are judged without the punctuation around it):
- A word is judged only once finished: whitespace follows it in the text, or `finished` is true. The text's first word is the first word of its first line, and a word right after a sentence's end (a word ending in `.`, `!` or `?` that is not in `ABBREVIATIONS`) counts as a first word too, in both styles, so the style never undoes the writing check's "Small letter after the end of a sentence".
- Never touched: a word whose first letter is not a Latin letter; a word `keepsSmallStart` holds (pH, cAMP, mg, a capital or digit after the first letter: ACTH, IL-6, H₁, AND); a single capital letter (A, K, I).
- **Title:**
  - The first word gets a capital.
  - Any other word in `SMALL_WORDS` that is written as a capital followed by small letters is made small ("Into" → "into").
  - Any other word gets a capital on its first letter only. The parts after a hyphen are left as typed (D17).
- **Sentence:**
  - The first word gets a capital.
  - Any other word written as a capital followed by small letters is made small, unless it is in `ELEMENTS` or `PROPER_NAMES`. Each part of a hyphenated word is judged like that.
  - A possessive is judged by the part before its apostrophe: "Cushing's".
- `ELEMENTS`: two-letter element symbols that are not English words: Na Cl Ca Mg Fe Zn Cu Mn Co Li Se Cr Al Hg Pb Ag Au Pt Sr Ba Br Rb Cs.
- `PROPER_NAMES`: names used in medicine and biology, at least: Krebs Golgi Cushing Addison Langerhans Starling Frank Purkinje Parkinson Alzheimer Graves Hashimoto Conn Bowman Henle Kupffer Leydig Sertoli Schwann Ranvier Broca Wernicke Hodgkin Huntington Crohn Down Turner Klinefelter Cori Michaelis Menten Henderson Hasselbalch Nernst Goldman Fick Poiseuille Laplace Bohr Haldane Hering Breuer Bainbridge Cushing's.
- `unstyle` makes the first letter small of every word that is a capital followed by small letters and is not in `ELEMENTS` or `PROPER_NAMES`. It is used when "Keep as typed" is switched on with no typed form (Task 2).
- In `capitalizeChart`, names (everything `mapChartTexts` visits but meanings) go through `styleText(…, style)`. Meanings go through `sentenceCase` in both styles (spec §1). Kept texts are handled in Task 2: for this task, keep today's `smallFirst` handling.

- [ ] **Step 1: Write the failing tests** in `src/model/capitals.test.ts`, `describe('Title Case and sentence case')`. Each line is `expect(styleText(input, true, style)).toBe(output)`:

| style | input | output |
|---|---|---|
| title | `uptake into muscle and fat` | `Uptake into Muscle and Fat` |
| title | `via SNS` | `Via SNS` |
| title | `Uptake Into Muscle` | `Uptake into Muscle` |
| title | `the liver` | `The Liver` |
| title | `insulin-dependent uptake` | `Insulin-dependent Uptake` |
| title | `glucose-6-phosphate` | `Glucose-6-phosphate` |
| title | `pH falls` | `pH Falls` |
| title | `cAMP rises` | `cAMP Rises` |
| title | `5 mg dose` | `5 mg Dose` |
| title | `ACTH release` | `ACTH Release` |
| title | `IL-6 and TNF-α` | `IL-6 and TNF-α` |
| title | `H₁ receptor` | `H₁ Receptor` |
| title | `α-cells release glucagon` | `α-cells Release Glucagon` |
| title | `vitamin A deficiency` | `Vitamin A Deficiency` |
| title | `cushing's disease` | `Cushing's Disease` |
| title | `Na+/K+ pump` | `Na+/K+ Pump` |
| title | `(via SNS) uptake` | `(Via SNS) Uptake` |
| title | `insulin\nrelease into blood` | `Insulin\nRelease into Blood` |
| title | `AND gate` | `AND Gate` |
| title | `insulin rises. the liver responds` | `Insulin Rises. The Liver Responds` |
| sentence | `Insulin rises. The Liver responds` | `Insulin rises. The liver responds` |
| sentence | `Uptake into Muscle and Fat` | `Uptake into muscle and fat` |
| sentence | `Insulin Receptor` | `Insulin receptor` |
| sentence | `Krebs Cycle` | `Krebs cycle` |
| sentence | `Release Of ACTH` | `Release of ACTH` |
| sentence | `Na Channel Opens` | `Na channel opens` |
| sentence | `Uptake In Muscle` | `Uptake in muscle` |
| sentence | `Vitamin A Deficiency` | `Vitamin A deficiency` |
| sentence | `Insulin-Dependent Uptake` | `Insulin-dependent uptake` |
| sentence | `pH Falls` | `pH falls` |
| sentence | `Cushing's Disease` | `Cushing's disease` |

Plus:
- `styleText('uptake mus', false, 'title')` → `'Uptake mus'` (the word being typed is left alone).
- Round trip: `styleText(styleText('Krebs Cycle Rate', true, 'sentence'), true, 'title')` → `'Krebs Cycle Rate'`.
- `unstyle`: `'Uptake into Muscle'` → `'uptake into muscle'`; `'ACTH Release'` → `'ACTH release'`; `'Krebs Cycle'` → `'Krebs cycle'`.
- `capitalizeChart`:
  - The default style is Title: a box `uptake into muscle` becomes `Uptake into Muscle`.
  - A term meaning `the hormone that lowers blood glucose` becomes `The hormone that lowers blood glucose` in both styles.
  - A meaning `Discovered by Banting and Best` is unchanged in sentence style.
- `wasCapitalized('uptake into muscle', 'Uptake into Muscle', 'title')` → true.

- [ ] **Step 2: Run** `npx vitest run src/model/capitals.test.ts`. Expected: FAIL (`styleText` is not exported).
- [ ] **Step 3: Implement** the word lists, `styleText`, `unstyle`, the `meaning` parameter of `mapChartTexts`, and the `style` parameter of `capitalizeChart` and `wasCapitalized`. Update the callers that do not compile; they pass `'title'` until Task 3 wires the setting.
- [ ] **Step 4: Run** `npx vitest run src/model/capitals.test.ts`. Expected: PASS. Then run `npx vitest run` and `npx tsc --noEmit -p .`. Existing tests that expect sentence-case results from `capitalizeChart`'s default now see Title Case: pass `'sentence'` where the test is about something else, and change the expected value where the test is about capitals. Record each such change in the ledger.
- [ ] **Step 5: Commit** `Title Case and sentence case as styles for chart texts`.

### Task 2: Kept texts keep the form they were typed in

**Files:**
- Modify: `src/model/capitals.ts` (`setKeepCase`, `readKeepCase`, `carryKeepCase`, `capitalizeChart`'s kept texts; new `isKept`)
- Modify: `src/model/terms.ts:236-237` (rename carries the kept form)
- Modify: `src/model/writing.ts:371` (kept set by `boxKey`)
- Modify: `src/ui/ChartTools.tsx:292`, `src/ui/Look.tsx:104` (use `isKept`)
- Modify: the callers of `CapsHint`'s `onKeep` (`src/ui/ListPanel.tsx:712,723`, `src/ui/PreviewPanel.tsx:421,447`, `src/ui/TermsPanel.tsx:174`, `src/ui/CategoriesPanel.tsx:103`, `src/App.tsx:552`) pass the typed text as the form
- Test: `src/model/capitals.test.ts`, `src/mermaid/mermaid.test.ts`

**Interfaces:**
- Consumes: Task 1's `unstyle`, `styleText`, `CaseStyle`.
- Produces:
  - `Chart.keepCase` holds each kept text in the form to show it. Entries saved before this change are lowercase keys and still work.
  - `setKeepCase(chart: Chart, text: string, keep: boolean, form: string = unstyle(text)): Chart`: keeping puts `form` in place of every text whose `boxKey` is `boxKey(text)`.
  - `isKept(chart: Chart, text: string): boolean`
  - `readKeepCase(v: unknown): string[] | undefined`: keeps strings as written, one per `boxKey`, the first one winning.
  - `capitalizeChart`, for a text whose `boxKey` matches a kept entry: when the entry has a capital letter, the entry itself; otherwise `unstyle(text)`.

- [ ] **Step 1: Write the failing tests** (`describe('texts kept as typed')`):
  - `setKeepCase(c, 'Uptake into Muscle', true, 'uptake Into muscle')` makes the box `uptake Into muscle`. `capitalizeChart(…, true, undefined, s)` leaves it so for `s` of `'title'` and `'sentence'`.
  - `setKeepCase(c, 'Uptake into Muscle', true)` makes it `uptake into muscle`.
  - An old entry `'acth'` leaves a box `ACTH` as it is.
  - An old entry `'cortisol'` turns an AI answer's `Cortisol` into `cortisol`.
  - `readKeepCase(['Uptake Into muscle', 'uptake into muscle', 3])` → `['Uptake Into muscle']`.
  - Renaming a kept box from `uptake Into muscle` to `uptake Into fat` (as typed, through `capitalizeChart` with `before`) keeps `uptake Into fat` exactly. `isKept` is true for it, and false for the old text.
  - `renameTerm` on a kept term keeps the new name as typed.
  - In mermaid.test: `fromMermaid(toMermaid(c)).chart.keepCase` equals `c.keepCase` for `['uptake Into muscle']`.
  - In writing.test: a kept text `uptake into muscle` gets no "Starts with a small letter" finding.
- [ ] **Step 2: Run** `npx vitest run src/model/capitals.test.ts src/mermaid/mermaid.test.ts src/model/writing.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above. `carryKeepCase` stores the new text itself as the kept form. The caps-hint callers pass `typed` (from `useCapsField`) as `form`. The toolbar's "Keep as typed" passes no form.
- [ ] **Step 4: Run** the three files, then `npx vitest run` and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: Commit** `Kept texts keep the form they were typed in`.

### Task 3: The setting, in the app

**Files:**
- Modify: `src/ui/stored.ts` (add `CASE_STORE = 'chartdesign.case'`)
- Modify: `src/App.tsx` (the history's finish reads the style; switching restyles; pass the style to Ask)
- Modify: `src/ui/useAsk.ts:129`, `src/ui/AskBox.tsx:281` (pass the style to `capitalizeChart`)
- Modify: `src/ui/CapsHint.tsx` (reads the style for `wasCapitalized`)
- Modify: `src/ui/StylePanel.tsx` (the switch), `src/styles.css`
- Modify: `e2e/sample.cjs` (default entry `'chartdesign.case': 'sentence'`), `e2e/typing.cjs` (new steps), and any other e2e expectation the Title Case default changes
- Test: `e2e/typing.cjs`

**Interfaces:**
- Consumes: Task 1 `capitalizeChart(…, style)` and `CaseStyle`; Task 2 `setKeepCase(…, form)`.
- Produces: `useCaseStyle(): [CaseStyle, (s: CaseStyle) => void]`, exported from `src/ui/stored.ts` (`'title'` when the stored value is empty).

How it is wired:
- `useChartHistory` gets a finish built once that calls `capitalizeChart(c, finished, before, styleRef.current)`. `styleRef` follows `useCaseStyle()`, so an opened chart is restyled on opening (D10). That works because the history's first state already goes through finish.
- Switching the style sets `styleRef.current` first, then runs one keyless `apply((c) => ({ ...c }))`, so the open chart is restyled as one Undo step.
- The Style tab's first section is "Capital letters", with two 44 px buttons, **Title Case** and **Sentence case** (`aria-pressed`), and the hint "For all your charts, on this device."
- `e2e/sample.cjs` seeds `'chartdesign.case': 'sentence'` unless the caller passes its own value, so the scripts about other things keep their texts. Scripts that start without the sample (the first visit in start.cjs, presets.cjs) run in Title Case: change their expected texts.

- [ ] **Step 1: Write the failing browser steps** in `e2e/typing.cjs`, starting from a blank chart with `'chartdesign.case'` unset:
  - Typing `uptake into muscle and fat` and leaving the item shows `Uptake into Muscle and Fat` in the list and on the chart.
  - The Style tab shows Capital letters with Title Case pressed, both buttons at least 44 px.
  - Tapping Sentence case shows `Uptake into muscle and fat`; one Undo shows `Uptake into Muscle and Fat` again.
  - After a reload the choice is still Sentence case, and a preset opened from the Start screen comes up in sentence case.
  - Typing `uptake Into muscle` in Title Case and tapping "Don't capitalize this" keeps `uptake Into muscle`, and it stays so after switching style.
  - In sentence case, typing `Insulin Receptor` and leaving the item shows `Insulin receptor` (D16).
  - A chart saved in sentence case (seeded with `'chartdesign.case'` unset) opens in Title Case (D10).
- [ ] **Step 2: Build, serve, and run** `node e2e/typing.cjs`. Expected: FAIL at the first new step.
- [ ] **Step 3: Implement** the wiring above.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p .`, rebuild, then all 11 scripts. Expected: all pass, once you have updated each expectation that the Title Case default changes. Record each update in the ledger.
- [ ] **Step 5: Commit** `Capital letters: Title Case by default, sentence case by a setting`.

### Task 4: One list of changes over every written text

**Files:**
- Modify: `src/model/writing.ts` (widen `TextWhere`, `textItems`, `textAt`, `setTextAt`; per-text skips in `checkChart`)
- Create: `src/model/checks.ts`
- Test: `src/model/writing.test.ts`, `src/model/checks.test.ts`

**Interfaces:**
- Consumes: `checkText`, `fixIssues`, `WritingIssue` (writing.ts); `mayNeedFormatting`, `isFormatOnly`, `FormatFix` (`src/ai/format.ts`); `renameTerm` (terms.ts); `MAX_FORMAT_TEXTS` (client.ts).
- Produces:
  - `TextWhere` gains:
    - `{ type: 'beside'; arrow: string; inner: { type: 'box' | 'arrow' | 'join'; id: string } }`: a text in the flow chart beside an arrow.
    - `{ type: 'term'; term: string }`
    - `{ type: 'other'; term: string; index: number }`
    - `{ type: 'meaning'; term: string }`
  - `textItems` lists them with the places "Beside an arrow", "Term", "Other name of “…”" and "Meaning of “…”". `setTextAt` for `term` is `renameTerm(chart, from, to)`.
  - `skipKey(issue: WritingIssue): string` = `${issue.ignore}\n${issue.item.text}`. `checkChart(chart, ignored)` leaves out an issue when `ignored` has its `ignore` (older entries) or its `skipKey`.
  - `notationSkipKey(text: string): string` = `notation\n${text}`.
  - In `src/model/checks.ts`:
    ```ts
    export interface Change {
      key: string;              // unique in one list
      source: 'writing' | 'notation';
      item: TextItem;           // where, and the text as it is
      to: string;               // the whole text as it will be
      mark: [number, number];   // the changed stretch, in `to`
      message: string;
      skip: string;             // what Skip stores
      issue?: WritingIssue;     // for source 'writing'
    }
    export type NotationAnswers = ReadonlyMap<string, string | null>; // text → corrected text, or null when it is right
    export function listChanges(chart: Chart, ignored: ReadonlySet<string>, notation: NotationAnswers): Change[];
    export function acceptChanges(chart: Chart, changes: Change[]): Chart;
    export function textsToAsk(chart: Chart, notation: NotationAnswers, ignored: ReadonlySet<string>): string[][]; // batches of at most MAX_FORMAT_TEXTS, each text once
    ```
  - `listChanges` gives one Change per writing issue, with `to` being the text with that one fix. It gives one Change per text whose notation answer is a string different from the text and passes `isFormatOnly`, and whose `notationSkipKey` is not ignored. The order is reading order (`textItems`), with writing changes before notation ones for the same text.
  - `acceptChanges` makes each change whose text is still `item.text`, through `fixIssues` for writing changes and `setTextAt` for notation ones. After the first change to a text, later ones for that text are left out. Everything happens in one returned chart.

- [ ] **Step 1: Write the failing tests:**
  - writing.test:
    - A misspelling (`glucagone`) in a box of the flow chart beside an arrow is found, with the place "Beside an arrow".
    - One in a term's meaning is found too, and one in an other name.
    - Fixing a term's name renames the term (its meaning moves with it).
    - With `ignored` holding `skipKey(issue)`, that issue is gone, and the same misspelling in another text is still found.
    - An old entry `spelling|glucagone` still hides it everywhere.
    - The style and the check agree (spec §1): for each of `Uptake into Muscle and Fat`, `Insulin Rises. The Liver Responds` and `pH Falls` in Title Case, and their sentence-case forms, `checkText` gives no `capital`, `sentence` or `case` finding.
  - checks.test:
    - `listChanges` with answers `{'H1 receptor' → 'H₁ receptor', 'Ca2+ influx' → null}` gives one notation change, with `to` `H₁ receptor` and the mark on `H₁`.
    - An answer that rewords (`'H1 receptor' → 'H1 blocker'`) gives none.
    - With `notationSkipKey('H1 receptor')` ignored, it gives none.
    - `acceptChanges` with that change sets the box to `H₁ receptor`.
    - Two writing changes in one text accepted together make the first and leave out the second (Review Focus 4).
    - A change whose text was edited since is left out, and the chart is returned unchanged.
    - `textsToAsk` gives each text that may need notation, has no answer, and is not skipped, once. With 130 such texts it gives batches of 60, 60 and 10 (Review Focus 5).
- [ ] **Step 2: Run** `npx vitest run src/model/writing.test.ts src/model/checks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the two files, then `npx vitest run` and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: Commit** `One list of changes over every written text`.

### Task 5: Notation answers on demand; nothing while typing

**Files:**
- Create: `src/ui/useNotation.ts`
- Delete: `src/ui/useFormatCheck.ts`, and in `src/ai/format.ts` the helpers that only it used (`TextSpot`, `spotKey`, `chartSpots`, `spotsToCheck`, `SpotFix`, `applyFormatFixes`, `caretAfterFix`) with their tests in `src/ai/format.test.ts`
- Modify: `src/App.tsx` (remove the as-you-type check, its toast and `baseline` calls)
- Modify: `src/ui/AISettings.tsx` (the switch's words)
- Modify: `e2e/prepare.cjs:325-400` (the notation steps)
- Test: `e2e/prepare.cjs`

**Interfaces:**
- Consumes: Task 4 `textsToAsk`, `NotationAnswers`; `checkFormatting` (client.ts).
- Produces:
  ```ts
  export function useNotation(o: { chart: Chart; apiKey: string; enabled: boolean; active: boolean; ignored: ReadonlySet<string> }):
    { answers: NotationAnswers; pending: boolean; error: string | null; noKey: boolean };
  ```
- While `active` and `enabled` with a key, the hook asks for `textsToAsk(...)`, one batch at a time. It asks again whenever the chart gains texts without an answer, for example after an Accept.
- Answers are kept in one module-level map for the visit, so the Save panel and Check the writing share them, and a text is never asked twice.
- `error` holds the request's message: key refused, credit out, offline, timeout.
- When the hook becomes inactive, an answer still on its way is kept but nothing new is asked.
- The AI settings switch reads **Check notation when saving**, with the hint: "When you save, texts with numbers, charges or Greek letter names are sent to OpenAI, and each correction is offered for you to accept." The stored key (`FORMAT_CHECK_STORE`) and its `'off'` value stay.

- [ ] **Step 1: Write the failing browser steps** in `e2e/prepare.cjs`, replacing the old as-you-type notation steps:
  - Typing `CO2` into an item and waiting 10 s sends no `text_formatting` request, and the item still reads `CO2`.
  - AI settings shows a checkbox named **Check notation when saving**, checked.
- [ ] **Step 2: Build, serve, and run** `node e2e/prepare.cjs`. Expected: FAIL (a request is sent, and the checkbox name differs).
- [ ] **Step 3: Implement** the changes above. `useNotation` is not mounted yet; Tasks 6 and 7 use it.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p .`, rebuild, and run prepare.cjs and ask.cjs. Expected: PASS.
- [ ] **Step 5: Commit** `The notation check waits for Save: nothing changes while typing`.

### Task 6: The panel at Save

**Files:**
- Create: `src/ui/ChangeList.tsx` (the rows, Accept, Skip, Accept all)
- Create: `src/ui/SaveCheck.tsx` (the dialog around it)
- Modify: `src/App.tsx` (`DownloadMenu` items with `action` open `SaveCheck` instead of saving)
- Modify: `src/styles.css`
- Create: `e2e/savecheck.cjs`; Modify: `package.json` (`"e2e:savecheck": "node e2e/savecheck.cjs"`)
- Test: `e2e/savecheck.cjs`

**Interfaces:**
- Consumes: Task 4 `listChanges`, `acceptChanges`, `Change`, `skipKey`, `notationSkipKey`; Task 5 `useNotation`; `useWritingIgnore` (`ignored`, `ignore`); `save(label, action)` and `autoName.ready()` (App.tsx).
- Produces:
  - `ChangeList({ chart, apply, notation, onSettings })`: `notation` is `useNotation`'s result. It renders:
    - the status line: "Checking notation…", the no-key line with an **AI settings** button that calls `onSettings`, or the error line "The notation check could not run: <error>";
    - **Accept all** (one `apply`), shown when there are two or more rows;
    - one row per `Change`: its place, the text as it is, the text as it will be with `mark` highlighted, **Accept** (one `apply(c => acceptChanges(c, [change]))`) and **Skip** (`ignore(change.skip)`);
    - "All good: nothing to change." when there are no rows and nothing is pending.
  - `SaveCheck({ label, format, chart, apply, apiKey, enabled, onSave, onClose, onSettings })`: a dialog (role dialog, aria-label `Before saving as ${format}`) with `ChangeList`, then **Back to editing** and **Save ${format}**. The format is the menu label's first word, e.g. "PNG", "Markdown". Escape, ✕ and a tap outside close it without saving.
  - In App: tapping a menu item that has `action` opens `SaveCheck` (the naming starts as today, when the menu opens). **Save <format>** calls the existing `save(label, action)` and closes the panel. Items with `open` (Mermaid code…) are unchanged.

- [ ] **Step 1: Write the failing script** `e2e/savecheck.cjs`. It mocks `https://api.openai.com/v1/responses` the way `e2e/ask.cjs` does: for `text_formatting`, it returns `H1 receptor` → `H₁ receptor` after a delay the test controls. It starts from the sample chart with boxes `H1 receptor`, `Ca2+ influx` and `glucagone release` added, a key, and the sentence style. Steps:
  1. Save → PNG opens "Before saving as PNG". It shows the glucagone row at once and "Checking notation…", and **Save PNG** is enabled.
  2. Once the answer arrives, the `H₁ receptor` row appears, and nothing is offered for `Ca2+ influx`.
  3. **Accept** on the H₁ row changes the box on the chart behind the panel and removes the row. One Undo, after closing, brings `H1 receptor` back.
  4. **Skip** on the glucagone row removes it. Saving again does not offer it, and ⋯ → Check the writing → "Check ignored again" offers it again.
  5. **Accept all** makes every remaining change in one Undo step.
  6. **Save PNG** downloads a `.png` and closes the panel.
  7. **Back to editing** closes it with no download.
  8. With nothing to change, the panel says "All good: nothing to change." and Save PNG downloads.
  9. Without a key, the writing rows show with the line "The notation check needs an OpenAI key", and its **AI settings** button opens AI settings.
  10. With the mock answering 500, the panel says the notation check could not run, and Save PNG still downloads.
  10b. With AI settings → Check notation when saving switched off, no `text_formatting` request is sent and there is no "Checking notation…" line.
  11. Save → Mermaid code… opens the code window and no panel.
  12. Accept, Skip, Accept all, Back to editing and Save PNG are each at least 44 px.
- [ ] **Step 2: Build, serve, and run** `node e2e/savecheck.cjs`. Expected: FAIL at step 1.
- [ ] **Step 3: Implement** the components and the App change.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p .`, rebuild, then savecheck.cjs and the scripts that save (smoke, ipad, list). Expected: PASS, after updating the steps that saved straight from the menu so they go through the panel. Record each update in the ledger.
- [ ] **Step 5: Commit** `The check at Save: each change to accept or skip, then Save or Back to editing`.

### Task 7: ⋯ → Check the writing uses the same list

**Files:**
- Modify: `src/ui/WritingPanel.tsx` (its list becomes `ChangeList`; it keeps its heading, its hint, reworded to say notation is checked too with a key, and "Check ignored again")
- Modify: `src/App.tsx:676` (pass what `ChangeList` and `useNotation` need; `active` while the writing view is open)
- Modify: `e2e/smoke.cjs:221-230`, `e2e/ipad.cjs:198`, `e2e/list.cjs:334` (Fix → Accept, Ignore → Skip, Fix all → Accept all)
- Test: `e2e/smoke.cjs`, `e2e/savecheck.cjs` (a step: the H₁ row is offered in ⋯ → Check the writing too, without a second request)

**Interfaces:**
- Consumes: Task 6 `ChangeList`; Task 5 `useNotation`.
- Produces: nothing new. The ⋯ badge count stays `checkChart(chart, ignored).length` (spec §3).

- [ ] **Step 1: Write the failing steps.** In smoke.cjs:
  - **Accept** on the `“hypothalamus”` row fixes it.
  - **Skip** on the chemical-formula row hides it.
  - **Accept all** exists.

  In savecheck.cjs:
  - ⋯ → Check the writing lists the `H₁ receptor` row, and the request count stays the same.
- [ ] **Step 2: Build, serve, and run** smoke.cjs and savecheck.cjs. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p .`, rebuild, then smoke, ipad, list and savecheck. Expected: PASS.
- [ ] **Step 5: Commit** `Check the writing offers the same changes as Save, notation included`.

### Task 8: Ship

**Files:**
- Modify: `README.md` (capital letters and the setting; the check at Save; Check the writing; the AI settings switch; `e2e:savecheck` in the test list)
- Modify: `design/2026-12-08-title-case-and-save-check-design.md` (status: shipped)
- Build: `docs/` via `npm run build:pages`

- [ ] **Step 1: Run everything:** `npx tsc --noEmit -p .`, `npx vitest run`, a fresh build, and all 12 browser scripts (start, presets, picture, smoke, ipad, list, typing, chart, beside, prepare, ask, savecheck). Expected: all pass.
- [ ] **Step 2: Update** the README and the design status. Commit `README: Title Case and the check at Save`.
- [ ] **Step 3: Build Pages** with `npm run build:pages`, commit `docs/` (`Build the Pages site: Title Case and the check at Save`), and push with retries.
- [ ] **Step 4: Wait** until `https://eliasdally2.github.io/ChartDesign/` serves the new `index-*.js` named in `docs/index.html`. Then run all 12 scripts against it with `APP_URL=https://eliasdally2.github.io/ChartDesign/`. Expected: all pass.
- [ ] **Step 5: Final review** of the whole branch range for this plan, as the executing skill says. Then one fix pass, then push and rerun live.

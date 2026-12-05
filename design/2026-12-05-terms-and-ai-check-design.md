# Terms, panels in step, and a checked AI answer — design

Requested on 2026-12-05 by the user (medical revision flowcharts, iPad Safari, the hosted app).

## Why

The same thing written two ways becomes two boxes. "ACTH" and "adrenocorticotropic hormone", or "Cortisol" and "cortisol release", are two boxes today, because a box is matched to another only when the words are the same (ignoring capitals and spaces). It happens most when the AI adds a paragraph to a chart: it never sees the boxes already there. The user wants:

1. **One wording per thing**, from the AI and when typing, so the same thing is always one box.
2. **Every panel in step** with what is typed anywhere. The list of terms (today's Text list) fills itself from the boxes as they are typed. The AI adds terms too, with what each stands for (ACTH: adrenocorticotropic hormone).
3. **An AI that first understands the paragraph**, then writes out the progression of steps, then builds the chart, and checks it is right before it is drawn.

## Goals

- A **term list** that is always the set of words in the chart: every box, arrow label, joined-line label and label box, plus terms typed in the list that are not used yet. Each term can carry a **meaning** ("stands for") and **other names**.
- **Lines follow the chart.** An edit in Build, on the chart, in Categories, Writing or Mermaid shows up in Lines without a notice or a button.
- **Typing suggests terms.** Box texts and labels in Build and Lines suggest terms from the list while typing. A box text that looks like an existing term under another wording gets a hint, "Same as Cortisol?", with a one-tap fix.
- **Renaming a term** in the list renames it everywhere it is used.
- **The AI reads in stages**: summary → terms (with meanings and other names) → progression of steps → boxes and arrows built from those terms only. It is given the chart's current terms (with meanings and other names) and must reuse them word for word for the same things.
- **A second AI request checks the draft** against the paragraph: every arrow, its ⊕/⊖ sign, its label, and every box. It fixes slips in the chart it returns. It also writes **medical notes** where the paragraph itself looks wrong or incomplete; these never change the chart on their own (option B, chosen by the user).
- The AI result shows the summary, the progression, what the check fixed, and the notes, each note with **Apply** (when it proposes a change) and **Dismiss**.

## Non-goals

- No dictionary model where boxes point at term ids (option B of the panel question, turned down by the user). A box keeps its own text; terms are worked out from the texts.
- Meanings are not drawn on the chart or in exports.
- No server; the key stays in the browser and requests go straight to OpenAI.

## Anti-goals (a failure even if it works)

- The AI changing the chart from its medical notes without the user tapping Apply.
- Typing in Lines being overwritten while the user types there.
- Typing in Build becoming sluggish on an iPad because Lines are rewritten on every keystroke.
- Two boxes being merged by themselves while the user is still typing a name (a box passes through "C", "Co", … on its way to "Cortisol").
- Old charts and files that no longer open, or open different.

## Constraints

- iPad Safari, touch only: no hover-only controls; suggestions must be tappable and must not hide the on-screen keyboard's text.
- OpenAI Responses API from the browser (`openai` SDK), model `gpt-6.2-sol`, medium reasoning, strict JSON schema (every property required, `additionalProperties: false`), streamed, `store: false`. A wrong key or no credit shows as a connection error in the browser (no CORS header on OpenAI's errors).
- Charts are saved as Mermaid with `%% cd:` lines. New data goes in a new optional `%% cd:` line; files without it open as before.
- Same text = same box everywhere (capitals and runs of spaces ignored), as Lines and the AI already do.
- Unit tests (vitest), and the e2e tests in `e2e/` with the OpenAI API played by the test; the AI tab's "Check the AI's answers" and `npm run test:ai` keep working.

## Approaches

**Panels and terms**

- **A. The term list follows the boxes** (chosen). Terms are worked out live from the chart's texts, plus extra terms typed in the list. Meanings and other names are stored beside them, keyed by the term. Lines are rewritten from the chart when it changes elsewhere. File format unchanged apart from one new optional `%% cd:` line.
- **B. Terms as a dictionary.** Boxes point at term entries. Turned down: it changes how charts and Mermaid files are stored, every panel would be rebuilt around picking terms, and it is slow to type with on an iPad.

**The AI's check**

- **One request with a self-check section.** Cheaper and faster, but a model reviewing its own answer in the same pass catches less.
- **Two requests: draft, then check** (chosen, with option B: medical notes). About twice the cost: roughly 5–6 US cents a chart at $2 / $10 per million tokens.

## What the user decided

- Option **B** for the check: hold the chart to the paragraph and fix slips, and add medical notes for the user to apply or dismiss.
- Approach **A** for panels and terms.

## The design

### Terms

- `Chart.terms?: Record<string, { meaning?: string; other?: string[] }>`, keyed by the term's lower-case, space-collapsed text (`boxKey`). Saved as `%% cd:terms` in the Mermaid file.
- `Chart.textList` stays: it holds the terms typed in the list that the chart does not use yet. Old files' text lists keep working as extra terms.
- The **term list** = every text used in the chart (box texts, arrow labels, joined-line labels, label boxes) ∪ the text list's items ∪ the terms in `Chart.terms`, without repeats (same key), each with its meaning and other names if any, and whether it is used.
- A term with a meaning or other names **stays in the list when nothing uses it any more** (its box deleted or retyped), shown as not used, until the user deletes it there. *(My call: the list is the user's glossary; nothing in it is hidden.)* Terms in an AI answer that the applied chart does not use are not added.
- **Make chart** and **New** keep the terms (`Chart.terms` and the text list), as New already keeps the text list, so a glossary made first is used from the first AI run.
- **Renaming** a term in the list changes every box text and label with that key, and moves its meaning to the new key. Renaming it to an existing term joins the two (their boxes become one box, as in Lines).
- Meanings and other names typed by the user are kept; the AI only fills them in where empty.
- The tab **Text list** becomes **Terms** and moves into the main tab row. Writing moves under More, so the tab row still fits an iPad mini in portrait. *(My call: the Terms list is now central, the writing check occasional.)*

### Suggestions and near matches

- While a box text or label is being typed (Build, the chart's inline editor, Lines), a strip of matching terms shows under the field; tapping one puts it in. In Lines the match is for the box being typed at the cursor.
- While a box text or label is being typed, if the typed text **looks like** a different term already in the list, a hint offers that term. The typed text is the suspect; the hint is for the field being typed only, not a standing mark on every box. "Looks like" means any of these:
  - it equals a term's meaning or one of its other names;
  - it differs only in capitals, punctuation, hyphens or a plural s;
  - it is a likely typo of a term of six letters or more (one or two letters off).
- *(My call: no hint for one name inside another, like "Blood glucose" in "High blood glucose", and none where the two differ in a number, a Roman numeral or a Greek letter, like Angiotensin I / II, H1 / H2, IL-1 / IL-6: those are different things.)*
- The hint's button only puts the term's text in the field being typed. It never joins boxes; in Lines the same text already is one box, and in Build the two boxes are then marked as below.
- Two boxes with the same text (possible in Build) are one box in Lines. Build marks them, and Lines says "‘X’ is in 2 boxes; in Lines they are one" with **Join them**.

### Lines in step

- When the chart is changed anywhere but Lines, the Lines show the chart rewritten as lines (today's "Rewrite the lines from the chart", done automatically). The notice and its two buttons go.
- Lines typed by the user stay as typed as long as nothing else changes the chart.
- Rewriting may be deferred until the Lines are shown or used (or done after a pause), so typing in Build stays smooth. Builder's choice, within the anti-goals above.

### The AI

Request 1, the **draft**. Instructions as today, plus the stages and the term rules. Input: the paragraph, and the whole term list with meanings and other names ("existing terms: reuse these exact words for these things"), for Make chart and Add to chart alike, and on a blank chart too. Answer, in this order:

- `summary`: 2–3 sentences on what the paragraph says.
- `terms`: `{ term, stands_for, other_names[] }` for every box and every label that names a thing.
- `progression`: the steps in order, short sentences.
- `title`
- `boxes`: `{ id, text }`, each text exactly a term.
- `connections`: as today.

Request 2, the **check**. Input: the paragraph, the existing terms, the draft. Answer:

- `fixes`: what was wrong in the draft and how it was put right (plain sentences).
- The corrected `title`, `terms`, `boxes`, `connections`, in the same shape as the draft.
- `notes`: medical notes, each with
  - `text`: what looks wrong or missing in the paragraph, and why;
  - `kind`: wrong, missing or unclear;
  - `change`: connections to add and connections to remove, by term text. It may be empty.

**The app**:
- checks the corrected answer as today (`checkExtraction`: unknown ids, repeats, self-links);
- maps any box text that matches an existing term's meaning or other name to that term, and lists each such match in the result ("Used your term ACTH for “adrenocorticotropic hormone”"), so a wrong other name is seen and can be corrected in Terms; *(my call: other names filled in by the AI count too, as they are shown and editable in Terms)*
- merges the terms' meanings into `Chart.terms` (only where empty);
- applies the answer through Lines, as today (Make chart / Add to chart, Undo).

Progress reads "Reading the paragraph…", "Writing the chart…", then "Checking it against your paragraph…". Stop works at any stage. If the check request fails, the draft is not applied: the error says so, with Try again. *(My call: an unchecked chart is what option B rules out.)*

The **result** shows:
- the summary;
- the progression (numbered);
- the connections, as today;
- "Fixed by the check: …";
- the notes, each with Apply (makes its change through Lines; Undo undoes it) and Dismiss.

The meta line shows the model, time and total cost of both requests.

### Tests

- Unit: the term list from a chart; rename and join; near-match rules; the Lines staying in step after Build edits; the new schema is strict-valid; both requests' bodies and how their answers are read (existing terms sent; meanings merged; a check that fixes a sign; notes not applied until Apply).
- Fixtures and saved answers move to the new answer shape. A new fixture gives existing terms (ACTH = adrenocorticotropic hormone) with a paragraph that says "adrenocorticotropic hormone": the answer must use the box "ACTH".
- e2e: the Terms tab fills as boxes are typed in Build; a suggestion tapped in Lines; a near-match hint used; Lines follow a Build edit without a notice; the AI result shows summary, progression, fixes and a note, and Apply changes the chart while Dismiss does not.

## Left to the builder

- Exact prompt wording, schema descriptions and the token limits per request.
- How the suggestion strip looks and how many terms it shows.
- When the Lines rewrite runs (see above), and the exact typo-distance rule.
- How the Terms tab lays out a term's meaning and other names (inline fields or an expandable row), and bulk paste of terms.
- Whether the Writing check also checks meanings.

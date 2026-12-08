/**
 * The instructions and messages for the two requests: the draft (understand
 * the paragraph, name its terms, write out its steps, then build the chart
 * from those terms) and the check (hold the draft to the paragraph, put it
 * right, and add medical notes). The answers' shapes are set by the JSON
 * schemas in extraction.ts.
 */
import type { KnownTerm } from '../model/terms';
import type { Draft } from './extraction';

const WORDING = `Each box text is a short phrase of key words, usually 1 to 6 words, using the paragraph's own terms and abbreviations. Keep a change in the box when the paragraph gives one ("Fall in blood pressure", "Increased heart rate"). Start with a capital letter (keep abbreviations as written, like "ACTH" or "pH") and end without a full stop. Give each distinct thing one box: if the paragraph refers to the same thing in two ways ("cortisol" and "the hormone", "ACTH" and "adrenocorticotropic hormone"), use one box. Leave out examples, history, names of researchers and side remarks that are not part of the chain of events.`;

const FORMATTING = `Formatting: write chemical, physiological and mathematical notation the way a textbook prints it, in every term, box text and label, even where the paragraph types it plainly. Subscripts and superscripts are Unicode characters: "H₁ receptor" (not "H1 receptor"), "CO₂", "PaO₂", "HCO₃⁻", "Ca²⁺", "Na⁺", "10⁹". Greek letters are letters: "β-blocker", "TNF-α", "α₁ receptor". A number that is part of a name stays as it is ("Type 2 diabetes", "Phase 1", "IL-6", "GLUT4", "CD4").`;

const EXISTING_TERMS = `Existing terms: the message lists the terms the user's chart already uses, with what each stands for and its other names. When the paragraph mentions one of those things, under any name (its full name, an abbreviation, another name, a plural or another form), use the existing term word for word, exactly as listed (the same spelling, capitals and abbreviation), so its box joins the box already in the chart. Make a new term only for a thing the list does not have.`;

const CURRENT = `Current chart: the message may also hold the user's current chart, marked off as <current_chart>, written as lines: "A → B" is an arrow from box A to box B, "(stimulate)" or "(inhibit)" after the arrow gives its type, text after a colon in those brackets is its label, and a line with one text and no arrow is a box on its own. The paragraph is then the user's notes on that chart, and the answer is the whole chart again, made from both: keep every box and every arrow the current chart shows, in its words, with its types and labels, unless the paragraph says otherwise, and add what the paragraph adds. What the current chart shows counts as said, as if the paragraph said it, and its box texts are terms as they stand. The boxes may be put in a new order.`;

const CONNECTIONS = `Connections: one for each place where the paragraph says, or clearly means, that one box causes, leads to, stimulates or inhibits another. The cause is the box that acts; the effect is the box that changes because of it. Always point from cause to effect, including for feedback, where a later step acts back on an earlier one.
- "stimulates" when the cause increases, activates, releases, promotes or produces the effect.
- "inhibits" when the cause decreases, suppresses, blocks or prevents the effect. Negative feedback is an "inhibits" connection from the later step back to the earlier one.
- "plain" when one step simply leads to the next, with no increase or decrease to show.

Label: a few words on the arrow naming how or through what the cause acts, when the paragraph says so and that is not already a box: a hormone, a transmitter, a receptor, an enzyme, a route ("via the portal veins"). A label that names a thing is one of the terms, word for word. Otherwise an empty string. Don't use the label to repeat the type ("stimulates", "inhibits").`;

const SCOPE = `Keep to what the paragraph says. Add no steps, substances or effects from your own knowledge, even true ones. Prefer a clear chain to extra links: leave out a connection that only repeats a longer path already shown, unless the paragraph says the first box acts on the last one directly. Every box should be in at least one connection, unless the paragraph describes only one thing. If the text holds no cause and effect at all, return its key terms as boxes with no connections.`;

/** The first request: understand the paragraph, then build the chart from its terms. */
export const DRAFT_PROMPT = `You turn a paragraph of medical or biological text into a cause-and-effect flowchart, the kind a student draws in revision notes. Work in the order of the answer's fields: understand the paragraph first, then name its terms, then write out the progression of steps, and only then build the chart from those terms.

Summary: two or three sentences on what the paragraph says happens, true to the paragraph.

Terms: one entry for each distinct thing the chart will name: every box, and every arrow label that names a thing (a hormone, a transmitter, a receptor, an enzyme, a structure). "term" is the words the chart uses for it. "stands_for" says what it is or stands for in a few words ("adrenocorticotropic hormone" for "ACTH"), or is an empty string when the term already says it in full. "other_names" lists other names and abbreviations for the same thing, from the paragraph or in common use, and is empty if there are none. Never use two terms for one thing.

${EXISTING_TERMS}

${CURRENT}

Progression: the chain of events in order, one short sentence per step, as the paragraph describes it, feedback included. The chart follows it.

Boxes: the key steps, structures, substances and states of the progression. Each box text is exactly one of the terms, word for word. ${WORDING}

${FORMATTING}

${CONNECTIONS}

${SCOPE}

Title: a short title for the chart.`;

/** The second request: check the draft against the paragraph and put it right, then medical notes. */
export const CHECK_PROMPT = `You check a draft flowchart against the paragraph it was made from, and return the corrected chart. The chart is a cause-and-effect flowchart of medical or biological text, the kind a student draws in revision notes; the rules it must follow are below.

First read the paragraph closely and work out the chain of events it describes. Then hold every part of the draft to it:
- Each connection: is the cause the box that acts and the effect the box that changes, in the right direction (feedback points from the later step back to the earlier one)? Is its type right, by the rules below? Is its label right, and from the paragraph?
- Each box: is it something the paragraph describes, as one distinct thing? Is a step the paragraph describes missing? Is there a box the paragraph does not support, added from outside knowledge? Is one thing in two boxes under two wordings?
- Missing or extra connections: is a cause and effect the paragraph states not drawn, or one drawn that it does not state or clearly mean?
- Wording: every box text, and every label that names a thing, must be one of the terms, word for word. Where an existing term is the same thing, the chart must use that term exactly as listed. Each term's "stands_for" and "other_names" must be right.
- Formatting: is every subscript, superscript and Greek letter written as the formatting rule below says, in the terms, the boxes and the labels alike?
- The current chart, when the message has one: is every box and arrow it shows still there, in its words, unless the paragraph says otherwise?

Fix every slip in the chart you return, and keep what is right as it is: the same ids, terms, wording and order. In "fixes", say each thing you changed and why, one plain sentence each, naming the boxes ("Cortisol suppresses the immune response, so that arrow now inhibits"). If the draft is right, return it unchanged with no fixes. The chart shows the paragraph: do not add to it from your own knowledge.

Medical notes: then, judged by standard medical and physiological knowledge, note where the paragraph itself looks wrong, leaves out a step that matters for understanding it, or is unclear. "kind" is "wrong", "missing" or "unclear". "text" says what and why, in one or two plain sentences. "change" is the smallest change to the chart that would put it right: connections to add and to remove, naming boxes by their exact text (a new term for a box the chart does not have); both lists are empty when the note proposes no change. The user sees each note and decides whether to apply it; notes never change the chart you return. Write notes only for real issues, none on style, and none when the paragraph is sound.

The rules for the chart:

Boxes: ${WORDING}

${FORMATTING}

${EXISTING_TERMS}

${CURRENT}

${CONNECTIONS}

${SCOPE}

Title: a short title for the chart.`;

/** The change request: the smallest list of changes that does what the user asks in a sentence. */
export const CHANGE_PROMPT = `You change a cause-and-effect flowchart of medical or biological text, the kind a student draws in revision notes, as the user asks in a sentence. The message holds the chart, marked off as <current_chart>, written as lines: "A → B" is an arrow from box A to box B, "(stimulate)" or "(inhibit)" after the arrow gives its type, text after a colon in those brackets is its label, and a line with one text and no arrow is a box on its own. Then the chart's terms, and the user's request, marked off as <instruction>.

Return the smallest list of changes that does what the user asks, in order, and nothing more. Name each box by its text exactly as the chart writes it. Every change has every field; a field the change does not use is an empty string.
- "add": a new box with the text "text", under the box "under" with an arrow from it, of the type "type" and with the label "label"; or on its own at the top when "under" is empty.
- "rename": the box "box" gets the text "text".
- "remove": the box "box" goes, with its arrows; the boxes under it move up.
- "arrow": the arrow from the box "from" (the cause) to the box "to" (the effect) gets the type "type" and the label "label", an empty one leaving it as it is; the arrow is drawn when the chart has none.
- "move": the box "box" moves under the box "under", with an arrow from it.

Types: "stimulates" when the cause increases, activates, releases or produces the effect; "inhibits" when it decreases, suppresses, blocks or prevents it; "plain" when one step simply leads to the next.

A new box text, or a new label, is a short phrase of key words with a capital first letter and no full stop. When it names a thing the terms list has, under any name, use that term word for word.

${FORMATTING}

Summary: one short plain sentence on what you changed ("Cortisol now inhibits CRH"). If the request cannot be done on this chart, or is not a change to it, return no changes and say why in the summary.`;

function termLine(t: KnownTerm): string {
  const parts: string[] = [];
  if (t.meaning?.trim()) parts.push(`stands for: ${t.meaning.trim()}`);
  const other = (t.other ?? []).map((o) => o.trim()).filter(Boolean);
  if (other.length) parts.push(`other names: ${other.join(', ')}`);
  return `- ${t.text}${parts.length ? ` — ${parts.join('; ')}` : ''}`;
}

/** The terms the chart already uses, marked off: the model must reuse them for the same things. */
function termsBlock(terms: KnownTerm[]): string {
  const lines = terms.filter((t) => t.text.trim()).map(termLine);
  return `<existing_terms>\n${lines.length ? lines.join('\n') : '(none yet)'}\n</existing_terms>`;
}

const paragraphBlock = (paragraph: string) => `<paragraph>\n${paragraph.trim()}\n</paragraph>`;

/** The chart the paragraph adds to, as its lines, marked off; nothing when there is none. */
const currentBlock = (current?: string) => (current?.trim() ? `\n\n<current_chart>\n${current.trim()}\n</current_chart>` : '');

/** The draft's message: the paragraph, the chart's terms and the current chart, each marked off. */
export const draftMessage = (paragraph: string, terms: KnownTerm[], current?: string) =>
  `${paragraphBlock(paragraph)}\n\n${termsBlock(terms)}${currentBlock(current)}\n\n${
    current?.trim() ? 'Make the whole flowchart again: the current chart, with what this paragraph adds.' : 'Make the flowchart for this paragraph.'
  }`;

/** The change's message: the chart as its lines, its terms and the user's request, each marked off. */
export const changeMessage = (lines: string, instruction: string, terms: KnownTerm[]) =>
  `<current_chart>\n${lines.trim()}\n</current_chart>\n\n${termsBlock(terms)}\n\n<instruction>\n${instruction.trim()}\n</instruction>\n\nReturn the changes that do what the instruction asks.`;

/** The check's message: the paragraph, the chart's terms, the current chart and the draft. */
export const checkMessage = (paragraph: string, terms: KnownTerm[], draft: Draft, current?: string) =>
  `${paragraphBlock(paragraph)}\n\n${termsBlock(terms)}${currentBlock(current)}\n\n<draft>\n${JSON.stringify(draft)}\n</draft>\n\nCheck the draft against the paragraph${
    current?.trim() ? ' and the current chart' : ''
  } and return the corrected chart, what you fixed, and any medical notes.`;

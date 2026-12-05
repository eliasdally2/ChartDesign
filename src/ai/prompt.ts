/** The instructions sent with every paragraph. The answer's shape is set by the JSON schema in extraction.ts. */
export const SYSTEM_PROMPT = `You turn a paragraph of medical or biological text into a cause-and-effect flowchart, the kind a student draws in revision notes.

Boxes: the key steps, structures, substances and states the paragraph describes. Each box is a short phrase of key words, usually 1 to 6 words, using the paragraph's own terms and abbreviations. Keep a change in the box when the paragraph gives one ("Fall in blood pressure", "Increased heart rate"). Start with a capital letter (keep abbreviations as written, like "ACTH" or "pH") and end without a full stop. Give each distinct thing one box: if the paragraph refers to the same thing in two ways ("cortisol" and "the hormone"), use one box. Leave out examples, history, names of researchers and side remarks that are not part of the chain of events.

Connections: one for each place where the paragraph says, or clearly means, that one box causes, leads to, stimulates or inhibits another. The cause is the box that acts; the effect is the box that changes because of it. Always point from cause to effect, including for feedback, where a later step acts back on an earlier one.
- "stimulates" when the cause increases, activates, releases, promotes or produces the effect.
- "inhibits" when the cause decreases, suppresses, blocks or prevents the effect. Negative feedback is an "inhibits" connection from the later step back to the earlier one.
- "plain" when one step simply leads to the next, with no increase or decrease to show.

Label: a few words on the arrow naming how or through what the cause acts, when the paragraph says so and that is not already a box: a hormone, a transmitter, a receptor, an enzyme, a route ("via the portal veins"). Otherwise an empty string. Don't use the label to repeat the type ("stimulates", "inhibits").

Keep to what the paragraph says. Add no steps, substances or effects from your own knowledge, even true ones. Prefer a clear chain to extra links: leave out a connection that only repeats a longer path already shown, unless the paragraph says the first box acts on the last one directly. Every box should be in at least one connection, unless the paragraph describes only one thing. If the text holds no cause and effect at all, return its key terms as boxes with no connections.

Title: a short title for the chart.`;

/** The user turn: the paragraph, marked off from the instruction. */
export const userMessage = (paragraph: string) =>
  `<paragraph>\n${paragraph.trim()}\n</paragraph>\n\nMake the flowchart for this paragraph.`;

/**
 * Answers in the shape the model returns, for the fixture paragraphs: a good
 * chart for each, the draft around it (what the paragraph says, its terms and
 * steps) and the check's answer, and a poor chart that the scoring must catch.
 * The unit tests use them, and the end-to-end test serves them in place of the
 * API.
 */
import type { CheckAnswer, Draft, ExtractedTerm, Extraction, MedicalNote } from './extraction';

export const GOOD_ANSWERS: Record<string, Extraction> = {
  hpa: {
    title: 'Stress and cortisol',
    boxes: [
      { id: 'b1', text: 'Stress' },
      { id: 'b2', text: 'Hypothalamus' },
      { id: 'b3', text: 'Anterior pituitary' },
      { id: 'b4', text: 'Adrenal cortex' },
      { id: 'b5', text: 'Cortisol' },
      { id: 'b6', text: 'Blood glucose' },
      { id: 'b7', text: 'Immune response' },
    ],
    connections: [
      { cause: 'b1', effect: 'b2', type: 'stimulates', label: '' },
      { cause: 'b2', effect: 'b3', type: 'stimulates', label: 'CRH' },
      { cause: 'b3', effect: 'b4', type: 'stimulates', label: 'ACTH' },
      { cause: 'b4', effect: 'b5', type: 'stimulates', label: '' },
      { cause: 'b5', effect: 'b6', type: 'stimulates', label: '' },
      { cause: 'b5', effect: 'b7', type: 'inhibits', label: '' },
      { cause: 'b5', effect: 'b2', type: 'inhibits', label: 'negative feedback' },
      { cause: 'b5', effect: 'b3', type: 'inhibits', label: 'negative feedback' },
    ],
  },
  raas: {
    title: 'Renin–angiotensin–aldosterone system',
    boxes: [
      { id: 'b1', text: 'Fall in blood pressure' },
      { id: 'b2', text: 'Renin' },
      { id: 'b3', text: 'Angiotensin I' },
      { id: 'b4', text: 'Angiotensin II' },
      { id: 'b5', text: 'Vasoconstriction' },
      { id: 'b6', text: 'Adrenal cortex' },
      { id: 'b7', text: 'Aldosterone' },
      { id: 'b8', text: 'Sodium and water reabsorption' },
      { id: 'b9', text: 'Blood volume' },
      { id: 'b10', text: 'Blood pressure' },
    ],
    connections: [
      { cause: 'b1', effect: 'b2', type: 'stimulates', label: 'detected by the kidneys' },
      { cause: 'b2', effect: 'b3', type: 'plain', label: 'converts angiotensinogen' },
      { cause: 'b3', effect: 'b4', type: 'plain', label: 'ACE in the lungs' },
      { cause: 'b4', effect: 'b5', type: 'stimulates', label: '' },
      { cause: 'b4', effect: 'b6', type: 'stimulates', label: '' },
      { cause: 'b6', effect: 'b7', type: 'stimulates', label: '' },
      { cause: 'b7', effect: 'b8', type: 'stimulates', label: '' },
      { cause: 'b8', effect: 'b9', type: 'stimulates', label: '' },
      { cause: 'b5', effect: 'b10', type: 'stimulates', label: '' },
      { cause: 'b9', effect: 'b10', type: 'stimulates', label: '' },
    ],
  },
  insulin: {
    title: 'Insulin after a meal',
    boxes: [
      { id: 'b1', text: 'Rising blood glucose' },
      { id: 'b2', text: 'Pancreatic beta cells' },
      { id: 'b3', text: 'Insulin' },
      { id: 'b4', text: 'Glucose uptake into muscle and fat' },
      { id: 'b5', text: 'Gluconeogenesis in the liver' },
      { id: 'b6', text: 'Blood glucose falls' },
    ],
    connections: [
      { cause: 'b1', effect: 'b2', type: 'stimulates', label: '' },
      { cause: 'b2', effect: 'b3', type: 'stimulates', label: '' },
      { cause: 'b3', effect: 'b4', type: 'stimulates', label: 'GLUT4 to the cell surface' },
      { cause: 'b3', effect: 'b5', type: 'inhibits', label: '' },
      { cause: 'b4', effect: 'b6', type: 'plain', label: '' },
      { cause: 'b5', effect: 'b6', type: 'inhibits', label: '' },
    ],
  },
  histamine: {
    title: 'Histamine in inflammation',
    boxes: [
      { id: 'b1', text: 'Tissue damage' },
      { id: 'b2', text: 'Mast cells' },
      { id: 'b3', text: 'Histamine' },
      { id: 'b4', text: 'Arteriole dilation' },
      { id: 'b5', text: 'Capillary permeability' },
      { id: 'b6', text: 'Fluid leaks into tissue' },
      { id: 'b7', text: 'Swelling' },
      { id: 'b8', text: 'Antihistamines' },
    ],
    connections: [
      { cause: 'b1', effect: 'b2', type: 'stimulates', label: '' },
      { cause: 'b2', effect: 'b3', type: 'stimulates', label: 'release' },
      { cause: 'b3', effect: 'b4', type: 'stimulates', label: '' },
      { cause: 'b3', effect: 'b5', type: 'stimulates', label: '' },
      { cause: 'b5', effect: 'b6', type: 'plain', label: '' },
      { cause: 'b6', effect: 'b7', type: 'plain', label: '' },
      { cause: 'b8', effect: 'b4', type: 'inhibits', label: 'block H1 receptors' },
      { cause: 'b8', effect: 'b5', type: 'inhibits', label: 'block H1 receptors' },
    ],
  },
  terms: {
    title: 'ACTH and cortisol',
    boxes: [
      { id: 'b1', text: 'Anterior pituitary' },
      { id: 'b2', text: 'ACTH' },
      { id: 'b3', text: 'Adrenal cortex' },
      { id: 'b4', text: 'Cortisol' },
    ],
    connections: [
      { cause: 'b1', effect: 'b2', type: 'stimulates', label: '' },
      { cause: 'b2', effect: 'b3', type: 'stimulates', label: '' },
      { cause: 'b3', effect: 'b4', type: 'stimulates', label: '' },
      { cause: 'b4', effect: 'b1', type: 'inhibits', label: 'negative feedback' },
    ],
  },
};

/** Meanings and other names, by term: [stands for, other names]. */
type Info = Record<string, [string, string[]?]>;

/** The answer's terms: every box, then labels that name a thing, with what each stands for. */
function termsOf(ex: Extraction, info: Info): ExtractedTerm[] {
  const texts = [...ex.boxes.map((b) => b.text), ...ex.connections.map((c) => c.label).filter((l) => l in info)];
  return [...new Set(texts)].map((term) => ({ term, stands_for: info[term]?.[0] ?? '', other_names: info[term]?.[1] ?? [] }));
}

const draft = (id: string, summary: string, progression: string[], info: Info = {}): Draft => ({
  summary,
  terms: termsOf(GOOD_ANSWERS[id], info),
  progression,
  ...GOOD_ANSWERS[id],
});

/** The draft for each paragraph: what it says, its terms and its steps, then the chart. */
export const DRAFTS: Record<string, Draft> = {
  hpa: draft(
    'hpa',
    'Stress sets off the hypothalamic–pituitary–adrenal axis: the hypothalamus releases CRH, the anterior pituitary ACTH and the adrenal cortex cortisol. Cortisol raises blood glucose and suppresses the immune response, and high cortisol inhibits the hypothalamus and the anterior pituitary in a negative feedback loop.',
    [
      'Stress activates the hypothalamus.',
      'The hypothalamus releases CRH, which stimulates the anterior pituitary.',
      'The anterior pituitary secretes ACTH, which acts on the adrenal cortex.',
      'The adrenal cortex releases cortisol.',
      'Cortisol raises blood glucose and suppresses the immune response.',
      'High cortisol inhibits the hypothalamus and the anterior pituitary (negative feedback).',
    ],
    {
      'Anterior pituitary': ['the front lobe of the pituitary gland', ['adenohypophysis']],
      Cortisol: ['the main glucocorticoid stress hormone', ['hydrocortisone']],
      CRH: ['corticotropin-releasing hormone'],
      ACTH: ['adrenocorticotropic hormone', ['corticotropin']],
    },
  ),
  raas: draft(
    'raas',
    'When blood pressure falls, the kidneys release renin, which starts a chain from angiotensinogen to angiotensin II. Angiotensin II constricts blood vessels and makes the adrenal cortex release aldosterone, which raises blood volume; both raise blood pressure again.',
    [
      'The kidneys detect a fall in blood pressure and release renin.',
      'Renin converts angiotensinogen into angiotensin I.',
      'ACE in the lungs converts angiotensin I into angiotensin II.',
      'Angiotensin II causes vasoconstriction and stimulates the adrenal cortex to release aldosterone.',
      'Aldosterone increases sodium and water reabsorption, which raises blood volume.',
      'Vasoconstriction and the greater blood volume raise blood pressure.',
    ],
    { Renin: ['an enzyme released by the kidneys'] },
  ),
  insulin: draft(
    'insulin',
    'After a meal, rising blood glucose makes the pancreatic beta cells release insulin. Insulin increases glucose uptake into muscle and fat and inhibits gluconeogenesis in the liver, so blood glucose falls.',
    [
      'Blood glucose rises after a meal.',
      'Pancreatic beta cells release insulin.',
      'Insulin moves GLUT4 to the cell surface, so muscle and fat take up glucose.',
      'Insulin inhibits gluconeogenesis in the liver.',
      'Blood glucose falls.',
    ],
    { 'Pancreatic beta cells': ['the insulin-making cells of the pancreatic islets', ['β-cells']] },
  ),
  histamine: draft(
    'histamine',
    'Tissue damage makes mast cells release histamine, which dilates arterioles and makes capillaries leakier, so fluid leaks into the tissue and it swells. Antihistamines block H1 receptors and reduce these effects.',
    [
      'Tissue damage activates mast cells.',
      'Mast cells release histamine.',
      'Histamine dilates arterioles and increases capillary permeability.',
      'Fluid leaks into the tissue, causing swelling.',
      'Antihistamines block H1 receptors, reducing dilation and permeability.',
    ],
    { Antihistamines: ['drugs that block histamine receptors', ['H1 blockers']] },
  ),
  terms: draft(
    'terms',
    'The anterior pituitary releases ACTH, which stimulates the adrenal cortex to secrete cortisol; cortisol then inhibits the anterior pituitary in a negative feedback loop.',
    ['The anterior pituitary releases ACTH.', 'ACTH stimulates the adrenal cortex to secrete cortisol.', 'Cortisol inhibits the release of ACTH from the anterior pituitary.'],
    { ACTH: ['adrenocorticotropic hormone'] },
  ),
};

/** The check's answer for a draft: the same chart, with what it fixed and its medical notes. */
export function checkOf(d: Draft, notes: MedicalNote[] = [], fixes: string[] = []): CheckAnswer {
  return { fixes, title: d.title, terms: d.terms, boxes: d.boxes, connections: d.connections, notes };
}

/** A medical note for the stress paragraph, with a change the user may apply. */
export const HPA_NOTE: MedicalNote = {
  text: 'Cortisol raises blood glucose mainly by promoting gluconeogenesis in the liver; the paragraph does not say how.',
  kind: 'missing',
  change: {
    add: [
      { cause: 'Cortisol', effect: 'Gluconeogenesis', type: 'stimulates', label: '' },
      { cause: 'Gluconeogenesis', effect: 'Blood glucose', type: 'stimulates', label: '' },
    ],
    remove: [{ cause: 'Cortisol', effect: 'Blood glucose' }],
  },
};

/** The check's answer for each paragraph: nothing to fix; one note for the stress paragraph. */
export const CHECKS: Record<string, CheckAnswer> = Object.fromEntries(
  Object.entries(DRAFTS).map(([id, d]) => [id, checkOf(d, id === 'hpa' ? [HPA_NOTE] : [])]),
);

/**
 * A poor answer for the stress paragraph: a step from outside the text
 * (aldosterone), feedback drawn as stimulating, no immune response box, and a
 * box written as a sentence.
 */
export const POOR_HPA_ANSWER: Extraction = {
  title: 'Stress',
  boxes: [
    { id: 'b1', text: 'Stress' },
    { id: 'b2', text: 'Hypothalamus' },
    { id: 'b3', text: 'Anterior pituitary' },
    { id: 'b4', text: 'Adrenal cortex' },
    { id: 'b5', text: 'Cortisol' },
    { id: 'b6', text: 'Cortisol raises the blood glucose level in the body overall' },
    { id: 'b7', text: 'Aldosterone' },
  ],
  connections: [
    { cause: 'b1', effect: 'b2', type: 'stimulates', label: '' },
    { cause: 'b2', effect: 'b3', type: 'stimulates', label: 'CRH' },
    { cause: 'b3', effect: 'b4', type: 'stimulates', label: 'ACTH' },
    { cause: 'b4', effect: 'b5', type: 'stimulates', label: '' },
    { cause: 'b4', effect: 'b7', type: 'stimulates', label: '' },
    { cause: 'b5', effect: 'b6', type: 'stimulates', label: '' },
    { cause: 'b5', effect: 'b2', type: 'stimulates', label: 'feedback' },
  ],
};

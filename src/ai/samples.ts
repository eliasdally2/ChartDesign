/**
 * Answers in the shape the model returns, for the fixture paragraphs: a good one
 * for each, and a poor one that the scoring must catch. The unit tests use
 * them, and the end-to-end test serves them in place of the API.
 */
import type { Extraction } from './extraction';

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
};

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

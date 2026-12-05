/**
 * Paragraphs with what a good chart of each must show. The live test (npm run
 * test:ai) and the app’s own “Check the AI’s answers” send them to the model
 * and score the answers; the unit tests score saved answers.
 */
import type { Expectation } from './score';

const NOT_ANTI = '^(?!.*anti)';

export const FIXTURES: Expectation[] = [
  {
    id: 'hpa',
    title: 'Stress and cortisol (HPA axis)',
    paragraph:
      'Stress activates the hypothalamus, which releases corticotropin-releasing hormone (CRH). CRH stimulates the anterior pituitary to secrete adrenocorticotropic hormone (ACTH). ACTH acts on the adrenal cortex, causing it to release cortisol. Cortisol raises blood glucose and suppresses the immune response. High levels of cortisol inhibit both the hypothalamus and the anterior pituitary, forming a negative feedback loop.',
    boxes: [
      { name: 'stress', match: 'stress' },
      { name: 'hypothalamus', match: 'hypothalam' },
      { name: 'pituitary', match: 'pituitary' },
      { name: 'adrenal cortex', match: 'adrenal' },
      { name: 'cortisol', match: 'cortisol' },
      { name: 'blood glucose', match: 'glucose' },
      { name: 'immune response', match: 'immun' },
    ],
    paths: [
      { from: 'stress', to: 'hypothalamus', sign: '+' },
      { from: 'hypothalamus', to: 'pituitary', sign: '+' },
      { from: 'pituitary', to: 'adrenal cortex', sign: '+' },
      { from: 'adrenal cortex', to: 'cortisol', sign: '+' },
      { from: 'cortisol', to: 'blood glucose', sign: '+' },
      { from: 'cortisol', to: 'immune response', sign: '-' },
      { from: 'cortisol', to: 'hypothalamus', sign: '-' },
      { from: 'cortisol', to: 'pituitary', sign: '-' },
    ],
    mentions: [
      { name: 'CRH', match: '\\bCRH\\b|corticotrop' },
      { name: 'ACTH', match: '\\bACTH\\b|adrenocorticotrop' },
    ],
    absent: [
      { name: 'aldosterone (not in the text)', match: 'aldosterone' },
      { name: 'ADH (not in the text)', match: '\\bADH\\b|vasopressin' },
      { name: 'adrenaline (not in the text)', match: 'adrenaline|epinephrine' },
    ],
  },
  {
    id: 'raas',
    title: 'Renin–angiotensin–aldosterone system',
    paragraph:
      'A fall in blood pressure is detected by the kidneys, which release renin. Renin converts angiotensinogen into angiotensin I, which is then converted to angiotensin II by ACE in the lungs. Angiotensin II causes vasoconstriction and stimulates the adrenal cortex to release aldosterone. Aldosterone increases sodium and water reabsorption in the kidneys, which raises blood volume. Vasoconstriction and the greater blood volume both raise blood pressure.',
    boxes: [
      {
        name: 'fall in blood pressure',
        match: '(fall|low|drop|decreas|reduc).*(blood pressure|\\bBP\\b)|(blood pressure|\\bBP\\b).*(fall|low|drop|decreas)',
      },
      { name: 'angiotensin I', match: 'angiotensin[ -]?(I|1)\\b' },
      { name: 'angiotensin II', match: 'angiotensin[ -]?(II|2)\\b' },
      { name: 'vasoconstriction', match: 'constrict' },
      { name: 'aldosterone', match: 'aldosterone' },
      { name: 'reabsorption', match: 'reabsor|retention' },
      { name: 'blood volume', match: 'volume' },
      { name: 'blood pressure', match: 'blood pressure|\\bBP\\b' },
    ],
    paths: [
      { from: 'fall in blood pressure', to: 'angiotensin I', sign: 'any', maxSteps: 3 },
      { from: 'angiotensin I', to: 'angiotensin II', sign: '+' },
      { from: 'angiotensin II', to: 'vasoconstriction', sign: '+' },
      { from: 'angiotensin II', to: 'aldosterone', sign: '+' },
      { from: 'aldosterone', to: 'reabsorption', sign: '+' },
      { from: 'reabsorption', to: 'blood volume', sign: '+' },
      { from: 'vasoconstriction', to: 'blood pressure', sign: '+' },
      { from: 'blood volume', to: 'blood pressure', sign: '+' },
    ],
    mentions: [
      { name: 'renin', match: 'renin' },
      { name: 'ACE', match: '\\bACE\\b|angiotensin[- ]converting' },
    ],
    absent: [
      { name: 'ADH (not in the text)', match: '\\bADH\\b|vasopressin|antidiuretic' },
      { name: 'thirst (not in the text)', match: 'thirst' },
      { name: 'sympathetic nerves (not in the text)', match: 'sympathetic' },
    ],
  },
  {
    id: 'insulin',
    title: 'Insulin after a meal',
    paragraph:
      'After a meal, rising blood glucose stimulates the beta cells of the pancreas to release insulin. Insulin promotes glucose uptake into muscle and fat by moving GLUT4 transporters to the cell surface, and it inhibits gluconeogenesis in the liver. As a result, blood glucose falls.',
    boxes: [
      {
        name: 'rising blood glucose',
        match: '(ris|high|increas|elevat|rais).*glucose|glucose.*(ris|high|increas|elevat)',
      },
      { name: 'insulin', match: 'insulin' },
      { name: 'glucose uptake', match: 'uptake' },
      { name: 'gluconeogenesis', match: 'gluconeogenesis' },
      {
        name: 'blood glucose falls',
        match: '(fall|low|decreas|drop|reduc).*glucose|glucose.*(fall|low|decreas|drop|reduc)',
      },
    ],
    paths: [
      { from: 'rising blood glucose', to: 'insulin', sign: '+' },
      { from: 'insulin', to: 'glucose uptake', sign: '+' },
      { from: 'insulin', to: 'gluconeogenesis', sign: '-' },
      { from: 'glucose uptake', to: 'blood glucose falls', sign: '+' },
    ],
    mentions: [
      { name: 'GLUT4', match: 'GLUT ?-?4' },
      { name: 'beta cells', match: 'beta|β' },
    ],
    absent: [
      { name: 'glucagon (not in the text)', match: 'glucagon' },
      { name: 'glycogen (not in the text)', match: 'glycogen' },
    ],
  },
  {
    id: 'histamine',
    title: 'Histamine in inflammation, with a side remark',
    paragraph:
      'Tissue damage causes mast cells to release histamine. Histamine dilates arterioles and increases the permeability of capillaries, so fluid leaks into the tissue and causes swelling. Histamine was first described in 1910 by Dale and Laidlaw. Antihistamines block H1 receptors and so reduce these effects.',
    boxes: [
      { name: 'tissue damage', match: 'damage|injury' },
      { name: 'histamine', match: `${NOT_ANTI}.*histamine` },
      { name: 'vasodilation', match: 'dilat' },
      { name: 'permeability', match: 'permeab' },
      { name: 'swelling', match: 'swell|o?edema' },
      { name: 'antihistamines', match: 'antihistamine' },
      { name: 'histamine or its effects', match: `${NOT_ANTI}.*(histamine|\\bH1\\b|dilat|permeab)` },
    ],
    paths: [
      { from: 'tissue damage', to: 'histamine', sign: '+' },
      { from: 'histamine', to: 'vasodilation', sign: '+' },
      { from: 'histamine', to: 'permeability', sign: '+' },
      { from: 'permeability', to: 'swelling', sign: '+' },
      { from: 'antihistamines', to: 'histamine or its effects', sign: '-' },
    ],
    mentions: [{ name: 'mast cells', match: 'mast' }],
    absent: [
      { name: 'the year (a side remark)', match: '1910' },
      { name: 'the discoverers (a side remark)', match: 'Dale|Laidlaw' },
    ],
  },
  {
    id: 'terms',
    title: 'A term the chart already has (ACTH)',
    paragraph:
      'The anterior pituitary releases adrenocorticotropic hormone, which stimulates the adrenal cortex to secrete cortisol. Cortisol in turn inhibits the release of adrenocorticotropic hormone from the anterior pituitary, a negative feedback loop.',
    terms: [{ text: 'ACTH', meaning: 'adrenocorticotropic hormone' }],
    boxes: [
      { name: 'pituitary', match: 'pituitary' },
      { name: 'ACTH', match: '^ACTH$' },
      { name: 'adrenal cortex', match: 'adrenal' },
      { name: 'cortisol', match: 'cortisol' },
      { name: 'pituitary or ACTH', match: 'pituitary|^ACTH$' },
    ],
    paths: [
      { from: 'pituitary', to: 'ACTH', sign: '+' },
      { from: 'ACTH', to: 'adrenal cortex', sign: '+' },
      { from: 'adrenal cortex', to: 'cortisol', sign: '+' },
      { from: 'cortisol', to: 'pituitary or ACTH', sign: '-' },
    ],
    absent: [{ name: 'the long name (the chart calls it ACTH)', match: 'adrenocorticotropic' }],
  },
];

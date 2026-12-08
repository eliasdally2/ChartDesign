import { describe, expect, it } from 'vitest';
import { normalize } from '../model/graph';
import { termList } from '../model/terms';
import { DEFAULT_SETTINGS, type Chart } from '../model/types';
import { AIError, checkFormatting } from './client';
import { applyFormatFixes, caretAfterFix, chartSpots, FORMAT_PROMPT, formatMessage, isFormatOnly, mayNeedFormatting, readFormatAnswer, spotKey, spotsToCheck } from './format';
import { answerEvents, apiError, fakeApi, streamed } from './testApi';

describe('texts that may need formatting', () => {
  it('are those with a number, a charge sign, a caret or a Greek letter written out', () => {
    for (const t of ['H1 receptor', 'CO2', 'Ca2+', 'Na+', 'Cl-', 'Na+/K+ ATPase', 'HCO3-', '10^9/L', 'TNF-alpha', 'Beta blocker', 'Type 2 diabetes']) {
      expect(mayNeedFormatting(t), t).toBe(true);
    }
  });

  it('are not plain words, or texts already written that way', () => {
    for (const t of ['Stress', 'Cortisol release', 'Fall in blood pressure', 'ACTH', 'Non-REM sleep', 'H₁ receptor', 'CO₂', 'β-blocker', 'Alphabet', '']) {
      expect(mayNeedFormatting(t), t).toBe(false);
    }
  });
});

describe('a change that is formatting only', () => {
  it('writes the same characters as subscripts, superscripts or Greek letters', () => {
    const ok: [string, string][] = [
      ['H1 receptor', 'H₁ receptor'],
      ['CO2', 'CO₂'],
      ['Ca2+', 'Ca²⁺'],
      ['HCO3-', 'HCO₃⁻'],
      ['Cl-', 'Cl⁻'],
      ['TNF alpha', 'TNF-α'],
      ['Beta blocker', 'β-blocker'],
      ['TNF-alpha', 'TNF-α'],
      ['alpha1 receptor', 'α₁ receptor'],
      ['alpha-1 antitrypsin', 'α₁-antitrypsin'],
      ['10^9/L', '10⁹/L'],
      ['10^-3 mol/L', '10⁻³ mol/L'],
      ['Na+/K+ ATPase', 'Na⁺/K⁺ ATPase'],
      ['Low Ca2+\nin plasma', 'Low Ca²⁺\nin plasma'],
    ];
    for (const [from, to] of ok) expect(isFormatOnly(from, to), `${from} → ${to}`).toBe(true);
  });

  it('never drops a sign, joins two numbers, or changes a capital or a line break', () => {
    const bad: [string, string][] = [
      ['-80 mV', '80 mV'],
      ['Base excess -5', 'Base excess 5'],
      ['3-5 days', '35 days'],
      ['10^-3', '10³'],
      ['Cl-', 'Cl'],
      ['Cl- channel', 'Cl channel'],
      ['pH 7.4', 'PH 7.4'],
      ['5 mg', '5 Mg'],
      ['IL-6', 'IL6'],
      ['H1 receptor', 'H₁receptor'],
      ['Alphabet 2', 'alphabet 2'],
      ['Low Ca2+\nin plasma', 'Low Ca²⁺ in plasma'],
    ];
    for (const [from, to] of bad) expect(isFormatOnly(from, to), `${from} → ${to}`).toBe(false);
  });

  it('never adds, removes or changes a word or a number', () => {
    const bad: [string, string][] = [
      ['H1 receptor', 'Histamine H₁ receptor'],
      ['CO2', 'CO₂ retention'],
      ['Type 2 diabetes', 'Type II diabetes'],
      ['H1', 'H₂'],
      ['Stress', 'Stress'],
      ['H1', ''],
    ];
    for (const [from, to] of bad) expect(isFormatOnly(from, to), `${from} → ${to}`).toBe(false);
  });
});

describe('the answer to a formatting check', () => {
  const asked = ['H1 receptor', 'CO2', 'Stress 2'];

  it('gives the texts to change, by their numbers', () => {
    const raw = { items: [{ n: 1, formatted: 'H₁ receptor' }, { n: 2, formatted: 'CO₂' }] };
    expect(readFormatAnswer(raw, asked)).toEqual([
      { from: 'H1 receptor', to: 'H₁ receptor' },
      { from: 'CO2', to: 'CO₂' },
    ]);
  });

  it('leaves out a rewording, a text returned as it was, and a number that was not asked', () => {
    const raw = {
      items: [
        { n: 1, formatted: 'H₁ receptor' },
        { n: 2, formatted: 'Carbon dioxide' },
        { n: 3, formatted: 'Stress 2' },
        { n: 9, formatted: 'X₂' },
        { n: 1.5, formatted: 'X₂' },
        { formatted: 'X₂' },
      ],
    };
    expect(readFormatAnswer(raw, asked)).toEqual([{ from: 'H1 receptor', to: 'H₁ receptor' }]);
  });

  it('asks about a text of two lines on one line, and puts its line break back', () => {
    const two = ['Low Ca2+\nin plasma', 'CO2'];
    const lines = formatMessage(two).split('\n');
    expect(lines.filter((l) => /^\d+\. /.test(l))).toEqual(['1. Low Ca2+ ↵ in plasma', '2. CO2']);
    expect(FORMAT_PROMPT).toContain('↵');
    expect(readFormatAnswer({ items: [{ n: 1, formatted: 'Low Ca²⁺ ↵ in plasma' }] }, two)).toEqual([{ from: 'Low Ca2+\nin plasma', to: 'Low Ca²⁺\nin plasma' }]);
    expect(readFormatAnswer({ items: [{ n: 1, formatted: 'Low Ca²⁺↵in plasma' }] }, two)).toEqual([{ from: 'Low Ca2+\nin plasma', to: 'Low Ca²⁺\nin plasma' }]);
    // An answer that runs the two lines together would change the box: it is left out.
    expect(readFormatAnswer({ items: [{ n: 1, formatted: 'Low Ca²⁺ in plasma' }] }, two)).toEqual([]);
  });

  it('gives nothing for an answer in another shape', () => {
    expect(readFormatAnswer(null, asked)).toEqual([]);
    expect(readFormatAnswer({ items: 'H₁' }, asked)).toEqual([]);
  });
});

const chart = (): Chart =>
  normalize({
    version: 1,
    name: 'T',
    settings: DEFAULT_SETTINGS,
    rows: [
      { id: 'r1', boxes: [{ id: 'n1', text: 'Histamine', style: {} }] },
      { id: 'r2', boxes: [{ id: 'n2', text: 'H1 receptor', style: {} }, { id: 'n3', text: 'H2 receptor', style: {} }] },
      { id: 'r3', boxes: [{ id: 'n4', text: 'Stomach acid', style: {} }] },
    ],
    arrows: [
      { id: 'e1', from: 'n1', to: 'n2', kind: 'default', label: 'Ca2+' },
      { id: 'e2', from: 'n1', to: 'n3', kind: 'default', label: 'K+', hidden: true },
      { id: 'e3', from: 'n3', to: 'n4', kind: 'positive', label: '' },
    ],
    sideBoxes: [{ id: 's1', text: 'CO2', style: {}, arrowId: 'e1', kind: 'default' }],
  });

describe('the texts of a chart', () => {
  it('are its boxes, the labels of the arrows it draws, and its note boxes, each with where it is', () => {
    expect(chartSpots(chart())).toEqual([
      { where: 'box:n1', text: 'Histamine' },
      { where: 'box:n2', text: 'H1 receptor' },
      { where: 'box:n3', text: 'H2 receptor' },
      { where: 'box:n4', text: 'Stomach acid' },
      { where: 'label:e1', text: 'Ca2+' },
      { where: 'side:s1', text: 'CO2' },
    ]);
  });

  it('are checked once: those that may need formatting and were not looked at before', () => {
    const c = chart();
    expect(spotsToCheck(c, new Set()).map((s) => s.where)).toEqual(['box:n2', 'box:n3', 'label:e1', 'side:s1']);
    const seen = new Set([spotKey({ where: 'box:n2', text: 'H1 receptor' }), spotKey({ where: 'box:n3', text: 'Something else' })]);
    expect(spotsToCheck(c, seen).map((s) => s.where)).toEqual(['box:n3', 'label:e1', 'side:s1']);
  });

  it('leave out the one being typed in', () => {
    expect(spotsToCheck(chart(), new Set(), 'label:e1').map((s) => s.where)).toEqual(['box:n2', 'box:n3', 'side:s1']);
  });
});

describe('putting formatting fixes in the chart', () => {
  const fixes = [
    { where: 'box:n2', from: 'H1 receptor', to: 'H₁ receptor' },
    { where: 'label:e1', from: 'Ca2+', to: 'Ca²⁺' },
    { where: 'side:s1', from: 'CO2', to: 'CO₂' },
  ];

  it('changes each text where it is', () => {
    const res = applyFormatFixes(chart(), fixes);
    expect(res.changed).toEqual(fixes.map(({ from, to }) => ({ from, to })));
    expect(chartSpots(res.chart).map((s) => s.text)).toEqual(['Histamine', 'H₁ receptor', 'H2 receptor', 'Stomach acid', 'Ca²⁺', 'CO₂']);
  });

  it('leaves a text that was changed in the meantime, and the chart itself when nothing applies', () => {
    const c = chart();
    const res = applyFormatFixes(c, [{ where: 'box:n2', from: 'H1', to: 'H₁' }, { where: 'box:gone', from: 'CO2', to: 'CO₂' }]);
    expect(res.chart).toBe(c);
    expect(res.changed).toEqual([]);
  });

  it('takes what the term stands for along', () => {
    const c: Chart = { ...chart(), terms: { 'H1 receptor': { meaning: 'histamine receptor, type 1', other: ['H1R'] } } };
    const out = applyFormatFixes(c, fixes).chart;
    const term = termList(out).find((t) => t.text === 'H₁ receptor');
    expect(term?.meaning).toBe('histamine receptor, type 1');
    expect(term?.other).toEqual(['H1R']);
    expect(termList(out).map((t) => t.text)).not.toContain('H1 receptor');
  });

  it('is undone by the same fixes turned round', () => {
    const c = chart();
    const there = applyFormatFixes(c, fixes).chart;
    const back = applyFormatFixes(there, fixes.map((f) => ({ where: f.where, from: f.to, to: f.from }))).chart;
    expect(chartSpots(back)).toEqual(chartSpots(c));
  });
});

describe('checkFormatting: the request', () => {
  const answer = { items: [{ n: 1, formatted: 'H₁ receptor' }, { n: 2, formatted: 'Carbon dioxide' }] };

  it('asks once, quickly, for the numbered texts, and gives the fixes that only change formatting', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(answer))));
    const res = await checkFormatting(['H1 receptor', 'CO2'], { apiKey: ' sk-proj-test ', fetch: api.fetch });
    expect(api.sent).toHaveLength(1);
    const s = api.sent[0];
    expect(s.url).toBe('https://api.openai.com/v1/responses');
    expect(s.headers.authorization).toBe('Bearer sk-proj-test');
    expect(s.body.model).toBe('gpt-6.2-sol');
    expect(s.body.store).toBe(false);
    expect(s.body.reasoning).toEqual({ effort: 'low' });
    const format = (s.body.text as { format: { name: string; strict: boolean; schema: { required: string[] } } }).format;
    expect(format.name).toBe('text_formatting');
    expect(format.strict).toBe(true);
    expect(format.schema.required).toEqual(['items']);
    expect(String(s.body.input)).toContain('1. H1 receptor\n2. CO2');
    expect(String(s.body.instructions)).toMatch(/subscript/i);
    expect(String(s.body.instructions)).toContain('H₁');
    expect(res.fixes).toEqual([{ from: 'H1 receptor', to: 'H₁ receptor' }]);
    expect(res.inputTokens).toBe(1200);
    expect(res.outputTokens).toBe(850);
  });

  it('sends nothing when there is nothing to check, and needs a key', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(answer))));
    expect((await checkFormatting([], { apiKey: 'sk-test', fetch: api.fetch })).fixes).toEqual([]);
    await expect(checkFormatting(['CO2'], { apiKey: ' ', fetch: api.fetch })).rejects.toMatchObject({ code: 'key' });
    expect(api.sent).toHaveLength(0);
  });

  it('says what went wrong in plain words', async () => {
    const api = fakeApi(() => apiError(401, 'invalid_api_key', 'Incorrect API key provided.'));
    const err = await checkFormatting(['CO2'], { apiKey: 'sk-bad', fetch: api.fetch }).catch((e) => e);
    expect(err).toBeInstanceOf(AIError);
    expect(err.code).toBe('key');
  });
});

describe('the cursor in a text whose notation is fixed', () => {
  it('stays by the same characters', () => {
    // Before the change, after it, and inside it.
    expect(caretAfterFix('H2 receptor blocker', 'H₂ receptor blocker', 11)).toBe(11);
    expect(caretAfterFix('TNF-alpha level', 'TNF-α level', 15)).toBe(11);
    expect(caretAfterFix('TNF-alpha level', 'TNF-α level', 2)).toBe(2);
    expect(caretAfterFix('TNF-alpha level', 'TNF-α level', 7)).toBe(5);
    expect(caretAfterFix('beta blocker', 'β-blocker', 12)).toBe(9);
    expect(caretAfterFix('CO2', 'CO₂', 0)).toBe(0);
    expect(caretAfterFix('CO2', 'CO₂', 3)).toBe(3);
  });
});

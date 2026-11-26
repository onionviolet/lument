import { describe, expect, it } from 'vitest';
import { newItem } from './assessment';
import { lintItems } from './emt';

const stop = new Set('the a an and or of to in on for with is are was were be by as at it this that from which what when who will not all any can may'.split(' '));
const tokens = (s: string) => new Set(s.toLowerCase().normalize('NFC').split(/[^a-z0-9]+/).filter(w => w.length > 2 && !stop.has(w)));
function check(prompts: string[]) {
  const items = prompts.map((prompt, i) => ({ ...newItem({ id:'s', revision:'r', title:'Source', excerpt:'Synthetic' }), id:`q${i}`, prompt }));
  const expected = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = tokens(prompts[i]), b = tokens(prompts[j]);
    const both = [...a].filter(w => b.has(w)).length;
    if (a.size && b.size && both / (a.size + b.size - both) >= .8)
      expected.push({ code:'near-duplicate', itemId:items[j].id, message:`Question ${j + 1} nearly repeats question ${i + 1}'s stem.` });
  }
  expect(lintItems(items).filter(f => f.code === 'near-duplicate')).toEqual(expected);
  return expected;
}

describe('stem duplicate lint parity', () => {
  it('keeps empty, repeated-token, normalization and exact 80 percent semantics in prior pair order', () => {
    const found = check(['the and of', '', 'alpha beta gamma delta', 'ALPHA alpha BETA gamma delta epsilon',
      'alpha beta gamma delta epsilon zeta', 'alpha beta gamma delta', 'café pulse 123', 'CAFÉ pulse 123']);
    expect(found.length).toBeGreaterThan(3);
    expect(found[0].message).toBe("Question 4 nearly repeats question 3's stem.");
  });
  it('matches the original pairwise algorithm for diverse deterministic stems', () => {
    let state = 137;
    const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
    const prompts = Array.from({length:160}, (_, i) => Array.from({length:3 + random() % 30}, () => `term${random() % 90}`).join(' ') + (i % 9 ? '' : ' the and'));
    prompts.push(prompts[3], prompts[3].toUpperCase(), prompts[29] + ' extension');
    check(prompts);
  });
});
it("returns the original findings prefix for a bounded bank preview", () => {
  const items = Array.from({ length: 35 }, (_, i) => ({
    ...newItem({ id: "s", revision: "r", title: "Synthetic", excerpt: "" }),
    id: `bounded-${i}`, prompt: "Synthetic shared stem for the advisory preview.",
  }));
  const full = lintItems(items);
  for (const limit of [0, 1, 25, full.length - 2, full.length + 2]) {
    expect(lintItems(items, limit)).toEqual(full.slice(0, limit));
  }
});

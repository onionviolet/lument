import { expect, it } from "vitest";
import { drawComparison, drawProbabilities, fractionProductLabel, runDrawSimulation } from "./draw";

it("pairs the same first pick across rules and never draws a kept ticket twice", () => {
  const spec = { total: 5, marked: 2, seed: 571 };
  expect(drawProbabilities(spec)).toEqual({
    withReplacement: { numerator: 4, denominator: 25 },
    withoutReplacement: { numerator: 2, denominator: 20 },
  });
  const run = runDrawSimulation(spec, 100);
  expect(runDrawSimulation(spec, 100)).toEqual(run);
  expect(run.trials.every(t => t.first !== t.secondKept)).toBe(true);
  expect(run.trials.filter(t => t.first <= 2 && t.secondReturned <= 2)).toHaveLength(run.withReplacement);
  expect(run.trials.filter(t => t.first <= 2 && t.secondKept <= 2)).toHaveLength(run.withoutReplacement);
  expect(() => runDrawSimulation({ ...spec, seed: 0 }, 100)).toThrow();
});

it("compares only two consistent draw rules from the same bag", () => {
  const kept = { setting: -1, label: "1/10 × 0/9" };
  const put = { setting: 1, label: "1/10 × 1/10" };
  expect(drawComparison(kept, put)).toEqual({ marked: 1, total: 10, correctRule: -1 });
  expect(drawComparison(put, kept)).toEqual({ marked: 1, total: 10, correctRule: 1 });
  for (const label of ["1/10 × 0/10", "3/6 × 2/5", "one tenth", "1/10 × 0/9 or more"]) {
    expect(drawComparison(put, { ...kept, label })).toBeUndefined();
  }
  expect(drawComparison(put, put)).toBeUndefined();
  expect(drawComparison(put)).toBeUndefined();
});

it("ignores spacing around fraction operators without joining separate numbers or prose", () => {
  expect(fractionProductLabel("4 / 11 × 3 / 10")).toBe("4/11×3/10");
  for (const label of ["4/1 1×4/11", "4/11 × 3/10 or less", "4.1 × 0.3"]) {
    expect(fractionProductLabel(label)).toBe(label);
  }
});

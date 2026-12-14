import { expect, it } from "vitest";
import { drawProbabilities, runDrawSimulation } from "./draw";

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

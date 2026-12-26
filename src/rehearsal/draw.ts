// Paired trials recovered from the December full-roadmap draw simulation.
// Hold the first pick fixed and sample both possible second-draw rules.
interface DrawSimulation {
  total: number;
  marked: number;
  seed: number;
}
const maxDrawSeed = 0xffffffff;
export const drawOutcomes = [
  { id: "MM", firstMarked: true, secondMarked: true, label: "Marked → marked" },
  {
    id: "MU",
    firstMarked: true,
    secondMarked: false,
    label: "Marked → unmarked",
  },
  {
    id: "UM",
    firstMarked: false,
    secondMarked: true,
    label: "Unmarked → marked",
  },
  {
    id: "UU",
    firstMarked: false,
    secondMarked: false,
    label: "Unmarked → unmarked",
  },
] as const;
type Outcome = (typeof drawOutcomes)[number]["id"];
type DrawTrial = { first: number; secondReturned: number; secondKept: number };

export function drawTrialOutcomes(marked: number, trial: DrawTrial) {
  function outcome(second: number): Outcome {
    return trial.first <= marked
      ? second <= marked
        ? "MM"
        : "MU"
      : second <= marked
        ? "UM"
        : "UU";
  }
  return {
    returned: outcome(trial.secondReturned),
    kept: outcome(trial.secondKept),
  };
}

export function drawOutcomeProbabilities({ marked, total }: DrawSimulation) {
  const groupSize = (markedTicket: boolean) =>
    markedTicket ? marked : total - marked;
  return drawOutcomes.map(({ id, label, firstMarked, secondMarked }) => {
    const first = groupSize(firstMarked);
    const second = groupSize(secondMarked);
    return {
      id,
      label,
      first,
      second,
      remaining: second - Number(firstMarked === secondMarked),
      returnedDenominator: total * total,
      keptDenominator: total * (total - 1),
    };
  });
}

export function drawProbabilities(spec: DrawSimulation) {
  const [both] = drawOutcomeProbabilities(spec);
  return {
    withReplacement: {
      numerator: both.first * both.second,
      denominator: both.returnedDenominator,
    },
    withoutReplacement: {
      numerator: both.first * both.remaining,
      denominator: both.keptDenominator,
    },
  };
}

export function runDrawSimulation(
  { total, marked, seed }: DrawSimulation,
  count: number,
) {
  if (
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > maxDrawSeed ||
    !Number.isInteger(total) ||
    total < 2 ||
    total > 100 ||
    !Number.isInteger(marked) ||
    marked < 1 ||
    marked >= total ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 1000
  )
    throw new Error("Invalid ticket simulation.");
  let state = seed;
  function pick(bound: number) {
    const limit = maxDrawSeed - (maxDrawSeed % bound);
    let value: number;
    do {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      // Nonzero xorshift states map to 0 through 2^32 - 2.
      value = (state >>> 0) - 1;
    } while (value >= limit);
    return value % bound;
  }
  const counts = () => ({ MM: 0, MU: 0, UM: 0, UU: 0 });
  const returnedCounts = counts(),
    keptCounts = counts();
  const trials = Array.from({ length: count }, () => {
    const first = pick(total);
    const secondReturned = pick(total);
    const remaining = pick(total - 1);
    const secondKept = remaining >= first ? remaining + 1 : remaining;
    const trial = {
      first: first + 1,
      secondReturned: secondReturned + 1,
      secondKept: secondKept + 1,
    };
    const outcome = drawTrialOutcomes(marked, trial);
    returnedCounts[outcome.returned]++;
    keptCounts[outcome.kept]++;
    return trial;
  });
  return {
    trials,
    withReplacement: returnedCounts.MM,
    withoutReplacement: keptCounts.MM,
    returnedCounts,
    keptCounts,
  };
}

// Ignore spacing around the operators in a fraction product. Never join
// separate numbers or evaluate arbitrary expressions from an authored file.
export function fractionProductLabel(label: string) {
  return /^\s*\d+\s*\/\s*\d+\s*×\s*\d+\s*\/\s*\d+\s*$/.test(label)
    ? label.replace(/\s+/g, "") : label;
}

// Recognize only the two exact products that the paired simulation can explain.
// Derive the counts from the pinned answers, never from prose or a question ID.
type DrawOption = { label: string; setting?: number };
export function drawComparison(key?: DrawOption, choice?: DrawOption) {
  if (!key?.setting || !choice?.setting || key.setting !== -choice.setting || Math.abs(key.setting) !== 1) return;
  const compact = (o: DrawOption) => o.label.replace(/\s+/g, "");
  const match = /^(\d{1,3})\/(\d{1,3})×/.exec(compact(key));
  if (!match) return;
  const marked = Number(match[1]), total = Number(match[2]);
  if (marked < 1 || marked >= total || total > 100) return;
  const fits = (o: DrawOption) => {
    const removed = o.setting === -1 ? 1 : 0;
    return compact(o) === `${marked}/${total}×${marked - removed}/${total - removed}`;
  };
  if (fits(key) && fits(choice)) return { marked, total, correctRule: key.setting };
}

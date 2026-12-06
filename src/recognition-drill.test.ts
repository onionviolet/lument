import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MISS_RETURN, RETRY_GAP, choose, gcd, generate, generatorProblem, isbn10Check, isbn13Check, itemFor, itemOf,
  luhnCheck, modInverse, nextType, parseRecognitionDeck, recordDrillAttempt, rng, standings, upcCheck,
  usesRecognitionDrill, validDrillAttempt, validateRecognitionDeck,
  type DrillAttempt, type GeneratorSpec, type RecognitionDeck,
} from "./recognition-drill";
import { parseStudyFile, saveStudyFile, stageStudyFile, studyFilePlan, studyFileTitle, validSavedStudyFile } from "./study-files";
import { blank, type Course, type Workspace } from "./model";
import { exportBackup, readBackup } from "./backup";
import { merge, validate } from "./storage";
import { load, save } from "./db";
import { handleStudyFileRequest } from "./agent-study-files";
import { RecognitionDeckSummary, RecognitionDrill, dueText } from "./RecognitionDrill";

const SAMPLE = "studio/examples/recognition-sample.drill.json";
const body = () => readFileSync(SAMPLE, "utf8");
const deck = (): RecognitionDeck => parseRecognitionDeck(body());
const T0 = Date.UTC(2026, 11, 6, 12);
const DAY = 86_400_000;
const course = (id: string): Course => ({ id, title: id, subject: "Fixture", description: "", objectives: [] });
const noMedia = async () => undefined;

const at = (typeId: string, time: number, chosenTypeId = typeId, extra: Partial<DrillAttempt> = {}): DrillAttempt => ({
  id: `${typeId}-${time}`, fileId: "f1", revisionId: "r1", typeId, chosenTypeId,
  correct: typeId === chosenTypeId, time, item: { example: "x" }, ...extra,
});

describe("deck validation", () => {
  it("accepts the synthetic sample deck", () => {
    expect(validateRecognitionDeck(JSON.parse(body()))).toEqual([]);
    expect(deck().units.map((u) => u.id)).toEqual(["counting", "number-theory", "algorithm-patterns"]);
  });

  it("refuses decks a drill cannot use, with readable reasons", () => {
    const bad = (mutate: (d: any) => void) => {
      const d = JSON.parse(body());
      mutate(d);
      return validateRecognitionDeck(d).join(" | ");
    };
    expect(bad((d) => { d.units[0].types = d.units[0].types.slice(0, 1); })).toMatch(/2 to 30 question types/);
    expect(bad((d) => { d.units[1].types[0].id = "stars-bars"; })).toMatch(/duplicate type id stars-bars/);
    expect(bad((d) => { d.units[0].types[0].generator = { kind: "eval" }; })).toMatch(/unknown generator eval/);
    expect(bad((d) => { d.units[0].types[0].generator = { kind: "gcd", max: 10 ** 9 }; })).toMatch(/max must be a whole number/);
    expect(bad((d) => { d.units[0].types[0].cues = []; })).toMatch(/cues must be 1 to 12/);
    expect(bad((d) => { d.units[0].types[0].examples[0].id = d.units[0].types[0].examples[1].id; })).toMatch(/unique within the type/);
    expect(bad((d) => { d.extra = 1; })).toMatch(/unknown field extra/);
    expect(bad((d) => { d.schema = "lumen-study-sheet-2"; })).toMatch(/schema must be/);
    expect(() => parseRecognitionDeck("{")).toThrow(/not valid JSON/);
  });

  it("checks generator settings by name", () => {
    expect(generatorProblem({ kind: "stars-bars", maxTotal: 4, maxParts: 6 })).toMatch(/maxTotal must be at least maxParts/);
    expect(generatorProblem({ kind: "stars-bars", atLeastOne: "yes" })).toMatch(/true or false/);
    expect(generatorProblem({ kind: "luhn-check", width: 3 })).toMatch(/unknown setting width/);
    expect(generatorProblem({ kind: "isbn10-check" })).toBeNull();
  });
});

describe("number helpers against known values", () => {
  it("computes published check digits", () => {
    expect(isbn10Check([0, 3, 0, 6, 4, 0, 6, 1, 5])).toBe("2");
    expect(isbn10Check([0, 8, 0, 4, 4, 2, 9, 5, 7])).toBe("X");
    expect(isbn13Check([9, 7, 8, 0, 3, 0, 6, 4, 0, 6, 1, 5])).toBe(7);
    expect(upcCheck([0, 3, 6, 0, 0, 0, 2, 9, 1, 4, 5])).toBe(2);
    expect(luhnCheck([7, 9, 9, 2, 7, 3, 9, 8, 7, 1])).toBe(3);
    expect(luhnCheck([4, 9, 1, 7, 3, 2])).toBe(4); // the sample deck's worked example
  });
  it("computes gcd, binomials and inverses", () => {
    expect(gcd(126, 84)).toBe(42);
    expect(choose(12, 3)).toBe(220);
    expect(choose(30, 15)).toBe(155117520);
    expect(modInverse(7, 20)).toBe(3);
    expect(modInverse(6, 20)).toBeNull();
  });
});

// Independent checks: each generated answer is verified by a different computation than the generator's.
const nums = (s: string) => (s.match(/-?\d+/g) || []).map(Number);
const digitRun = (s: string) => s.match(/\d{6,}/)![0].split("").map(Number);
const luhnValid = (d: number[]) =>
  d.slice().reverse().reduce((s, x, i) => s + (i % 2 ? (x * 2 > 9 ? x * 2 - 9 : x * 2) : x), 0) % 10 === 0;
function bruteStarsBars(n: number, k: number, min: number): number {
  if (k === 1) return n >= min ? 1 : 0;
  let total = 0;
  for (let x = min; x <= n; x++) total += bruteStarsBars(n - x, k - 1, min);
  return total;
}
function pascal(n: number, k: number) {
  let row = [1];
  for (let i = 0; i < n; i++) row = [1, ...row.slice(1).map((x, j) => x + row[j]), 1];
  return row[k];
}

describe("generators", () => {
  const SEEDS = Array.from({ length: 400 }, (_, i) => (i * 2654435761) >>> 0);
  const check: Record<GeneratorSpec["kind"], (spec: any, seed: number) => void> = {
    "isbn10-check": (spec, seed) => {
      const g = generate(spec, seed);
      const d = digitRun(g.stem);
      expect(d).toHaveLength(9);
      const c = g.answer === "X" ? 10 : Number(g.answer);
      expect([...d, c].reduce((s, x, i) => s + (10 - i) * x, 0) % 11).toBe(0);
    },
    "isbn13-check": (spec, seed) => {
      const g = generate(spec, seed);
      const d = [...digitRun(g.stem), Number(g.answer)];
      expect(d).toHaveLength(13);
      expect(d.reduce((s, x, i) => s + (i % 2 ? 3 : 1) * x, 0) % 10).toBe(0);
    },
    "upc-check": (spec, seed) => {
      const g = generate(spec, seed);
      const d = [...digitRun(g.stem), Number(g.answer)];
      expect(d).toHaveLength(12);
      expect(d.reduce((s, x, i) => s + (i % 2 ? 1 : 3) * x, 0) % 10).toBe(0);
    },
    "luhn-check": (spec, seed) => {
      const g = generate(spec, seed);
      const d = digitRun(g.stem);
      expect(d).toHaveLength(spec.digits ?? 11);
      expect(luhnValid([...d, Number(g.answer)])).toBe(true);
    },
    "mod-inverse": (spec, seed) => {
      const g = generate(spec, seed);
      const [a, m] = nums(g.stem);
      const x = Number(g.answer);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(m);
      expect((a * x) % m).toBe(1);
      expect(m).toBeLessThanOrEqual(spec.maxModulus ?? 60);
    },
    gcd: (spec, seed) => {
      const g = generate(spec, seed);
      const [a, b] = nums(g.stem);
      let best = 1;
      for (let d = 1; d <= Math.min(a, b); d++) if (a % d === 0 && b % d === 0) best = d;
      expect(Number(g.answer)).toBe(best);
      expect(Math.max(a, b)).toBeLessThanOrEqual(spec.max ?? 500);
    },
    binomial: (spec, seed) => {
      const g = generate(spec, seed);
      const [n, k] = nums(g.stem);
      expect(Number(g.answer)).toBe(pascal(n, k));
    },
    "stars-bars": (spec, seed) => {
      const g = generate(spec, seed);
      const k = (g.stem.match(/x/g) || []).length - 1; // the last x is the "every xᵢ" clause
      const n = Number(g.stem.match(/= (\d+)/)![1]);
      expect(Number(g.answer)).toBe(bruteStarsBars(n, k, spec.atLeastOne ? 1 : 0));
    },
    "arithmetic-term": (spec, seed) => {
      const g = generate(spec, seed);
      const [t0, t1, t2, t3, n] = nums(g.stem);
      expect(t1 - t0).toBe(t2 - t1);
      expect(t3 - t2).toBe(t1 - t0);
      let term = t0;
      for (let i = 1; i < n; i++) term += t1 - t0;
      expect(Number(g.answer)).toBe(term);
    },
    "geometric-term": (spec, seed) => {
      const g = generate(spec, seed);
      const [t0, t1, , , n] = nums(g.stem);
      let term = t0;
      for (let i = 1; i < n; i++) term *= t1 / t0;
      expect(Number(g.answer)).toBe(term);
    },
  };
  const specs: GeneratorSpec[] = [
    { kind: "isbn10-check" }, { kind: "isbn13-check" }, { kind: "upc-check" },
    { kind: "luhn-check" }, { kind: "luhn-check", digits: 15 },
    { kind: "mod-inverse" }, { kind: "mod-inverse", maxModulus: 500 },
    { kind: "gcd" }, { kind: "gcd", max: 20 }, { kind: "binomial" }, { kind: "binomial", maxN: 30 },
    { kind: "stars-bars" }, { kind: "stars-bars", maxTotal: 12, maxParts: 4, atLeastOne: true }, { kind: "stars-bars", maxTotal: 4, maxParts: 4, atLeastOne: true },
    { kind: "arithmetic-term" }, { kind: "geometric-term" },
  ];
  for (const spec of specs)
    it(`${JSON.stringify(spec)} gives answers an independent check confirms over ${SEEDS.length} seeds`, () => {
      for (const seed of SEEDS) {
        expect(generatorProblem(spec)).toBeNull();
        check[spec.kind](spec, seed);
        const g = generate(spec, seed);
        expect(g.steps.length).toBeGreaterThan(0);
        expect(generate(spec, seed)).toEqual(g); // a seed rebuilds the same stem
      }
    });
  it("rng is deterministic and in [0, 1)", () => {
    const a = rng(42), b = rng(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe("standing and scheduling", () => {
  it("a miss returns in 10 minutes and resets the streak; correct answers wait 1, 3, then 6 days", () => {
    const d = deck();
    const s1 = standings(d, [at("stars-bars", T0, "combination")], "f1").get("stars-bars")!;
    expect(s1).toMatchObject({ tries: 1, misses: 1, streak: 0, due: T0 + MISS_RETURN, confusedWith: "combination", lastCorrect: false });
    const s2 = standings(d, [
      at("stars-bars", T0, "combination"), at("stars-bars", T0 + MISS_RETURN), at("stars-bars", T0 + MISS_RETURN + DAY),
      at("stars-bars", T0 + MISS_RETURN + 4 * DAY),
    ], "f1").get("stars-bars")!;
    expect(s2.streak).toBe(3);
    expect(s2.interval).toBe(6 * DAY);
    expect(s2.misses).toBe(1);
  });

  it("an early correct answer counts but does not grow the interval", () => {
    const s = standings(deck(), [at("gcd", T0), at("euclid-gcd", T0), at("euclid-gcd", T0 + 60_000)], "f1").get("euclid-gcd")!;
    expect(s.tries).toBe(2);
    expect(s.streak).toBe(1);
    expect(s.due).toBe(T0 + DAY);
  });

  it("ignores other files and types that left the deck", () => {
    const s = standings(deck(), [at("euclid-gcd", T0, "euclid-gcd", { fileId: "other" }), at("removed-type", T0)], "f1");
    expect(s.get("euclid-gcd")!.tries).toBe(0);
    expect(s.has("removed-type")).toBe(false);
  });

  it("brings a missed type back after the retry gap, not straight away", () => {
    const d = deck();
    const stand = standings(d, [], "f1");
    const session = [{ typeId: "stars-bars", correct: false }];
    for (let i = 0; i < 50; i++) expect(nextType(d, stand, T0, session, Math.random, "counting")).not.toBe("stars-bars");
    const later = [...session, ...Array.from({ length: RETRY_GAP }, (_, i) => ({ typeId: i % 2 ? "combination" : "permutation", correct: true }))];
    expect(nextType(d, stand, T0, later, Math.random, "counting")).toBe("stars-bars");
  });

  it("never repeats the type just shown and stays in scope", () => {
    const d = deck();
    const stand = standings(d, [], "f1");
    for (let i = 0; i < 100; i++) {
      const id = nextType(d, stand, T0, [{ typeId: "binary-search", correct: true }], Math.random, "algorithm-patterns");
      expect(id).toBe("hash-lookup");
    }
  });

  it("draws due types first and weights them by misses", () => {
    const d = deck();
    const attempts = [
      at("permutation", T0 - 3 * DAY), // correct three days ago, due after one day: due now
      at("combination", T0 - 1000), // correct just now: not due
      ...[1, 2, 3].map((i) => at("stars-bars", T0 - DAY * i, "combination")),
    ];
    const stand = standings(d, attempts, "f1");
    const counts = new Map<string, number>();
    const r = rng(7);
    for (let i = 0; i < 2000; i++) {
      const id = nextType(d, stand, T0, [], r, "counting");
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(counts.get("combination") ?? 0).toBe(0);
    // stars-bars weight 7 vs permutation weight 1
    expect(counts.get("stars-bars")!).toBeGreaterThan(5 * counts.get("permutation")!);
  });

  it("rotates authored examples, least recently used first, and rebuilds generated stems from a seed", () => {
    const type = deck().units[0].types[0];
    const first = itemFor(type, [], "f1", false, 1);
    const used = [{ ...at("stars-bars", T0), item: first.ref }];
    const second = itemFor(type, used, "f1", false, 1);
    expect(second.ref).not.toEqual(first.ref);
    const fresh = itemFor(type, used, "f1", true, 99);
    expect(fresh.ref).toEqual({ generator: "stars-bars", seed: 99 });
    expect(itemOf(type, fresh.ref)).toEqual(fresh);
    expect(itemOf(type, { example: "gone" })).toBeUndefined();
    const plain = deck().units[0].types[2];
    expect(itemFor(plain, [], "f1", true, 5).ref).toEqual({ example: "podium" });
  });

  it("labels the next return in plain words", () => {
    expect(dueText(undefined, T0)).toBe("Not tried");
    const s = standings(deck(), [at("stars-bars", T0, "combination")], "f1").get("stars-bars")!;
    expect(dueText(s, T0)).toBe("In 10 min");
    expect(dueText(s, T0 + MISS_RETURN)).toBe("Due now");
  });
});

describe("attempt records", () => {
  it("stores the correct flag from the choice and refuses malformed records", () => {
    const w = recordDrillAttempt(blank(), { fileId: "f1", revisionId: "r1", typeId: "gcd", chosenTypeId: "gcd", time: T0, item: { generator: "gcd", seed: 3 } });
    expect(w.drillAttempts![0].correct).toBe(true);
    expect(validDrillAttempt({ ...w.drillAttempts![0], correct: false })).toBe(false);
    expect(validDrillAttempt({ ...w.drillAttempts![0], item: { generator: "eval", seed: 1 } })).toBe(false);
    expect(validDrillAttempt({ ...w.drillAttempts![0], extra: 1 })).toBe(false);
    expect(() => recordDrillAttempt(blank(), { fileId: "f1", revisionId: "r1", typeId: "bad id", chosenTypeId: "x", time: T0, item: { example: "e" } })).toThrow();
  });
});

async function drillWorkspace(): Promise<Workspace> {
  const fixture = { ...blank(), courses: [course("discrete")] };
  const content = await parseStudyFile("recognition-sample.drill.json", body());
  const saved = saveStudyFile(fixture, content, studyFilePlan(fixture, content, "discrete"), { courseId: "discrete" });
  const revisionId = saved.file.revisions[0].id;
  return recordDrillAttempt(saved.workspace, {
    fileId: saved.file.id, revisionId, typeId: "stars-bars", chosenTypeId: "combination", time: T0, item: { example: "muffins" },
  });
}

describe("study file intake and storage", () => {
  it("reads a drill JSON as its own study file kind and leaves sheets as sheets", async () => {
    const content = await parseStudyFile("recognition-sample.drill.json", body());
    expect(content.kind).toBe("drill");
    expect(content.authorId).toBe("recognition-sample");
    expect(studyFileTitle(content)).toBe("Recognition drill sample");
    const sheet = await parseStudyFile("counting-demo.sheet.json", readFileSync("studio/examples/counting-demo.sheet.json", "utf8"));
    expect(sheet.kind).toBe("sheet");
    const broken = JSON.parse(body());
    broken.units[0].types.length = 1;
    await expect(parseStudyFile("broken.drill.json", JSON.stringify(broken))).rejects.toThrow(/Invalid recognition drill/);
  });

  it("refuses a saved drill revision whose kind or body was altered", async () => {
    const w = await drillWorkspace();
    const file = w.studyFiles![0];
    expect(validSavedStudyFile(file)).toBe(true);
    expect(validSavedStudyFile({ ...file, revisions: [{ ...file.revisions[0], kind: "sheet" }] })).toBe(false);
    expect(validSavedStudyFile({ ...file, revisions: [{ ...file.revisions[0], authorId: "other" }] })).toBe(false);
  });

  it("exports drills at backup envelope 12 and restores decks and answers exactly", async () => {
    const w = await drillWorkspace();
    expect(usesRecognitionDrill(w)).toBe(true);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(12);
    expect(back.workspace.studyFiles).toEqual(w.studyFiles);
    expect(back.workspace.drillAttempts).toEqual(w.drillAttempts);
    const merged = merge(blank(), back.workspace);
    expect(merged.drillAttempts).toEqual(w.drillAttempts);
    expect(() => merge(merged, back.workspace)).toThrow(/overlap/);
  });

  it("refuses drill data inside an older envelope, so old readers cannot drop it silently", async () => {
    const w = await drillWorkspace();
    const doc = (version: number, workspace: Workspace) => ({ format: "lumen-backup", version, workspace });
    expect(() => validate(doc(11, w), { version: 11 })).toThrow(/not a valid Lumen v11 backup/);
    const answersOnly = { ...blank(), drillAttempts: w.drillAttempts };
    expect(() => validate(doc(11, answersOnly), { version: 11 })).toThrow(/v11/);
    expect(validate(doc(12, answersOnly), { version: 12 }).drillAttempts).toEqual(w.drillAttempts);
    const dup = { ...blank(), drillAttempts: [...w.drillAttempts!, ...w.drillAttempts!] };
    expect(() => validate(doc(12, dup), { version: 12 })).toThrow(/v12/);
  });

  it("a workspace without drills keeps its older envelope", async () => {
    const back = await readBackup((await exportBackup(blank(), noMedia)).blob);
    expect(back.version).toBeLessThan(12);
    expect(back.workspace.drillAttempts).toBeUndefined();
  });

  it("accepts a drill deck through the background MCP study file request", async () => {
    let workspace: Workspace = { ...blank(), courses: [course("agent-course")] };
    await load();
    await save(workspace);
    const context = {
      get workspace() { return workspace; },
      change: (fn: (current: Workspace) => Workspace) => { workspace = fn(workspace); void save(workspace); },
      notify: () => {},
    };
    const bytes = Buffer.from(body(), "utf8").toString("base64");
    const result = await handleStudyFileRequest({
      kind: "queue-study-file", courseId: "agent-course", requestId: "drill-request-1", name: "recognition-sample.drill.json", bytes,
    }, context);
    expect(result).toMatchObject({ status: "pending" });
    const proposal = workspace.studyFileProposals![0];
    expect(proposal.status === "pending" && proposal.content.kind).toBe("drill");
    expect(usesRecognitionDrill(workspace)).toBe(true);
    expect(stageStudyFile(workspace, "agent-course", "drill-request-1", (proposal as any).content)).toBe(workspace);
  });
});

describe("drill view", () => {
  it("summarizes a deck for import review", () => {
    const html = renderToStaticMarkup(createElement(RecognitionDeckSummary, { deck: deck() }));
    expect(html.replace(/<!-- -->/g, "")).toContain("3 units · 8 question types · 5 with fresh numbers");
    expect(html).toContain("Counting: Stars and bars, Combination (choose a subset), Permutation (ordered arrangement)");
  });

  it("opens on the start control with standing and the method list", async () => {
    const w = await drillWorkspace();
    const file = w.studyFiles![0];
    const html = renderToStaticMarkup(createElement(RecognitionDrill, { file, revision: file.revisions[0], w, change: () => {} }));
    expect(html).toContain("Start recognition drill");
    expect(html).toContain("Most missed: Stars and bars (1)");
    expect(html).toContain("Often mistaken for");
    expect(html).toContain("Combination (choose a subset)</td>");
    expect(html).not.toMatch(/title="/);
  });
});

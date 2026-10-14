import { describe, it, expect } from "vitest";
import {
  accepted,
  normalize,
  makeQuestion,
  createSession,
  attempt,
  schedule,
  numeric,
  matchAllowed,
  gradeActivity,
  scheduleObjective,
} from "./engine";
import { blank, newSet, newCard, defaults } from "./model";
import { backup, validate, merge } from "./storage";
import { importCards, csv } from "./imports";
import { demo } from "./demo";
const c = {
  ...newCard(),
  term: "greeting",
  definition: "你好",
  alternatives: ["您好"],
};
describe("answer authority", () => {
  it("normalizes only configured differences and preserves mathematical signs", () => {
    expect(
      accepted(
        { ...c, definition: "Hello, world!" },
        "  HELLO, world ",
        defaults,
      ),
    ).toBe(true);
    expect(accepted(c, "您好", defaults)).toBe(true);
    expect(accepted(c, "再见", defaults)).toBe(false);
    expect(normalize("-2", defaults)).not.toBe(normalize("2", defaults));
    expect(normalize("2.5", defaults)).not.toBe(normalize("25", defaults));
    expect(normalize("x^2", defaults)).not.toBe(normalize("x2", defaults));
    expect(
      accepted({ ...c, definition: "A" }, "a", { ...defaults, strict: true }),
    ).toBe(false);
  });
  it("rejects incidental prose in numeric responses", () => {
    expect(numeric("27 apples", "27")).toBe(false);
    expect(numeric("27", "27")).toBe(true);
    expect(numeric("", "0")).toBe(false);
    expect(numeric("1.001", "1", 0.01)).toBe(true);
  });
  it.each([
    ["1.1", "1", 0.1],
    ["2.2", "2", 0.2],
    ["0.9", "1", 0.1],
    ["1.8", "2", 0.2],
  ])(
    "accepts the numeric tolerance boundary %s vs %s ± %s",
    (input, expected, tolerance) => {
      expect(numeric(input, expected, tolerance)).toBe(true);
    },
  );
  it("keeps numeric tolerance bounded and zero tolerance exact", () => {
    expect(numeric("1.1000000001", "1", 0.1)).toBe(false);
    expect(numeric("2.21", "2", 0.2)).toBe(false);
    expect(numeric("1", "1", 0)).toBe(true);
    expect(numeric("1.0000000000000002", "1", 0)).toBe(false);
    expect(numeric("1e309", "1", 0.1)).toBe(false);
  });
  it("keeps recognition choices distinct and excludes alternate correct answers", () => {
    const cards = [
      { ...c, definition: "Hello", alternatives: ["hi"] },
      { ...newCard(), term: "a", definition: "HELLO" },
      { ...newCard(), term: "b", definition: "hi" },
      { ...newCard(), term: "c", definition: "Goodbye" },
    ];
    for (let i = 0; i < 100; i++) {
      const q = makeQuestion(cards[0], cards, defaults, "choice");
      expect(q.choices).toContain("Hello");
      expect(q.choices).not.toContain("hi");
      expect(q.choices).not.toContain("HELLO");
      expect(new Set(q.choices.map((x) => normalize(x, defaults))).size).toBe(
        q.choices.length,
      );
    }
  });
  it("uses production for single-card and ambiguous prompts", () => {
    expect(makeQuestion(c, [c], defaults, "choice").kind).toBe("typed");
    const other = { ...c, id: "other", definition: "Hello" };
    const q = makeQuestion(c, [c, other], defaults, "choice");
    expect(q.kind).toBe("typed");
    expect(q.accepted).toContain("Hello");
  });
});
describe("scheduling and durable snapshots", () => {
  it.each(["Flashcards", "Learn"] as const)(
    "preserves a long review interval after an ungraded %s attempt",
    (mode) => {
      const w = blank();
      const set = { ...newSet(), cards: [c] };
      w.sets = [set];
      const q = createSession(w, [set.id], mode, defaults).questions[0];
      expect(q.kind).toBe("flash");
      const a = { ...attempt(q, "known", defaults), time: 1000 };
      const previous = {
        cardId: c.id,
        revision: c.revision,
        correct: 7,
        wrong: 1,
        known: 2,
        streak: 7,
        interval: 90,
        last: 500,
        due: 500 + 90 * 86400000,
      };
      const before = { ...previous };
      for (const response of ["known", "learning", ""]) {
        expect(schedule(previous, { ...a, response })).toEqual({
          ...previous,
          known: previous.known + (response === "known" ? 1 : 0),
          last: a.time,
        });
      }
      expect(previous).toEqual(before);
    },
  );
  it("gives new ungraded cards a first due date without a checked streak or interval", () => {
    const q = makeQuestion(c, [c], defaults, "flash");
    const a = { ...attempt(q, "learning", defaults), time: 1000 };
    expect(schedule(undefined, a)).toMatchObject({
      due: 1000 + 86400000,
      last: 1000,
      correct: 0,
      wrong: 0,
      known: 0,
      streak: 0,
      interval: 0,
    });
  });
  it("separates known from checked success, returns misses sooner, and extends successful intervals", () => {
    const q = makeQuestion(c, [c], defaults, "typed");
    let a = attempt(q, "你好", defaults);
    a.time = 1000;
    let r = schedule(undefined, a);
    expect(r.interval).toBe(1);
    const day = 86400000;
    r = schedule(r, { ...a, time: 1000 + day });
    expect(r.interval).toBe(3);
    r = schedule(r, { ...a, time: 1000 + 4 * day });
    expect(r.interval).toBe(6);
    r = schedule(r, { ...a, correct: false, time: 4000 + 4 * day });
    expect(r.due).toBe(604000 + 4 * day);
    expect(r.streak).toBe(0);
    const known = schedule(undefined, {
      ...a,
      kind: "flash",
      correct: null,
      response: "known",
    });
    expect(known.correct).toBe(0);
    expect(known.known).toBe(1);
    expect(known.streak).toBe(0);
  });
  it("does not compound the interval for correct answers before the card is due (F10)", () => {
    const q = makeQuestion(c, [c], defaults, "typed");
    const a = { ...attempt(q, "你好", defaults), time: 1000 };
    let r = schedule(undefined, a);
    for (const t of [2000, 3000, 4000]) r = schedule(r, { ...a, time: t });
    expect(r).toMatchObject({
      interval: 1,
      streak: 1,
      correct: 4,
      due: 1000 + 86400000,
    });
    // Once due, growth resumes; a miss before the due date still resets.
    r = schedule(r, { ...a, time: 1000 + 86400000 });
    expect(r.interval).toBe(3);
    r = schedule(r, { ...a, correct: false, time: 2000 + 86400000 });
    expect(r).toMatchObject({ interval: 0, streak: 0, wrong: 1 });
  });
  it("preserves response and records manual correction separately", () => {
    const q = makeQuestion(c, [c], defaults, "typed");
    const a = attempt(q, "hi", defaults);
    const corrected = { ...a, override: true };
    expect(corrected.response).toBe("hi");
    expect(corrected.correct).toBe(false);
    expect(schedule(undefined, corrected).correct).toBe(1);
  });
  it("does not mutate source cards and binds sessions to revision snapshots", () => {
    const w = blank();
    const s = newSet();
    s.cards = [c];
    w.sets = [s];
    const session = createSession(w, [s.id], "Flashcards", defaults);
    s.cards[0] = { ...c, definition: "changed", revision: 2 };
    expect(session.questions[0].expected).toBe("你好");
    expect(session.questions[0].card.revision).toBe(1);
  });
  it("allows equivalent matches only when remaining tiles stay solvable", () => {
    const w = blank();
    const set = newSet();
    set.cards = [
      ["A", "X"],
      ["A", "Y"],
      ["B", "Y"],
    ].map(([term, definition]) => ({ ...newCard(), term, definition }));
    w.sets = [set];
    const s = createSession(w, [set.id], "Match", defaults);
    const ax = s.questions.find((q) => q.prompt === "A" && q.expected === "X")!;
    const by = s.questions.find((q) => q.prompt === "B")!;
    for (const q of s.questions)
      expect(matchAllowed(s, q.id + ":p", q.id + ":a")).toBe(true);
    const ay = s.questions.find((q) => q.prompt === "A" && q.expected === "Y")!;
    s.matched = [ay.id + ":p", ay.id + ":a"];
    expect(matchAllowed(s, ax.id + ":p", by.id + ":a")).toBe(false);
  });
});
describe("import and complete backup boundaries", () => {
  it("restores adaptive sessions after their question queue grows", () => {
    const w = demo();
    const s = createSession(w, [w.sets[0].id], "Learn", defaults);
    s.questions.push(
      makeQuestion(s.questions[0].card, w.sets[0].cards, defaults, "typed"),
    );
    w.sessions = [s];
    expect(validate(backup(w))).toEqual(w);
  });
  it("roundtrips CSV quotes, newlines, separators and languages", () => {
    const cards = [
      { ...c, term: 'He said "Hi", then left', definition: "line 1\nline 2" },
      { ...c, id: "second", term: "你好", definition: "Hello" },
    ];
    const result = importCards(csv(cards), ",", true);
    expect(result.map((x) => [x.term, x.definition])).toEqual(
      cards.map((x) => [x.term, x.definition]),
    );
    expect(() => importCards("one", ",", false)).toThrow();
    expect(() => importCards('"one,two', ",", false)).toThrow();
  });
  it("validates nested history, images and schema before mutation", () => {
    const w = demo();
    const s = createSession(w, [w.sets[0].id], "Test", defaults);
    s.attempts = [attempt(s.questions[0], "bad", defaults)];
    w.sessions = [s];
    w.sets[0].cards[0].termImage = "data:image/png;base64,aGVsbG8=";
    expect(validate(JSON.parse(JSON.stringify(backup(w))))).toEqual(w);
    const invalid = backup(w);
    invalid.workspace.sessions[0].options.count = -1;
    expect(() => validate(invalid)).toThrow();
    expect(() =>
      validate({ format: "lumen-backup", version: 4, workspace: blank() }),
    ).toThrow();
  });
  it("refuses overlapping IDs and merges a complete empty-profile restore", () => {
    const w = demo();
    expect(merge(blank(), validate(backup(w)))).toEqual(w);
    expect(() => merge(w, w)).toThrow(/overlaps/);
  });
});

describe("course evidence and review", () => {
  it("grades production centrally and keeps prose pending", () => {
    const a = demo().courses[0].objectives[0].activity;
    expect(gradeActivity(a, "27").correct).toBe(true);
    expect(gradeActivity(a, "27 apples").correct).toBe(false);
    expect(
      gradeActivity({ ...a, kind: "argument" }, "A good claim").correct,
    ).toBe(null);
  });
  it("schedules objective practice separately from reading and preserves missed response timing", () => {
    const first = scheduleObjective([], "objective", true, 1000);
    expect(first.reviewDue).toBe(86401000);
    const history = [
      {
        id: "ev",
        courseId: "course",
        objectiveId: "objective",
        response: "27",
        time: 1000,
        correct: true,
        feedback: "Correct",
        ...first,
      },
    ];
    expect(
      scheduleObjective(history, "objective", true, 2000).reviewInterval,
    ).toBe(1);
    const second = scheduleObjective(history, "objective", true, 86401000);
    expect(second.reviewInterval).toBe(3);
    expect(scheduleObjective(history, "objective", false, 2000).reviewDue).toBe(
      602000,
    );
    expect(scheduleObjective(history, "objective", null, 2000)).toEqual({});
  });
});
import { shuffled, lockedSetTest, ownsShortcutKeys } from "./engine";
describe("U1 helpers", () => {
  it("shuffles with Fisher–Yates without mutating the input", () => {
    const input = [1, 2, 3, 4];
    // random() = 0 swaps each position with index 0: [1,2,3,4] → [4,2,3,1] → [3,2,4,1] → [2,3,4,1]
    expect(shuffled(input, () => 0)).toEqual([2, 3, 4, 1]);
    expect(input).toEqual([1, 2, 3, 4]);
    // random() just below 1 keeps every element in place.
    expect(shuffled(input, () => 0.999)).toEqual([1, 2, 3, 4]);
    expect(shuffled([], () => 0)).toEqual([]);
  });
  it("produces every permutation of three items about equally often", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const counts: Record<string, number> = {};
    for (let i = 0; i < 6000; i++) {
      const k = shuffled(["a", "b", "c"], rand).join("");
      counts[k] = (counts[k] || 0) + 1;
    }
    expect(Object.keys(counts)).toHaveLength(6);
    for (const n of Object.values(counts))
      expect(Math.abs(n - 1000)).toBeLessThan(150);
  });
  it("locks only an unsubmitted set test with questions", () => {
    const w = demo();
    const t = createSession(w, [w.sets[0].id], "Test", defaults);
    expect(lockedSetTest(t)).toBe(true);
    expect(lockedSetTest({ ...t, done: true })).toBe(false);
    expect(lockedSetTest({ ...t, questions: [] })).toBe(false);
    expect(lockedSetTest({ ...t, mode: "Write" })).toBe(false);
    expect(lockedSetTest(undefined)).toBe(false);
  });
  it("leaves Space and digits to focused buttons, links and fields", () => {
    for (const tagName of ["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA"])
      expect(ownsShortcutKeys({ tagName })).toBe(true);
    expect(ownsShortcutKeys({ tagName: "DIV", isContentEditable: true })).toBe(
      true,
    );
    expect(ownsShortcutKeys({ tagName: "BODY" })).toBe(false);
    expect(ownsShortcutKeys({ tagName: "MAIN" })).toBe(false);
    expect(ownsShortcutKeys(null)).toBe(false);
  });
});
describe("U2 grading edge cases", () => {
  it("strips trailing sentence marks even with digits or hyphens inside (F11)", () => {
    expect(
      accepted({ ...c, definition: "well-being" }, "well-being.", defaults),
    ).toBe(true);
    expect(
      accepted({ ...c, definition: "Chapter 3." }, "chapter 3", defaults),
    ).toBe(true);
    // Signs, decimals and operators inside the answer stay meaningful.
    expect(normalize("-2", defaults)).not.toBe(normalize("2", defaults));
    expect(normalize("2.5", defaults)).not.toBe(normalize("25", defaults));
    expect(normalize("2.", defaults)).not.toBe(normalize("2", defaults));
    expect(
      accepted({ ...c, definition: "well-being" }, "well-being.", {
        ...defaults,
        punctuation: false,
      }),
    ).toBe(false);
  });
  it("compares code output ignoring CRLF and trailing whitespace (F12)", () => {
    const code = {
      id: "a",
      title: "Trace",
      kind: "code" as const,
      prompt: "What prints?",
      answer: "Hello\n",
      explanation: "",
      hint: "",
      sourceId: "s",
    };
    expect(gradeActivity(code, "Hello").correct).toBe(true);
    expect(
      gradeActivity({ ...code, answer: "1\r\n2\r\n" }, "1\n2").correct,
    ).toBe(true);
    expect(
      gradeActivity({ ...code, answer: "1\n2" }, "1  \r\n2\r\n").correct,
    ).toBe(true);
    // Indentation inside output and line order still matter.
    expect(gradeActivity({ ...code, answer: "a\n  b" }, "a\nb").correct).toBe(
      false,
    );
    expect(gradeActivity({ ...code, answer: "1\n2" }, "2\n1").correct).toBe(
      false,
    );
  });
  it("rejects a backup whose number activity has a non-numeric answer (F13)", () => {
    const w = demo();
    expect(validate(JSON.parse(JSON.stringify(backup(w))))).toEqual(w);
    const bad = JSON.parse(JSON.stringify(backup(w)));
    const objective = bad.workspace.courses
      .flatMap((x: any) => x.objectives)
      .find((o: any) => o.activity.kind === "number");
    objective.activity.answer = "abc";
    expect(() => validate(bad)).toThrow();
    const unknown = JSON.parse(JSON.stringify(backup(w)));
    unknown.workspace.courses[0].objectives[0].activity.script = "alert(1)";
    expect(() => validate(unknown)).toThrow();
  });
});

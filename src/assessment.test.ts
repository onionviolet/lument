import { describe, it, expect } from "vitest";
import { blank, id, type AIProvider, newCard, newSet, defaults } from "./model";
import {
  activeTest,
  answerRun,
  blankFor,
  checkPractice,
  demand,
  disclose,
  gradeChoice,
  markTestRubric,
  missedItems,
  newItem,
  questionReview,
  recordSourceReview,
  ruleFor,
  saveCollection,
  startRun,
  submitRun,
  validateItem,
  type ChoiceItem,
  type QuestionCollection,
} from "./assessment";
import { backup, merge, validate } from "./storage";
import { exportBackup, needsModel2, readBackup } from "./backup";
import { currentMissed, runLines } from "./emt";
import { acceptArtifact, buildPayload, makeArtifact, parseDraft } from "./ai";
import { createSession, gradeActivity } from "./engine";
function fixture() {
  const w = blank();
  w.sources = [
    {
      id: "source",
      title: "Color signals",
      location: "synthetic",
      author: "Original fixture",
      kind: "text",
      current: "r1",
      missing: false,
      revisions: [
        {
          id: "r1",
          text: "Blue and green are cool colors. Red is warm.",
          original: "Blue and green are cool colors. Red is warm.",
          name: "colors.txt",
          modified: 1,
          created: 1,
        },
      ],
    },
  ];
  const source = {
    id: "source",
    revision: "r1",
    title: "Color signals",
    excerpt: w.sources[0].revisions[0].text,
  };
  const q: ChoiceItem = {
    ...newItem(source),
    id: "one",
    prompt: "Which listed color is warm?",
    options: [
      { id: "red", text: "Red", rationale: "The passage calls red warm." },
      { id: "blue", text: "Blue", rationale: "The passage calls blue cool." },
    ],
    key: ["red"],
    explanation: "Red is warm in this original fixture.",
    hints: ["Find the word warm."],
  };
  const multi: ChoiceItem = {
    ...structuredClone(q),
    id: "multi",
    prompt: "Which listed colors are cool?",
    format: "multiple-response",
    options: [
      ...q.options,
      { id: "green", text: "Green", rationale: "Green is also cool." },
    ],
    key: ["blue", "green"],
  };
  const c: QuestionCollection = {
    id: "collection",
    title: "Signals",
    items: [q, multi],
    updated: 1,
  };
  return { w: saveCollection(w, c), c, q, multi };
}
describe("assessment release invariants", () => {
  it("keeps written exam answers pending until the learner saves a rubric mark", async () => {
    let { w, c, q } = fixture();
    const written = {
      ...blankFor("short-answer", q.source),
      prompt: "Explain why red is the answer.",
      options: [{ id: "warm", text: "Red is warm.", rationale: "" }],
      key: ["warm"],
      explanation: "The source calls red warm.",
    };
    c = { ...c, items: [q, written] };
    w = startRun(saveCollection(w, c), c, "test", c.items, 0, 100);
    const runId = w.assessmentRuns!.at(-1)!.id;
    const text = "Red belongs to the warm colors.";
    expect(() => answerRun(w, runId, written.id, [text, "#marked", "warm"], 101))
      .toThrow(/after submitting/);
    w = answerRun(w, runId, q.id, ["red"], 101);
    w = answerRun(w, runId, written.id, [text], 102);
    w = submitRun(w, runId, 103);
    const pending = w.assessmentRuns!.at(-1)!;
    expect(pending).toMatchObject({ score: 1, denominator: 1, submitted: 103 });
    expect(runLines(w, pending)[1]).toMatchObject({ pending: true, answered: true });
    expect(currentMissed(w, runLines(w, pending))).toEqual([]);
    expect(w.questionAttempts).toHaveLength(1);
    expect(() => answerRun(w, runId, written.id, ["changed"], 104)).toThrow(/closed/);
    w = (await readBackup((await exportBackup(w)).blob)).workspace;
    w = markTestRubric(w, runId, written.id, ["warm"], 105);
    const settled = w.assessmentRuns!.at(-1)!;
    expect(settled).toMatchObject({ score: 2, denominator: 2, submitted: 103 });
    expect(settled.responses[written.id]).toEqual([text]);
    expect(w.questionAttempts!.at(-1)).toMatchObject({
      response: [text, "#marked", "warm"], correct: true, assistance: "unknown",
    });
    expect(questionReview(w, written).independent).toBe(0);
    expect(() => markTestRubric(w, runId, written.id, [], 106)).toThrow(/no longer/);
    expect((await readBackup((await exportBackup(w)).blob)).workspace.assessmentRuns)
      .toEqual(w.assessmentRuns);
  });
  it.each(["hint", "reveal"] as const)(
    "preserves the future due date and independent streak after %s-assisted success",
    (kind) => {
      let { w, c, q } = fixture();
      const day = 86400000;
      // Answer each review on its due date; early answers no longer grow the interval.
      let time = 100;
      for (let i = 0; i < 7; i++) {
        if (i) time = Math.max(time, questionReview(w, q, time).due);
        w = startRun(w, c, "practice", [q], 0, time);
        const runId = w.assessmentRuns!.at(-1)!.id;
        w = answerRun(w, runId, q.id, ["red"], time + 1);
        w = checkPractice(w, runId, q.id, time + 2);
        w = submitRun(w, runId, time + 3);
      }
      time += day;
      const before = questionReview(w, q, time);
      expect(before).toMatchObject({ interval: 96, streak: 7, independent: 7 });
      expect(before.due).toBeGreaterThan(time + day);
      w = startRun(w, c, "practice", [q], 0, time);
      const runId = w.assessmentRuns!.at(-1)!.id;
      w = disclose(w, runId, q.id, kind, time + 1);
      w = answerRun(w, runId, q.id, ["red"], time + 2);
      w = checkPractice(w, runId, q.id, time + 3);
      expect(w.questionAttempts!.at(-1)).toMatchObject({
        correct: true,
        assistance: kind === "hint" ? "assisted" : "revealed",
      });
      expect(questionReview(w, q, time + 3)).toMatchObject({
        due: before.due,
        interval: before.interval,
        streak: before.streak,
        independent: before.independent,
        isDue: false,
      });
    },
  );
  it("rejects unsupported formats/rules and ambiguous keys/options before content mutation", () => {
    const { w, c, q } = fixture();
    const before = structuredClone(w);
    for (const bad of [
      { ...q, prompt: " " },
      { ...q, format: "code" },
      { ...q, rule: "partial" },
      { ...q, key: [] },
      { ...q, key: ["absent"] },
      { ...q, key: ["red", "blue"] },
      { ...q, options: [q.options[0], { ...q.options[1], text: "  RED  " }] },
      { ...q, options: [q.options[0]] },
    ])
      expect(() =>
        saveCollection(w, { ...c, items: [bad as ChoiceItem] }),
      ).toThrow();
    expect(w).toEqual(before);
    expect(() => validateItem({ ...q, executable: "evil" })).toThrow();
    expect(gradeChoice(q, ["red"])).toBe(true);
    expect(() => gradeChoice(q, ["red", "red"])).toThrow();
  });
  it("uses exact set equality and stable identities across order changes", () => {
    const { multi, q, w, c } = fixture();
    expect(gradeChoice(multi, ["green", "blue"])).toBe(true);
    expect(gradeChoice(multi, ["blue"])).toBe(false);
    expect(gradeChoice(multi, ["red", "blue", "green"])).toBe(false);
    const reordered = { ...q, options: [...q.options].reverse() };
    expect(demand(reordered)).toBe(demand(q));
    const edited = saveCollection(w, { ...c, items: [reordered, multi] });
    expect(edited.questionCollections![0].items[0].key).toEqual(["red"]);
  });
  it("preserves wrong/retry/reveal independently and excludes assisted success from demonstration", () => {
    let { w, c, q } = fixture();
    w = startRun(w, c, "practice", [q], 0, 100);
    const r = w.assessmentRuns![0];
    w = answerRun(w, r.id, q.id, ["blue"], 101);
    w = checkPractice(w, r.id, q.id, 102);
    w = disclose(w, r.id, q.id, "hint", 103);
    w = answerRun(w, r.id, q.id, ["red"], 104);
    w = checkPractice(w, r.id, q.id, 105);
    expect(
      w.questionAttempts!.map((a) => [a.response, a.correct, a.assistance]),
    ).toEqual([
      [["blue"], false, "none"],
      [["red"], true, "assisted"],
    ]);
    expect(questionReview(w, q, 105)).toMatchObject({
      independent: 0,
      streak: 0,
    });
    w = disclose(w, r.id, q.id, "reveal", 106);
    w = checkPractice(w, r.id, q.id, 107);
    expect(w.questionAttempts!.at(-1)!.assistance).toBe("revealed");
    expect(validate(backup(w))).toEqual(w);
  });
  it("withholds test grading until submission and freezes historical score/misses against edits", () => {
    let { w, c, q, multi } = fixture();
    w = startRun(w, c, "test", [q, multi], 2, 100);
    const r = w.assessmentRuns![0];
    w = answerRun(w, r.id, q.id, ["red"], 101);
    w = answerRun(w, r.id, multi.id, ["blue"], 102);
    expect(w.questionAttempts || []).toHaveLength(0);
    expect(activeTest(w)).toBeDefined();
    expect(() => disclose(w, r.id, q.id, "reveal")).toThrow();
    expect(() => saveCollection(w, c)).toThrow();
    w = validate(backup(w));
    w = submitRun(w, r.id, 103);
    const settled = structuredClone(w.assessmentRuns![0]),
      raw = structuredClone(w.questionAttempts);
    expect(settled).toMatchObject({ score: 1, denominator: 2 });
    expect(missedItems(w, settled).map((q) => q.id)).toEqual(["multi"]);
    w = saveCollection(w, {
      ...c,
      items: [
        { ...q, key: ["blue"] },
        { ...multi, key: ["red"], format: "single-choice" },
      ],
    });
    expect(w.questionAttempts).toEqual(raw);
    expect(w.assessmentRuns![0]).toEqual(settled);
    expect(missedItems(w, settled)[0].key).toEqual(["blue", "green"]);
    expect(questionReview(w, w.questionCollections![0].items[0])).toMatchObject(
      { streak: 0, independent: 0, isDue: true },
    );
  });
  it("retains citation-only compatibility but resets substantive demand; timed run closes on expired response", () => {
    let { w, c, q } = fixture();
    w = startRun(w, c, "practice", [q], 0, 100);
    const r = w.assessmentRuns![0];
    w = answerRun(w, r.id, q.id, ["red"], 101);
    w = checkPractice(w, r.id, q.id, 102);
    w = submitRun(w, r.id, 103);
    expect(questionReview(w, q, 103)).toMatchObject({
      streak: 1,
      isDue: false,
      independent: 1,
    });
    expect(questionReview(w, q, 86400103).isDue).toBe(true);
    w.sources[0].revisions.push({ ...w.sources[0].revisions[0], id: "r2" });
    const corrected = { ...q, source: { ...q.source, revision: "r2" } };
    w = saveCollection(w, { ...c, items: [corrected] });
    expect(questionReview(w, corrected, 104).streak).toBe(1);
    expect(
      questionReview(w, { ...corrected, prompt: "New demand" }, 104).streak,
    ).toBe(0);
    w = startRun(w, c, "test", [q], 1, 200);
    const test = w.assessmentRuns!.at(-1)!;
    w = answerRun(w, test.id, q.id, ["red"], 60200);
    expect(w.assessmentRuns!.at(-1)).toMatchObject({
      score: 0,
      submitted: 60200,
    });
  });
  it("extends exact old/new recovery and rejects malformed historical grading and overlaps", () => {
    let { w, c, q } = fixture();
    const set = newSet("Old cards");
    set.cards = [{ ...newCard(), term: "Old", definition: "Meaning" }];
    w.sets = [set];
    w.sessions = [createSession(w, [set.id], "Write", defaults)];
    w = startRun(w, c, "test", [q]);
    w = answerRun(w, w.assessmentRuns![0].id, q.id, ["red"]);
    w = submitRun(w, w.assessmentRuns![0].id);
    expect(validate(backup(w))).toEqual(w);
    expect(merge(blank(), validate(backup(w)))).toEqual(w);
    expect(validate(backup(blank()))).toEqual(blank());
    const badDraft = {
      ...w,
      questionDrafts: [
        {
          id: "draft",
          collectionId: "collection",
          body: '{"items":null}',
          updated: 1,
        },
      ],
    };
    expect(() => validate(backup(badDraft))).toThrow();
    const broken = backup(structuredClone(w));
    broken.workspace.questionAttempts![0].correct = false;
    expect(() => validate(broken)).toThrow();
    expect(() => merge(w, w)).toThrow();
    const old = blank();
    expect(merge(old, w).sets[0]).toEqual(set);
    expect(w.sessions[0].questions[0].card.term).toBe("Old");
    expect(
      gradeActivity(
        {
          id: id(),
          title: "N",
          kind: "number",
          prompt: "2",
          answer: "2",
          explanation: "numeric",
          hint: "retry",
          sourceId: "s",
        },
        "2",
      ).correct,
    ).toBe(true);
    expect(
      gradeActivity(
        {
          id: id(),
          title: "P",
          kind: "code",
          prompt: "print",
          answer: "2",
          explanation: "exact",
          hint: "retry",
          sourceId: "s",
        },
        "3",
      ).correct,
    ).toBe(false);
    expect(
      gradeActivity(
        {
          id: id(),
          title: "A",
          kind: "argument",
          prompt: "compare",
          answer: "",
          explanation: "pending",
          hint: "retry",
          sourceId: "s",
        },
        "argument",
      ).correct,
    ).toBeNull();
  });
  it("carries recent feedback across runs without disclosing test keys, and expires after a day", () => {
    let { w, c, q } = fixture();
    w = startRun(w, c, "practice", [q], 0, 100);
    let run = w.assessmentRuns!.at(-1)!;
    w = disclose(w, run.id, q.id, "reveal", 101);
    w = submitRun(w, run.id, 102);
    w = startRun(w, c, "test", [q], 0, 103);
    run = w.assessmentRuns!.at(-1)!;
    expect(run.events.map((e) => e.kind)).toEqual(["prior-exposure"]);
    w = answerRun(w, run.id, q.id, ["red"], 104);
    w = submitRun(w, run.id, 105);
    expect(w.questionAttempts!.at(-1)!.assistance).toBe("assisted");
    expect(questionReview(w, q).independent).toBe(0);
    expect(validate(backup(w))).toEqual(w);
    w = startRun(w, c, "test", [q], 0, 86400106);
    run = w.assessmentRuns!.at(-1)!;
    expect(run.events).toHaveLength(0);
    w = answerRun(w, run.id, q.id, ["red"], 86400107);
    w = submitRun(w, run.id, 86400108);
    expect(w.questionAttempts!.at(-1)!.assistance).toBe("none");
  });
  it("does not renew disclosure expiry by merely opening another practice run", () => {
    let { w, c, q } = fixture();
    w = startRun(w, c, "practice", [q], 0, 100);
    w = disclose(w, w.assessmentRuns!.at(-1)!.id, q.id, "reveal", 101);
    w = startRun(w, c, "practice", [q], 0, 86400100);
    expect(w.assessmentRuns!.at(-1)!.events.map((e) => e.kind)).toEqual(["prior-exposure"]);
    // Persisted markers describe earlier feedback; opening a run exposes no key.
    w = validate(backup(w));
    w = startRun(w, c, "practice", [q], 0, 86400101);
    const run = w.assessmentRuns!.at(-1)!;
    expect(run.events).toHaveLength(0);
    w = answerRun(w, run.id, q.id, ["red"], 86400102);
    w = checkPractice(w, run.id, q.id, 86400103);
    expect(w.questionAttempts!.at(-1)!.assistance).toBe("none");
  });
  it("carries only matching, recently disclosed demands in new session order", () => {
    let { w, c, q } = fixture();
    const edited = { ...q, id: "edited" };
    const future = { ...q, id: "future" };
    const unseen = { ...q, id: "unseen" };
    const second = { ...q, id: "second" };
    w = startRun(w, c, "practice", [q, edited, future, unseen, second], 0, 100);
    const runId = w.assessmentRuns!.at(-1)!.id;
    for (const item of [q, edited, second]) w = disclose(w, runId, item.id, "reveal", 110);
    w = disclose(w, runId, future.id, "reveal", 125);
    w = startRun(w, c, "practice", [second, future, { ...edited, prompt: "A different demand?" }, unseen, q], 0, 120);
    expect(w.assessmentRuns!.at(-1)!.events.map(event => event.itemId)).toEqual([second.id, q.id]);
  });
  it("accepts reviewed generation into the same objects with zero attempts and exact source context", () => {
    const { w } = fixture();
    const p: AIProvider = {
      id: "fixture",
      name: "Fixture",
      endpoint: "http://127.0.0.1:8080/",
      model: "fixture",
      adapter: "openai",
      locality: "device",
      capabilities: ["text", "structured"],
      enabled: true,
      permitted: true,
      contextChars: 50000,
      cost: 0,
      quality: 1,
      latency: 1,
    };
    const s = w.sources[0],
      context = [
        {
          kind: "source" as const,
          id: s.id,
          title: s.title,
          revision: "r1",
          text: s.revisions[0].text,
        },
      ];
    const body = JSON.stringify({
      title: "Generated",
      items: [
        {
          prompt: "Which color is warm?",
          format: "single-choice",
          options: [
            { id: "a", text: "Red", rationale: "Warm" },
            { id: "b", text: "Blue", rationale: "Cool" },
          ],
          key: ["a"],
          rule: "exact-set-v1",
          hints: ["Read warm"],
          explanation: "Red",
          sourceId: s.id,
        },
      ],
    });
    const a = {
      ...makeArtifact(p, "assessment", context, "1 question", body),
      status: "reviewed" as const,
    };
    const result = parseDraft(a);
    expect(result.type).toBe("assessment");
    const next = acceptArtifact({ ...w, artifacts: [a] }, a);
    // Generated questions are drafts: they wait in an authoring draft, not a collection.
    expect(next.questionCollections).toHaveLength(1);
    expect(next.questionDrafts).toHaveLength(1);
    expect(next.questionAttempts).toBeUndefined();
    const generated = JSON.parse(next.questionDrafts![0].body).items[0];
    expect(generated.source.excerpt).toBe(context[0].text);
    expect(generated.meta).toMatchObject({ status: "draft", keyOrigin: "agent" });
    expect(validate(backup(next))).toEqual(next);
    expect(() =>
      buildPayload(p, "assessment", context, "", "guided", "assessment"),
    ).toThrow();
  });
});

describe("delegated source review", () => {
  const reviewItem = () => ({
    ...newItem({ id: "s", revision: "r", title: "Test source", excerpt: "Alpha" }),
    prompt: "Output?",
    options: [{ id: "a", text: "Alpha\n Beta", rationale: "Literal output." }],
    key: ["a"],
    format: "exact-text" as const,
    rule: ruleFor("exact-text"),
    meta: { status: "draft" as const, keyOrigin: "agent" as const },
  });
  it("retains agent provenance and refuses unrecorded promotion", () => {
    expect(() =>
      validateItem({ ...reviewItem(), meta: { status: "reviewed", keyOrigin: "agent" } }),
    ).toThrow(/source review/);
    const q = recordSourceReview(reviewItem(), "Codex", "2026-10-25", "Compared key and alternatives with source");
    expect(q.meta?.keyOrigin).toBe("agent");
    expect(validateItem(q)).toBe(q);
    for (const patch of [{ prompt: "Changed" }, { key: ["b"] }, { explanation: "Changed" }, { source: { ...q.source, excerpt: "Changed" } }])
      expect(() => validateItem({ ...q, ...patch })).toThrow();
    expect(() => validateItem({ ...q, meta: { ...q.meta, status: "verified" } })).toThrow();
  });
  it("preserves exact spacing, case and embedded newlines, while accepting CRLF", () => {
    const q = reviewItem();
    expect(gradeChoice(q, ["Alpha\n Beta"])).toBe(true);
    expect(gradeChoice(q, ["Alpha\r\n Beta"])).toBe(true);
    for (const text of ["alpha\n Beta", "Alpha Beta", "Alpha\nBeta", " Alpha\n Beta", "Alpha\n Beta\n"])
      expect(gradeChoice(q, [text])).toBe(false);
  });
  it("exports exact output through the newer backup envelope even without metadata", () => {
    const q: any = reviewItem();
    delete q.meta;
    expect(needsModel2({ ...blank(), questionCollections: [{ id: "c", title: "Output", items: [q], updated: 1 }] })).toBe(true);
  });
});

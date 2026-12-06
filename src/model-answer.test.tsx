import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { exportBackup, readBackup } from "./backup";
import {
  answerKey,
  guideSheetProblems,
  importGuide,
  itemStanding,
  itemView,
  MODEL_ANSWER_MAX,
  modelKey,
  modelResponse,
  policyFor,
  progressFor,
  readAnswer,
  readModelState,
  recordAttempt,
  revealModelAnswer,
  saveProgress,
  savePolicy,
  suggestedMark,
  toggleModelPart,
  usesModelAnswer,
  usesPatternTable,
  validateGuideWorkspace,
  writeAnswer,
} from "./guide";
import { blank, type Workspace } from "./model";
import { ModelAnswerWidget } from "./ModelAnswerWidget";
import { merge } from "./storage";
import { modelAnswerProblem, renderStudySheetHtml, type ModelAnswer, type StudySheet } from "./study-sheet";
import { buildZip } from "./zip";

const T0 = Date.UTC(2026, 11, 5, 12);
const noMedia = async () => undefined;
const model = (): ModelAnswer => ({
  text: "SYNTHETIC: Judicial review lets courts void laws that conflict with the constitution.\n\nIt rests on Marbury, a case about a late commission.",
  checklist: ["Names judicial review", "Cites a case such as Marbury", "States the constitutional limit on legislatures"],
});
const sheet = (modelAnswer: ModelAnswer | null = model()): StudySheet => ({
  schema: "lumen-study-sheet-2",
  id: "synthetic-short-answer",
  title: "SYNTHETIC short answer guide",
  source: { label: "SYNTHETIC source" },
  styles: [{ id: "s1", name: "Short answers", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [
    {
      id: "M1",
      style: "s1",
      prompt: "Explain judicial review in two sentences.",
      steps: ["Define it.", "Name the case."],
      teach: "Say what it is, then where it comes from.",
      ref: { label: "M1" },
      ...(modelAnswer ? { modelAnswer } : {}),
    },
  ],
});
const guideWith = (s = sheet()) => importGuide(blank(), s, { now: T0 }).workspace;
const withWidgets = (w: Workspace, entries: Record<string, string[]>) => {
  const g = w.guides![0];
  return saveProgress(w, g, (p) => ({ widgets: { ...p.widgets, ...Object.fromEntries(Object.entries(entries).map(([k, v]) => [k.replace("@", g.current + "/M1"), v])) } }), T0);
};
const manifestZip = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("model answer validation", () => {
  it("accepts a good block and requires schema 2", () => {
    expect(guideSheetProblems(sheet())).toEqual([]);
    expect(guideSheetProblems({ ...sheet(), schema: "lumen-study-sheet-1" }).join()).toContain("modelAnswer needs schema");
  });
  it("refuses malformed blocks", () => {
    const m = model();
    const bad: unknown[] = [
      { ...m, text: "  " },
      { ...m, text: "x".repeat(4001) },
      { ...m, text: 3 },
      { ...m, checklist: [] },
      { ...m, checklist: Array.from({ length: 9 }, () => "part") },
      { ...m, checklist: ["ok", " "] },
      { ...m, checklist: ["x".repeat(201)] },
      { ...m, checklist: ["ok", 4] },
      { ...m, checklist: "part" },
      { ...m, extra: 1 },
      { text: "only text" },
      "answer",
      [],
      null,
    ];
    for (const b of bad) expect(modelAnswerProblem(b), JSON.stringify(b)).toBeTruthy();
    for (const b of bad.filter((x) => x !== null)) expect(guideSheetProblems(sheet(b as ModelAnswer)).length, JSON.stringify(b)).toBeGreaterThan(0);
  });
  it("is refused on collected work and beside a key", () => {
    const s = sheet();
    s.questions[0] = { id: "M1", style: "s1", prompt: "Collected.", steps: [], teach: "", ref: { label: "M1" }, collected: true, modelAnswer: model() };
    expect(guideSheetProblems(s).join()).toContain("collected work is never keyed");
    const keyed = sheet();
    keyed.questions[0].check = { kind: "text", accepted: ["x"], key: "computed" };
    expect(guideSheetProblems(keyed).join()).toContain("self-marked");
  });
  it("fits a restored guide only when valid", () => {
    const w = guideWith();
    expect(() => validateGuideWorkspace(w)).not.toThrow();
    const broken = structuredClone(w);
    broken.guides![0].revisions[0].sheet.questions[0].modelAnswer!.checklist = [];
    expect(() => validateGuideWorkspace(broken)).toThrow(/guide sheet/);
  });
  it("prints the model answer and parts in the answers section only", () => {
    const html = renderStudySheetHtml(sheet());
    const [questions, answers] = html.split("Answers and worked steps");
    expect(questions).not.toContain("Judicial review lets courts");
    expect(questions).toContain("Your answer:");
    expect(answers).toContain("Judicial review lets courts");
    expect(answers).toContain("Cites a case such as Marbury");
  });
});

describe("model answer state", () => {
  const m = model();
  it("reveals once, ticks and unticks parts, and ignores stale entries", () => {
    expect(toggleModelPart(m, [], 0)).toEqual([]);
    let s = revealModelAnswer(m, []);
    expect(s).toEqual(["shown"]);
    s = toggleModelPart(m, s, 2);
    s = toggleModelPart(m, s, 0);
    expect(s).toEqual(["shown", "t:0", "t:2"]);
    expect(toggleModelPart(m, s, 9)).toEqual(s);
    expect(revealModelAnswer(m, s)).toEqual(s);
    expect(toggleModelPart(m, s, 0)).toEqual(["shown", "t:2"]);
    expect(readModelState(m, ["shown", "t:7", "t:1", "junk", "t:-1"])).toEqual({ shown: true, ticked: [1] });
    expect(readModelState(m, ["t:1"])).toEqual({ shown: false, ticked: [1] });
  });
  it("only suggests a mark from the ticks", () => {
    expect(suggestedMark(m, readModelState(m, ["shown", "t:0", "t:1"]))).toBe(false);
    expect(suggestedMark(m, readModelState(m, ["shown", "t:0", "t:1", "t:2"]))).toBe(true);
    expect(modelResponse(m, readModelState(m, ["shown", "t:2"]))).toEqual(["States the constitutional limit on legislatures"]);
  });
  it("stores a typed answer in entries inside the stored widget limit and caps it", () => {
    const text = "word ".repeat(600);
    const chunks = writeAnswer(text);
    expect(chunks.length).toBeLessThanOrEqual(10);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(readAnswer(chunks)).toBe(text.slice(0, MODEL_ANSWER_MAX));
    expect(writeAnswer("")).toEqual([]);
    expect(readAnswer(undefined)).toBe("");
    const mixed = "答".repeat(150) + "😀".repeat(40);
    expect(readAnswer(writeAnswer(mixed))).toBe(mixed);
    expect(writeAnswer(mixed).every((c) => c.length <= 200)).toBe(true);
  });
});

describe("model answer widget", () => {
  const render = (saved: string[], draft = "") =>
    renderToStaticMarkup(<ModelAnswerWidget id="M1" model={model()} draft={draft} saved={saved} onDraft={() => {}} onState={() => {}} onMark={() => {}} />);
  it("keeps the model answer out of the page until it is revealed", () => {
    const html = render([], "my words");
    expect(html).toContain("Your answer to M1");
    expect(html).toContain("my words");
    expect(html).toContain("Reveal model answer for M1");
    expect(html).not.toContain("Judicial review lets courts");
    expect(html).not.toContain("Marbury");
    expect(html).not.toContain("Mark yourself");
    expect(html).toContain(`maxLength="${MODEL_ANSWER_MAX}"`);
    expect(html).toContain("8 of 2000 characters");
    // The live region is in the page, empty, before the answer is revealed.
    expect(html).toMatch(/<p role="status" class="muted small guide-model-status"><\/p>/);
  });
  it("shows the model answer, the checklist with saved ticks and a suggestion that is not the mark", () => {
    const html = render(["shown", "t:0", "t:1"]);
    expect(html).toContain("Judicial review lets courts");
    expect(html).toContain("a late commission");
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(html.match(/checked=""/g)).toHaveLength(2);
    expect(html).toContain("2 of 3 required parts ticked. Suggestion: I missed it. The mark is yours.");
    expect(html).toContain("Mark yourself:");
    expect(html).toContain('aria-label="I had it for M1"');
    expect(html).toContain('aria-label="I missed it for M1, suggested"');
    expect(render(["shown", "t:0", "t:1", "t:2"])).toContain("Suggestion: I had it.");
  });
});

describe("model answer self-mark path", () => {
  it("records the learner's own mark, not the suggestion, and the history and standing use it", () => {
    const w0 = withWidgets(guideWith(), { "@#model": ["shown", "t:0", "t:1"] });
    const g = w0.guides![0];
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w0, g), progressFor(w0, g));
    expect(view.modelAnswer).toEqual(model());
    const st = readModelState(view.modelAnswer!, progressFor(w0, g).widgets[modelKey(view.key)]);
    expect(suggestedMark(view.modelAnswer!, st)).toBe(false);
    // The learner overrules the suggestion.
    const w1 = recordAttempt(w0, g, g.current, view, { part: "self", response: modelResponse(view.modelAnswer!, st), correct: true, mark: "self" });
    const a = w1.guideAttempts!.at(-1)!;
    expect(a).toMatchObject({ part: "self", mark: "self", correct: true, scored: true, itemId: "M1" });
    expect(a.response).toEqual(["Names judicial review", "Cites a case such as Marbury"]);
    expect(() => validateGuideWorkspace(w1)).not.toThrow();
    expect(itemStanding(view, w1.guideAttempts!, g.current)).toBe("correct");
    const w2 = recordAttempt(w1, g, g.current, view, { part: "self", response: [], correct: false, mark: "self" });
    expect(itemStanding(view, w2.guideAttempts!, g.current)).toBe("missed");
  });
  it("hides the model answer from a collected item", () => {
    const w0 = guideWith();
    const w = savePolicy(w0, { ...policyFor(w0, w0.guides![0]), collected: [`${w0.guides![0].id}/M1`] }, T0);
    const g = w.guides![0];
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w, g), progressFor(w, g));
    expect(view.collected).toBe(true);
    expect(view.modelAnswer).toBeUndefined();
    expect(() => recordAttempt(w, g, g.current, view, { part: "self", response: [], correct: true, mark: "self" })).toThrow(/Collected/);
  });
});

describe("model answer backup envelope", () => {
  const draft = writeAnswer("SYNTHETIC draft about Marbury. ".repeat(20));
  it("round-trips the block, the draft and the ticks at envelope 11 into an empty profile", async () => {
    const w = withWidgets(guideWith(), { "@#answer": draft, "@#model": ["shown", "t:1"] });
    expect(usesModelAnswer(w)).toBe(true);
    expect(usesPatternTable(w)).toBe(false);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(11);
    const merged = merge(blank(), back.workspace);
    expect(merged.guides).toEqual(w.guides);
    const g = merged.guides![0];
    const p = progressFor(merged, g);
    expect(readAnswer(p.widgets[answerKey(`${g.current}/M1`)])).toBe(readAnswer(draft));
    expect(readModelState(model(), p.widgets[modelKey(`${g.current}/M1`)])).toEqual({ shown: true, ticked: [1] });
  });
  it("keeps attempts made with a model answer through a backup", async () => {
    const w0 = guideWith();
    const g = w0.guides![0];
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w0, g), progressFor(w0, g));
    const w = recordAttempt(w0, g, g.current, view, { part: "self", response: ["Names judicial review"], correct: true, mark: "self" });
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.workspace.guideAttempts).toHaveLength(1);
  });
  it("is refused under envelopes 8, 9 and 10", async () => {
    const w = withWidgets(guideWith(), { "@#model": ["shown"] });
    for (const version of [8, 9, 10]) await expect(readBackup(await manifestZip(version, w))).rejects.toThrow(/not a valid Lumen/);
    await expect(readBackup(await manifestZip(11, w))).resolves.toMatchObject({ version: 11 });
  });
  it("keeps the older envelope for a guide without model answers", async () => {
    const w = guideWith(sheet(null));
    expect(usesModelAnswer(w)).toBe(false);
    expect((await readBackup((await exportBackup(w, noMedia)).blob)).version).toBe(8);
    await expect(readBackup(await manifestZip(8, w))).resolves.toMatchObject({ version: 8 });
  });
  it("is detected from structure, never from text, and covers earlier revisions and sheet files", () => {
    const s = sheet(null);
    s.questions[0].prompt = 'Mention "modelAnswer": {"text":"x"} in a prompt.';
    expect(usesModelAnswer(guideWith(s))).toBe(false);
    let w = guideWith();
    w = importGuide(w, { ...sheet(null), title: "SYNTHETIC revised" }, { now: T0 + 1 }).workspace;
    expect(w.guides![0].revisions).toHaveLength(2);
    expect(usesModelAnswer(w)).toBe(true);
    const file = (body: string, kind = "sheet") => ({ guides: [], studyFiles: [{ revisions: [{ kind, body }] }] }) as never;
    expect(usesModelAnswer(file(JSON.stringify(sheet())))).toBe(true);
    expect(usesModelAnswer(file(JSON.stringify(sheet(null))))).toBe(false);
    expect(usesModelAnswer(file(JSON.stringify(sheet()), "lesson"))).toBe(false);
  });
});

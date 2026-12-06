import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { exportBackup, readBackup } from "./backup";
import {
  TRANSLATION_MAX,
  checkTranslationState,
  currentCheck,
  guideSheetProblems,
  importGuide,
  itemStanding,
  itemView,
  policyFor,
  progressFor,
  readAnswer,
  readTranslationState,
  recordAttempt,
  revealTranslation,
  saveProgress,
  savePolicy,
  suggestedTranslationMark,
  translationKey,
  translationResponse,
  translationStateKey,
  usesModelAnswer,
  usesTranslation,
  validateGuideWorkspace,
  writeAnswer,
} from "./guide";
import { blank, type Workspace } from "./model";
import { merge } from "./storage";
import { checkTranslation, matchesPattern, normalizeTranslation, renderStudySheetHtml, translationModelProblems, translationProblem, type StudySheet, type TranslationBox } from "./study-sheet";
import { TranslationBoxWidget } from "./TranslationBoxWidget";
import { buildZip } from "./zip";
// @ts-expect-error plain JS module
import { lintStudySheet } from "../studio/lint.mjs";

const T0 = Date.UTC(2026, 11, 5, 12);
const noMedia = async () => undefined;
const box = (): TranslationBox => ({
  source: "SYNTHETIC: I put the book away.",
  from: "en",
  to: "zh",
  required: [
    { label: "Uses 把 + object + verb", pattern: ["把", "放"] },
    { label: "Ends with 了", pattern: ["了"] },
  ],
  model: "SYNTHETIC 我把书放好了。",
});
const sheet = (translation: TranslationBox | null = box()): StudySheet => ({
  schema: "lumen-study-sheet-2",
  id: "synthetic-translation",
  title: "SYNTHETIC translation drill",
  source: { label: "SYNTHETIC source" },
  styles: [{ id: "s1", name: "Translation", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [
    {
      id: "T1",
      style: "s1",
      prompt: "Translate the sentence using the 把 pattern.",
      steps: ["Find the object.", "Put 把 before it."],
      teach: "把 moves the object before the verb.",
      ref: { label: "T1" },
      ...(translation ? { translation } : {}),
    },
  ],
});
const guideWith = (s = sheet()) => importGuide(blank(), s, { now: T0 }).workspace;
const withWidgets = (w: Workspace, entries: Record<string, string[]>) => {
  const g = w.guides![0];
  return saveProgress(w, g, (p) => ({ widgets: { ...p.widgets, ...Object.fromEntries(Object.entries(entries).map(([k, v]) => [k.replace("@", g.current + "/T1"), v])) } }), T0);
};
const manifestZip = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("translation box validation", () => {
  it("accepts a good block and requires schema 2", () => {
    expect(guideSheetProblems(sheet())).toEqual([]);
    expect(guideSheetProblems(sheet({ ...box(), from: undefined, to: undefined, model: undefined }))).toEqual([]);
    expect(guideSheetProblems({ ...sheet(), schema: "lumen-study-sheet-1" }).join()).toContain("translation needs schema");
  });
  it("refuses malformed blocks, including patterns that cannot be matched safely", () => {
    const b = box();
    const pat = (pattern: unknown) => ({ ...b, required: [{ label: "L", pattern }] });
    const bad: unknown[] = [
      { ...b, source: "  " },
      { ...b, source: "x".repeat(401) },
      { ...b, from: "Chinese" },
      { ...b, to: "zh_CN" },
      { ...b, to: 3 },
      { ...b, model: " " },
      { ...b, model: "x".repeat(1001) },
      { ...b, extra: 1 },
      { source: "only source" },
      { ...b, required: [] },
      { ...b, required: Array.from({ length: 9 }, (_, i) => ({ label: "L" + i, pattern: ["a"] })) },
      { ...b, required: [{ label: " ", pattern: ["a"] }] },
      { ...b, required: [{ label: "x".repeat(81), pattern: ["a"] }] },
      { ...b, required: [{ label: "L", pattern: ["a"] }, { label: "L", pattern: ["b"] }] },
      { ...b, required: [{ label: "L", pattern: ["a"], extra: 1 }] },
      { ...b, required: [{ label: "L" }] },
      { ...b, required: ["把 ... 了"] },
      pat("把.*了"),
      pat(/把.*了/),
      pat({ regex: "把" }),
      pat([]),
      pat(["a", "b", "c", "d", "e", "f", "g"]),
      pat(["x".repeat(41)]),
      pat(["  "]),
      pat(["…"]),
      pat([".*"]),
      pat(["(a+)+$"]),
      pat(["把。了"]),
      pat(["don't, stop"]),
      pat([3]),
      pat([["a", "b"]]),
      pat("把"),
      "translate",
      [],
      null,
    ];
    for (const x of bad) expect(translationProblem(x), JSON.stringify(x)).toBeTruthy();
    for (const x of bad.filter((y) => y !== null)) expect(guideSheetProblems(sheet(x as TranslationBox)).length, JSON.stringify(x)).toBeGreaterThan(0);
  });
  it("is refused on collected work and beside a key or another self-marked widget", () => {
    const s = sheet();
    s.questions[0] = { id: "T1", style: "s1", prompt: "Collected.", steps: [], teach: "", ref: { label: "T1" }, collected: true, translation: box() };
    expect(guideSheetProblems(s).join()).toContain("collected work is never keyed");
    const keyed = sheet();
    keyed.questions[0].check = { kind: "text", accepted: ["x"], key: "computed" };
    expect(guideSheetProblems(keyed).join()).toContain("self-marked");
    const both = sheet();
    both.questions[0].modelAnswer = { text: "x", checklist: ["y"] };
    expect(guideSheetProblems(both).join()).toContain("self-marked");
  });
  it("never runs the matcher, so a matcher change cannot make a restored guide unrestorable", () => {
    // A model that fails its own pattern is an authoring warning, not a validation error.
    const odd = sheet({ ...box(), model: "SYNTHETIC unrelated" });
    expect(guideSheetProblems(odd)).toEqual([]);
    expect(translationModelProblems(odd.questions[0].translation!)).toHaveLength(2);
    expect(lintStudySheet(odd).some((m: { gate: string }) => m.gate === "TB1")).toBe(true);
    expect(lintStudySheet(sheet()).some((m: { gate: string }) => m.gate === "TB1")).toBe(false);
    expect(lintStudySheet(sheet()).some((m: { gate: string }) => m.gate === "G10")).toBe(false);
  });
  it("fits a restored guide only when valid", () => {
    const w = guideWith();
    expect(() => validateGuideWorkspace(w)).not.toThrow();
    const broken = structuredClone(w);
    broken.guides![0].revisions[0].sheet.questions[0].translation!.required[0].pattern = [];
    expect(() => validateGuideWorkspace(broken)).toThrow(/guide sheet/);
  });
  it("prints the source and a writing line in the questions and the patterns and model in the answers only", () => {
    const html = renderStudySheetHtml(sheet());
    const [questions, answers] = html.split("Answers and worked steps");
    expect(questions).toContain("SYNTHETIC: I put the book away.");
    expect(questions).toContain('lang="en"');
    expect(questions).toContain("Your translation:");
    expect(questions).not.toContain("我把书放好了");
    expect(questions).not.toContain("Ends with 了");
    expect(answers).toContain("Uses 把 + object + verb");
    expect(answers).toContain("把 … 放");
    expect(answers).toContain("我把书放好了");
    expect(answers).toContain('lang="zh"');
  });
});

describe("translation matcher", () => {
  const m = (text: string, ...pattern: string[]) => matchesPattern(text, pattern);
  it("matches Chinese with and without spaces", () => {
    expect(m("我把书放好了。", "把", "了")).toBe(true);
    expect(m("我 把 书 放 好 了 。", "把", "了")).toBe(true);
    expect(m("我　把　书　放好了", "把", "放")).toBe(true);
    expect(m("我把书放好了", "放 好")).toBe(true);
    expect(m("我 把 书 放 好 了", "放好了")).toBe(true);
    expect(m("我把书放好", "把", "了")).toBe(false);
  });
  it("ignores full-width forms, punctuation and case", () => {
    expect(m("我把书放好了！", "了")).toBe(true);
    expect(m("ＨＥＬＬＯ，ｗｏｒｌｄ", "hello", "world")).toBe(true);
    expect(m("Hello, WORLD!", "hello world")).toBe(false);
    expect(m("Hello  WORLD", "hello world")).toBe(true);
    expect(m("I don’t know", "dont", "know")).toBe(true);
    expect(m("I don't know", "don’t")).toBe(true);
  });
  it("keeps tokens in order and non-overlapping", () => {
    expect(m("了我把书", "把", "了")).toBe(false);
    expect(m("把了", "把", "了")).toBe(true);
    expect(m("把", "把", "把")).toBe(false);
    expect(m("把书把", "把", "把")).toBe(true);
    // The earliest match for each token leaves the most room for the next.
    expect(m("他放了书，我把书放了", "放", "把", "放")).toBe(true);
  });
  it("does not let a token span punctuation", () => {
    expect(m("他好，了", "好了")).toBe(false);
    expect(m("他好了", "好了")).toBe(true);
    expect(m("好 。 了", "好", "了")).toBe(true);
  });
  it("matches whole words for Latin script", () => {
    expect(m("the cat", "he")).toBe(false);
    expect(m("other", "the")).toBe(false);
    expect(m("The cat sat", "the", "sat")).toBe(true);
    expect(m("has been put", "has been")).toBe(true);
    expect(m("hasbeen", "has been")).toBe(false);
    expect(m("cats", "cat")).toBe(false);
    expect(m("我love你", "love")).toBe(true);
    expect(m("café", "caf")).toBe(false);
    expect(m("2 books", "2")).toBe(true);
    expect(m("12 books", "2")).toBe(false);
  });
  it("reports found or not found per pattern in the sheet's order", () => {
    expect(checkTranslation(box(), "我放好了")).toEqual([false, true]);
    expect(checkTranslation(box(), "我把书放好了")).toEqual([true, true]);
    expect(checkTranslation(box(), "")).toEqual([false, false]);
  });
  it("normalises predictably", () => {
    expect(normalizeTranslation("  我 把，书 ")).toBe("我把\u0001书");
    expect(normalizeTranslation("!!!")).toBe("");
  });
  it("stays fast on long and hostile text", () => {
    const t0 = performance.now();
    const hostile = "a".repeat(1000);
    expect(m(hostile, "a", "a", "a", "a", "a", "b")).toBe(false);
    expect(m("把".repeat(1000), "把", "把", "把", "把", "把", "了")).toBe(false);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("translation state", () => {
  const b = box();
  it("checks, ties the result to the text and reveals without losing the check", () => {
    expect(readTranslationState(b, [])).toEqual({ checked: null, found: [], shown: false });
    const text = "我放好了";
    let s = checkTranslationState(b, [], text);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatch(/^c:[0-9a-f]{8}$/);
    expect(s[1]).toBe("f:1");
    expect(currentCheck(b, readTranslationState(b, s), text)).toEqual([false, true]);
    // Punctuation and spacing do not change what was checked; a new word does.
    expect(currentCheck(b, readTranslationState(b, s), "我 放 好 了。")).toEqual([false, true]);
    expect(currentCheck(b, readTranslationState(b, s), "我把书放好了")).toBeNull();
    s = revealTranslation(b, s);
    expect(s.at(-1)).toBe("shown");
    expect(readTranslationState(b, s)).toMatchObject({ found: [1], shown: true });
    // Checking again replaces the result and keeps the reveal.
    const again = checkTranslationState(b, s, "我把书放好了");
    expect(readTranslationState(b, again)).toMatchObject({ found: [0, 1], shown: true });
    expect(again.filter((e) => e.startsWith("c:"))).toHaveLength(1);
  });
  it("ignores stale entries and results without a check", () => {
    expect(readTranslationState(b, ["f:0", "junk", "shown"])).toEqual({ checked: null, found: [], shown: true });
    expect(readTranslationState(b, ["c:abcd1234", "f:0", "f:9", "f:-1"])).toMatchObject({ found: [0] });
    expect(readTranslationState(b, ["c:XYZ"]).checked).toBeNull();
    expect(currentCheck(b, readTranslationState(b, []), "x")).toBeNull();
  });
  it("only suggests a mark and describes the response by label", () => {
    expect(suggestedTranslationMark(null)).toBeNull();
    expect(suggestedTranslationMark([true, false])).toBe(false);
    expect(suggestedTranslationMark([true, true])).toBe(true);
    expect(translationResponse(b, [true, false])).toEqual(["Found: Uses 把 + object + verb", "Not found: Ends with 了"]);
    expect(translationResponse(b, null)).toEqual([]);
  });
  it("keeps the typed translation inside the stored widget limit and caps it", () => {
    const text = "你好".repeat(700);
    const chunks = writeAnswer(text, TRANSLATION_MAX);
    expect(chunks.length).toBeLessThanOrEqual(5);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(readAnswer(chunks, TRANSLATION_MAX)).toBe(text.slice(0, TRANSLATION_MAX));
    const mixed = "答".repeat(150) + "😀".repeat(40);
    expect(readAnswer(writeAnswer(mixed, TRANSLATION_MAX), TRANSLATION_MAX)).toBe(mixed);
  });
});

describe("translation box widget", () => {
  const render = (saved: string[], draft = "") =>
    renderToStaticMarkup(<TranslationBoxWidget id="T1" box={box()} draft={draft} saved={saved} onDraft={() => {}} onSave={() => {}} onMark={() => {}} />);
  it("shows the source, the required labels and a counter, and keeps the model and tokens out of the page", () => {
    const html = render([], "我放好了");
    expect(html).toContain('lang="en"');
    expect(html).toContain("SYNTHETIC: I put the book away.");
    expect(html).toContain("Uses 把 + object + verb");
    expect(html).toContain("Your translation of T1");
    expect(html).toContain('lang="zh"');
    expect(html).toContain(`maxLength="${TRANSLATION_MAX}"`);
    expect(html).toContain("4 of 1000 characters");
    expect(html).toContain("Check pattern for T1");
    expect(html).toContain("Reveal model translation for T1");
    expect(html).not.toContain("我把书放好了");
    expect(html).not.toContain("Found");
    expect(html).not.toContain("Mark yourself");
  });
  it("shows found or not found per label for a current check and suggests, not decides", () => {
    const s = checkTranslationState(box(), [], "我放好了");
    const html = render(s, "我放好了");
    expect(html).toContain("Not found");
    expect(html).toContain("Found");
    expect(html).toMatch(/Not found:[^<]*<\/span>Uses 把 \+ object \+ verb/);
    expect(html).toContain("1 of 2 required patterns found. Suggestion: I missed it.");
    expect(html).toContain("Lumen checks the pattern, not the meaning. The mark is yours.");
    expect(html).not.toContain("Mark yourself");
  });
  it("says so when the text changed since the check", () => {
    const html = render(checkTranslationState(box(), [], "我放好了"), "我放好了吗");
    expect(html).toContain("changed since the last check");
    expect(html).not.toContain("Not found");
  });
  it("shows the model and the self-mark buttons only after the reveal", () => {
    const s = revealTranslation(box(), checkTranslationState(box(), [], "我把书放好了"));
    const html = render(s, "我把书放好了");
    expect(html).toContain("我把书放好了。");
    expect(html).toContain('aria-label="Model translation for T1"');
    expect(html).not.toContain("Reveal model translation");
    expect(html).toContain("Mark yourself:");
    expect(html).toContain('aria-label="I had it for T1, suggested"');
    expect(html).toContain('aria-label="I missed it for T1"');
  });
  it("without a model, the mark follows a current check", () => {
    const b = { ...box(), model: undefined };
    const r = (saved: string[], draft: string) => renderToStaticMarkup(<TranslationBoxWidget id="T1" box={b} draft={draft} saved={saved} onDraft={() => {}} onSave={() => {}} onMark={() => {}} />);
    expect(r([], "x")).not.toContain("Reveal");
    expect(r([], "x")).not.toContain("Mark yourself");
    expect(r(checkTranslationState(b, [], "x"), "x")).toContain("Mark yourself:");
  });
});

describe("translation box self-mark path", () => {
  it("records the learner's own mark, not the suggestion, with the pattern results as the response", () => {
    const text = "我放好了";
    const w0 = withWidgets(guideWith(), { "@#tcheck": checkTranslationState(box(), [], text), "@#translation": writeAnswer(text, TRANSLATION_MAX) });
    const g = w0.guides![0];
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w0, g), progressFor(w0, g));
    expect(view.translation).toEqual(box());
    const widgets = progressFor(w0, g).widgets;
    const st = readTranslationState(view.translation!, widgets[translationStateKey(view.key)]);
    const check = currentCheck(view.translation!, st, readAnswer(widgets[translationKey(view.key)], TRANSLATION_MAX));
    expect(suggestedTranslationMark(check)).toBe(false);
    const w1 = recordAttempt(w0, g, g.current, view, { part: "self", response: translationResponse(view.translation!, check), correct: true, mark: "self" });
    const a = w1.guideAttempts!.at(-1)!;
    expect(a).toMatchObject({ part: "self", mark: "self", correct: true, scored: true, itemId: "T1" });
    expect(a.response).toEqual(["Not found: Uses 把 + object + verb", "Found: Ends with 了"]);
    expect(() => validateGuideWorkspace(w1)).not.toThrow();
    expect(itemStanding(view, w1.guideAttempts!, g.current)).toBe("correct");
    const w2 = recordAttempt(w1, g, g.current, view, { part: "self", response: [], correct: false, mark: "self" });
    expect(itemStanding(view, w2.guideAttempts!, g.current)).toBe("missed");
  });
  it("hides the box, patterns and model from a collected item", () => {
    const w0 = guideWith();
    const w = savePolicy(w0, { ...policyFor(w0, w0.guides![0]), collected: [`${w0.guides![0].id}/T1`] }, T0);
    const g = w.guides![0];
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w, g), progressFor(w, g));
    expect(view.collected).toBe(true);
    expect(view.translation).toBeUndefined();
    expect(JSON.stringify({ ...view, item: undefined })).not.toContain("我把书放好了");
    expect(() => recordAttempt(w, g, g.current, view, { part: "self", response: [], correct: true, mark: "self" })).toThrow(/Collected/);
  });
});

describe("translation box backup envelope", () => {
  const text = "我把书放好了";
  const state = () => ({ "@#translation": writeAnswer(text, TRANSLATION_MAX), "@#tcheck": revealTranslation(box(), checkTranslationState(box(), [], text)) });
  it("round-trips the block, the text, the check and the reveal at envelope 11 into an empty profile", async () => {
    const w = withWidgets(guideWith(), state());
    expect(usesTranslation(w)).toBe(true);
    expect(usesModelAnswer(w)).toBe(false);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(11);
    const merged = merge(blank(), back.workspace);
    expect(merged.guides).toEqual(w.guides);
    const g = merged.guides![0];
    const p = progressFor(merged, g);
    const key = `${g.current}/T1`;
    expect(readAnswer(p.widgets[translationKey(key)], TRANSLATION_MAX)).toBe(text);
    const st = readTranslationState(box(), p.widgets[translationStateKey(key)]);
    expect(st).toMatchObject({ found: [0, 1], shown: true });
    expect(currentCheck(box(), st, text)).toEqual([true, true]);
  });
  it("keeps attempts made in a translation box through a backup", async () => {
    const w0 = guideWith();
    const g = w0.guides![0];
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w0, g), progressFor(w0, g));
    const w = recordAttempt(w0, g, g.current, view, { part: "self", response: ["Found: Ends with 了"], correct: true, mark: "self" });
    expect((await readBackup((await exportBackup(w, noMedia)).blob)).workspace.guideAttempts).toHaveLength(1);
  });
  it("is refused under envelopes 8, 9 and 10", async () => {
    const w = withWidgets(guideWith(), state());
    for (const version of [8, 9, 10]) await expect(readBackup(await manifestZip(version, w))).rejects.toThrow(/not a valid Lumen/);
    await expect(readBackup(await manifestZip(11, w))).resolves.toMatchObject({ version: 11 });
  });
  it("keeps the older envelope for a guide without translation boxes", async () => {
    const w = guideWith(sheet(null));
    expect(usesTranslation(w)).toBe(false);
    expect((await readBackup((await exportBackup(w, noMedia)).blob)).version).toBe(8);
    await expect(readBackup(await manifestZip(8, w))).resolves.toMatchObject({ version: 8 });
  });
  it("is detected from structure, never from text, and covers earlier revisions and sheet files", () => {
    const s = sheet(null);
    s.questions[0].prompt = 'Mention "translation": {"source":"x"} in a prompt.';
    expect(usesTranslation(guideWith(s))).toBe(false);
    let w = guideWith();
    w = importGuide(w, { ...sheet(null), title: "SYNTHETIC revised" }, { now: T0 + 1 }).workspace;
    expect(w.guides![0].revisions).toHaveLength(2);
    expect(usesTranslation(w)).toBe(true);
    const file = (body: string, kind = "sheet") => ({ guides: [], studyFiles: [{ revisions: [{ kind, body }] }] }) as never;
    expect(usesTranslation(file(JSON.stringify(sheet())))).toBe(true);
    expect(usesTranslation(file(JSON.stringify(sheet(null))))).toBe(false);
    expect(usesTranslation(file(JSON.stringify(sheet()), "lesson"))).toBe(false);
  });
});

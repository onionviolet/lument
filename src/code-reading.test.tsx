import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { exportBackup, readBackup } from "./backup";
import {
  checkPredictState,
  currentPredictCheck,
  gradePredict,
  gradeTable,
  guideSheetProblems,
  importGuide,
  itemStanding,
  itemView,
  policyFor,
  predictDifference,
  predictKey,
  predictStateKey,
  progressFor,
  readAnswer,
  readPredictState,
  recordAttempt,
  revealPredict,
  saveProgress,
  savePolicy,
  tableRule,
  traceLabel,
  traceResponse,
  usesCode,
  usesLateSheetFields,
  usesModelAnswer,
  usesTrace,
  validateGuideWorkspace,
  writeAnswer,
  keyMark,
} from "./guide";
import { blank, type Workspace } from "./model";
import { merge } from "./storage";
import {
  EXPECTED_MAX,
  PREDICT_MAX,
  codeProblem,
  firstDifference,
  normalizeOutput,
  outputHash,
  outputMatches,
  predictProblem,
  renderStudySheetHtml,
  traceCellMatches,
  type CodeListing,
  type FillTable,
  type PredictOutput,
  type StudySheet,
} from "./study-sheet";
import { CodeBlock } from "./CodeBlock";
import { cellResultMessage, cellStates, ResultCell } from "./cell-results";
import { ScrollRegion } from "./ScrollRegion";
import { PredictOutputWidget } from "./PredictOutputWidget";
import { buildZip } from "./zip";
// @ts-expect-error plain JS module
import { lintStudySheet } from "../studio/lint.mjs";

const T0 = Date.UTC(2026, 11, 5, 12);
const noMedia = async () => undefined;
const code = (): CodeListing => ({ language: "python", text: "total = 0\nfor i in range(1, 4):\n    total += i\n    print(i, total)\n" });
const predict = (): PredictOutput => ({ expected: "1 1\n2 3\n3 6\n", key: "computed" });
const trace = (): FillTable => ({
  head: ["Step", "i", "total"],
  rows: [
    ["1", { ask: 1 }, { ask: 1 }],
    ["2", { ask: 2 }, { ask: 3 }],
    ["3", { ask: 3 }, { ask: 6 }],
  ],
  key: "computed",
  trace: true,
});
const sheet = (opts: { predict?: PredictOutput | null; trace?: FillTable | null; code?: CodeListing | null } = {}): StudySheet => ({
  schema: "lumen-study-sheet-2",
  id: "synthetic-code",
  title: "SYNTHETIC code reading",
  source: { label: "SYNTHETIC source" },
  styles: [{ id: "s1", name: "Code", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [
    {
      id: "P1",
      style: "s1",
      prompt: "What does this print?",
      steps: ["total starts at 0.", "Each pass adds i."],
      teach: "Read the loop one pass at a time.",
      ref: { label: "P1" },
      ...(opts.code === null ? {} : { code: opts.code ?? code() }),
      ...(opts.predict === null ? {} : { predict: opts.predict ?? predict() }),
    },
    {
      id: "P2",
      style: "s1",
      prompt: "Trace the loop.",
      steps: ["One row per pass."],
      teach: "A trace table is the loop slowed down.",
      ref: { label: "P2" },
      code: code(),
      ...(opts.trace === null ? {} : { table: opts.trace ?? trace() }),
    },
  ],
});
const plain = (): StudySheet => {
  const s = sheet({ predict: null, trace: null, code: null });
  delete (s.questions[0] as { code?: unknown }).code;
  delete (s.questions[1] as { code?: unknown }).code;
  s.questions[0].check = { kind: "text", accepted: ["x"], key: "computed" };
  s.questions[1].table = { head: ["a", "b"], rows: [["x", { ask: 2 }]], key: "printed" };
  return s;
};
const guideWith = (s = sheet()) => importGuide(blank(), s, { now: T0 }).workspace;
const withWidgets = (w: Workspace, itemId: string, entries: Record<string, string[]>) => {
  const g = w.guides![0];
  return saveProgress(w, g, (p) => ({ widgets: { ...p.widgets, ...Object.fromEntries(Object.entries(entries).map(([k, v]) => [k.replace("@", g.current + "/" + itemId), v])) } }), T0);
};
const view = (w: Workspace, i: number) => {
  const g = w.guides![0];
  return itemView(g, g.current, g.revisions[0].sheet.questions[i], policyFor(w, g), progressFor(w, g));
};
const manifestZip = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("output normalisation", () => {
  it("ignores CRLF, trailing spaces on a line and the final newline", () => {
    const want = "1 1\n2 3\n3 6";
    for (const got of ["1 1\n2 3\n3 6", "1 1\n2 3\n3 6\n", "1 1\r\n2 3\r\n3 6\r\n", "1 1   \n2 3\t\n3 6  \n\n\n", "1 1\r2 3\r3 6", "1 1 \n2 3\n3 6"])
      expect(outputMatches(want, got), JSON.stringify(got)).toBe(true);
    expect(normalizeOutput("a \r\n\r\nb  \r\n\r\n")).toBe("a\n\nb");
  });
  it("keeps what a program prints: case, leading spaces, inner blank lines and punctuation", () => {
    const want = "True\n  x\n\nend.";
    for (const got of ["true\n  x\n\nend.", "True\nx\n\nend.", "True\n  x\nend.", "True\n  x\n\nend", " True\n  x\n\nend.", "\nTrue\n  x\n\nend."])
      expect(outputMatches(want, got), JSON.stringify(got)).toBe(false);
  });
  it("finds the first differing line, with a missing line as null", () => {
    expect(firstDifference("1 1\n2 3\n3 6", "1 1\n2 4\n3 6")).toEqual({ line: 2, expected: "2 3", got: "2 4" });
    expect(firstDifference("a\nb", "a")).toEqual({ line: 2, expected: "b", got: null });
    expect(firstDifference("a", "a\nb\n")).toEqual({ line: 2, expected: null, got: "b" });
    expect(firstDifference("a\n\nb", "a\nb")).toEqual({ line: 2, expected: "", got: "b" });
    expect(firstDifference("a\r\nb  ", "a\nb\n\n")).toBeNull();
    expect(firstDifference("a", "")).toEqual({ line: 1, expected: "a", got: null });
  });
  it("fingerprints the compared text, not the raw text", () => {
    expect(outputHash("a  \r\nb\n")).toBe(outputHash("a\nb"));
    expect(outputHash("a\nb")).not.toBe(outputHash("a\nB"));
  });
  it("compares a trace cell exactly, ignoring only outer spaces", () => {
    expect(traceCellMatches(3, "3")).toBe(true);
    expect(traceCellMatches(3, " 3 ")).toBe(true);
    expect(traceCellMatches(3, "3.0")).toBe(false);
    expect(traceCellMatches("True", "true")).toBe(false);
    expect(traceCellMatches("'ab'", "'ab'  ")).toBe(true);
  });
});

describe("code, predict and trace validation", () => {
  it("accepts good blocks and requires schema 2", () => {
    expect(guideSheetProblems(sheet())).toEqual([]);
    expect(guideSheetProblems({ ...sheet(), schema: "lumen-study-sheet-1" }).join()).toMatch(/code needs schema/);
    expect(guideSheetProblems({ ...sheet(), schema: "lumen-study-sheet-1" }).join()).toMatch(/predict needs schema/);
    expect(guideSheetProblems({ ...sheet(), schema: "lumen-study-sheet-1" }).join()).toMatch(/trace table needs schema/);
  });
  it("refuses malformed code listings", () => {
    const bad: unknown[] = [
      null, [], "print(1)", { text: "x" }, { language: "python" }, { language: "", text: "x" }, { language: "py thon", text: "x" }, { language: "x".repeat(21), text: "x" },
      { language: "python", text: "  \n" }, { language: "python", text: "x".repeat(4001) }, { language: "python", text: Array(101).fill("x").join("\n") },
      { language: "python", text: "a\u0000b" }, { language: "python", text: "x", extra: 1 }, { language: 3, text: "x" },
    ];
    for (const x of bad) expect(codeProblem(x), JSON.stringify(x)).toBeTruthy();
    expect(codeProblem({ language: "c++", text: "x".repeat(4000) })).toBeNull();
    expect(codeProblem({ language: "python", text: Array(100).fill("x").join("\n") })).toBeNull();
    expect(codeProblem({ language: "python", text: "\tprint(1)\r\n" })).toBeNull();
    expect(guideSheetProblems(sheet({ code: { language: "python", text: " " } })).length).toBeGreaterThan(0);
  });
  it("refuses malformed predict blocks", () => {
    const bad: unknown[] = [
      null, "1", { expected: "1" }, { key: "computed" }, { expected: "1", key: "guess" }, { expected: " \n", key: "computed" }, { expected: "x".repeat(EXPECTED_MAX + 1), key: "printed" },
      { expected: Array(41).fill("x").join("\n"), key: "printed" }, { expected: "a\u0001", key: "printed" }, { expected: "1", key: "computed", extra: true }, { expected: 1, key: "computed" },
    ];
    for (const x of bad) expect(predictProblem(x), JSON.stringify(x)).toBeTruthy();
    expect(predictProblem({ expected: "x".repeat(EXPECTED_MAX), key: "printed" })).toBeNull();
    expect(predictProblem({ expected: Array(40).fill("x").join("\n"), key: "computed" })).toBeNull();
    expect(EXPECTED_MAX).toBeLessThanOrEqual(PREDICT_MAX);
  });
  it("needs code for predict and for a trace table, and keeps predict apart from other keyed widgets", () => {
    expect(guideSheetProblems(sheet({ code: null })).join()).toContain("predict needs the code listing");
    const noCode = sheet();
    delete (noCode.questions[1] as { code?: unknown }).code;
    expect(guideSheetProblems(noCode).join()).toContain("a trace table needs the code listing");
    for (const extra of [{ check: { kind: "text", accepted: ["x"], key: "computed" } }, { table: trace() }, { modelAnswer: { text: "x", checklist: ["y"] } }, { translation: { source: "x", required: [{ label: "L", pattern: ["a"] }] } }]) {
      const s = sheet();
      Object.assign(s.questions[0], extra);
      expect(guideSheetProblems(s).join(), JSON.stringify(extra)).toContain("keyed on its own");
    }
    const withCheck = sheet({ predict: null });
    withCheck.questions[0].check = { kind: "text", accepted: ["6"], key: "computed" };
    expect(guideSheetProblems(withCheck)).toEqual([]);
  });
  it("is refused on collected work", () => {
    const s = sheet();
    s.questions[0] = { id: "P1", style: "s1", prompt: "Collected.", steps: [], teach: "", ref: { label: "P1" }, collected: true, code: code(), predict: predict() };
    expect(guideSheetProblems(s).join()).toContain("collected work is never keyed");
    s.questions[0] = { id: "P1", style: "s1", prompt: "Collected.", steps: [], teach: "", ref: { label: "P1" }, collected: true, code: code() };
    expect(guideSheetProblems(s).join()).toContain("collected work is never keyed");
  });
  it("sizes a trace table: 12 columns, 30 rows and 200 blanks at most, a given first column and a key for every blank", () => {
    const head = (n: number) => Array.from({ length: n }, (_, i) => (i ? "v" + i : "Step"));
    const row = (n: number, asks: number, ri = 0): FillTable["rows"][number] => Array.from({ length: n }, (_, i) => (i === 0 ? String(ri + 1) : i <= asks ? { ask: "v" } : "g"));
    const t = (over: Partial<FillTable>): FillTable => ({ ...trace(), ...over });
    const ok = (tb: FillTable) => guideSheetProblems(sheet({ trace: tb }));
    expect(ok(t({ head: head(12), rows: Array.from({ length: 30 }, (_, ri) => row(12, ri < 18 ? 11 : 0, ri)) }))).toEqual([]);
    expect(ok(t({ head: head(13), rows: [row(13, 1)] })).join()).toContain("trace table's head");
    expect(ok(t({ head: head(1), rows: [[{ ask: "v" }]] })).join()).toContain("trace table's head");
    expect(ok(t({ head: head(3), rows: Array.from({ length: 31 }, (_, ri) => row(3, 1, ri)) })).join()).toContain("trace table's rows");
    expect(ok(t({ head: head(12), rows: Array.from({ length: 30 }, (_, ri) => row(12, 11, ri)) })).join()).toContain("at most 200 blank");
    expect(ok(t({ head: head(3), rows: [[{ ask: "1" }, "x", { ask: "y" }]] })).join()).toContain("first column");
    expect(ok(t({ head: head(3), rows: [[" ", "x", { ask: "y" }]] })).join()).toContain("first column");
    expect(ok(t({ head: head(3), rows: [["1", "x", "y"]] })).join()).toContain("at least one { ask }");
    expect(ok(t({ trace: false as unknown as true })).join()).toContain("table.trace must be true");
    // Plain tables keep their caps.
    const wide = { head: head(9), rows: [row(9, 1)], key: "computed" } as FillTable;
    const s = sheet({ trace: null });
    s.questions[1].table = wide;
    expect(guideSheetProblems(s).join()).toContain("table.head must be 1 to 8");
  });
  it("fits a restored guide only when valid", () => {
    const w = guideWith();
    expect(() => validateGuideWorkspace(w)).not.toThrow();
    const broken = structuredClone(w);
    broken.guides![0].revisions[0].sheet.questions[0].predict!.expected = "";
    expect(() => validateGuideWorkspace(broken)).toThrow(/guide sheet/);
  });
  it("lints a predict block as checked and warns on nothing else", () => {
    expect(lintStudySheet(sheet()).some((m: { gate: string }) => m.gate === "G10")).toBe(false);
  });
});

describe("keyed predict path", () => {
  it("grades the typed output against the guide's key and never runs anything", () => {
    expect(gradePredict(predict(), "1 1\r\n2 3\r\n3 6  \r\n")).toEqual({ correct: true, rule: "predict-output-v1" });
    expect(gradePredict(predict(), "1 1\n2 4\n3 6").correct).toBe(false);
    expect(gradePredict(predict(), "  \n").correct).toBe(false);
    expect(predictDifference(predict(), "1 1\n2 4\n3 6")).toEqual({ line: 2, expected: "2 3", got: "2 4" });
  });
  it("records a keyed attempt (computed or printed key) that is scored, with the learner's text as the response", () => {
    for (const key of ["computed", "printed"] as const) {
      const w0 = guideWith(sheet({ predict: { expected: "1 1\n2 3\n3 6", key } }));
      const g = w0.guides![0];
      const v = view(w0, 0);
      const w1 = recordAttempt(w0, g, g.current, v, { part: "check", response: ["1 1\n2 4"], correct: false, rule: "predict-output-v1", mark: keyMark(v.predict!.key), now: T0 });
      const a = w1.guideAttempts!.at(-1)!;
      expect(a).toMatchObject({ part: "check", rule: "predict-output-v1", mark: key + "-key", correct: false, scored: true, assisted: false });
      expect(() => validateGuideWorkspace(w1)).not.toThrow();
      expect(itemStanding(v, w1.guideAttempts!, g.current)).toBe("missed");
      const w2 = recordAttempt(w1, g, g.current, v, { part: "check", response: ["1 1\n2 3\n3 6"], correct: true, rule: "predict-output-v1", mark: keyMark(key), now: T0 + 5 });
      expect(itemStanding(v, w2.guideAttempts!, g.current)).toBe("correct");
    }
  });
  it("flags a check made after the answer was shown as assisted, and keeps it keyed", () => {
    const w0 = guideWith();
    const g = w0.guides![0];
    const w1 = recordAttempt(w0, g, g.current, view(w0, 0), { part: "check", response: ["x"], correct: true, rule: "predict-output-v1", mark: "computed-key", assisted: true });
    expect(w1.guideAttempts!.at(-1)).toMatchObject({ assisted: true, mark: "computed-key", scored: true });
  });
  it("keeps the code, expected output and trace key out of a collected item", () => {
    const w0 = guideWith();
    const w = savePolicy(w0, { ...policyFor(w0, w0.guides![0]), collected: [`${w0.guides![0].id}/P1`, `${w0.guides![0].id}/P2`] }, T0);
    for (const i of [0, 1]) {
      const v = view(w, i);
      expect(v.collected).toBe(true);
      expect(v.code).toBeUndefined();
      expect(v.predict).toBeUndefined();
      expect(v.table).toBeUndefined();
      expect(JSON.stringify({ ...v, item: undefined })).not.toContain("1 1");
    }
  });
});

describe("predict state", () => {
  it("ties a check to the text it describes and keeps the reveal through a later check", () => {
    const st = checkPredictState([], "1 1\n2 3");
    expect(readPredictState(st)).toEqual({ checked: outputHash("1 1\n2 3"), shown: false });
    expect(currentPredictCheck(predict(), readPredictState(st), "1 1\r\n2 3  ")).toBe(false);
    expect(currentPredictCheck(predict(), readPredictState(st), "1 1\n2 3\n3 6")).toBeNull();
    const shown = revealPredict(st);
    expect(readPredictState(shown).shown).toBe(true);
    expect(readPredictState(checkPredictState(shown, "1 1\n2 3\n3 6"))).toMatchObject({ shown: true, checked: outputHash(predict().expected) });
    expect(currentPredictCheck(predict(), readPredictState(checkPredictState(shown, "1 1\n2 3\n3 6")), "1 1\n2 3\n3 6")).toBe(true);
  });
  it("ignores malformed entries", () => {
    expect(readPredictState(["c:zz", "c:123", "junk"])).toEqual({ checked: null, shown: false });
  });
  it("keeps a typed output of the largest size inside the stored widget limits", () => {
    const text = "9".repeat(PREDICT_MAX);
    const chunks = writeAnswer(text, PREDICT_MAX);
    expect(chunks.length).toBeLessThanOrEqual(200);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(readAnswer(chunks, PREDICT_MAX)).toBe(text);
    expect(readAnswer(writeAnswer(text + "x", PREDICT_MAX), PREDICT_MAX)).toHaveLength(PREDICT_MAX);
  });
});

describe("trace table grading", () => {
  it("compares exactly after normalisation and reports each blank", () => {
    expect(gradeTable(trace(), ["1", "1", "2", "3", "3", "6"])).toEqual({ cells: [true, true, true, true, true, true], correct: true });
    expect(gradeTable(trace(), ["1", "1", "2", "3.0", "3", "6"]).cells).toEqual([true, true, true, false, true, true]);
    expect(gradeTable(trace(), [" 1 ", "1", "2", "3", "3", ""]).cells).toEqual([true, true, true, true, true, false]);
    const textual: FillTable = { ...trace(), rows: [["1", { ask: "True" }, { ask: "'a'" }]] };
    expect(gradeTable(textual, ["true", "'a'"]).cells).toEqual([false, true]);
    // A plain table still folds case and reads numbers as numbers.
    const p: FillTable = { head: ["a", "b"], rows: [["x", { ask: 3 }], ["y", { ask: "Odd" }]], key: "computed" };
    expect(gradeTable(p, ["3.0", "odd"]).correct).toBe(true);
    expect(tableRule(p)).toBe("fill-table-v1");
    expect(tableRule(trace())).toBe("trace-table-v1");
  });
  it("labels each blank by variable and step", () => {
    expect(traceLabel(trace(), 2, 1, "P2")).toBe("Value of i at Step 3, P2");
    const named: FillTable = { ...trace(), rows: [["Step 7", { ask: 1 }, { ask: 2 }]] };
    expect(traceLabel(named, 0, 2, "P2")).toBe("Value of total at Step 7, P2");
  });
  it("records one response per row, within the attempt limits, for the largest table", async () => {
    const head = ["Step", ...Array.from({ length: 11 }, (_, i) => "v" + i)];
    const big: FillTable = {
      head,
      rows: Array.from({ length: 30 }, (_, ri) => [String(ri + 1), ...Array.from({ length: 11 }, () => (ri < 18 ? { ask: "k".repeat(200) } : "given"))]),
      key: "printed",
      trace: true,
    };
    const s = sheet({ trace: big });
    expect(guideSheetProblems(s)).toEqual([]);
    const w0 = guideWith(s);
    const g = w0.guides![0];
    const entries = Array.from({ length: 198 }, () => "z".repeat(200));
    const resp = traceResponse(big, entries);
    expect(resp).toHaveLength(18);
    expect(resp.every((r) => r.length <= 2000)).toBe(true);
    const v = view(w0, 1);
    const w1 = recordAttempt(saveProgress(w0, g, (p) => ({ widgets: { ...p.widgets, [v.key]: entries } }), T0), g, g.current, v, {
      part: "table",
      response: resp,
      correct: false,
      rule: tableRule(big),
      mark: keyMark(big.key),
    });
    expect(() => validateGuideWorkspace(w1)).not.toThrow();
    const back = await readBackup((await exportBackup(w1, noMedia)).blob);
    expect(back.version).toBe(11);
    const merged = merge(blank(), back.workspace);
    expect(progressFor(merged, merged.guides![0]).widgets[v.key]).toEqual(entries);
    expect(merged.guideAttempts![0]).toMatchObject({ part: "table", rule: "trace-table-v1", mark: "printed-key" });
  });
});

describe("code block and predict widget render", () => {
  const render = (saved: string[], draft = "") =>
    renderToStaticMarkup(<PredictOutputWidget id="P1" predict={predict()} draft={draft} saved={saved} onDraft={() => {}} onSave={() => {}} onCheck={() => {}} />);
  it("shows a focusable, named, read-only listing with its language and line structure", () => {
    const html = renderToStaticMarkup(<CodeBlock id="P1" code={code()} />);
    expect(html).toContain("python");
    expect(html).toContain('aria-label="Code for P1, python"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("for i in range(1, 4):");
    expect(html.match(/guide-code-line/g)).toHaveLength(4);
    expect(html).not.toContain("<textarea");
    expect(renderToStaticMarkup(<CodeBlock id="P1" code={{ language: "python", text: "<b>x</b> & y" }} />)).toContain("&lt;b&gt;x&lt;/b&gt; &amp; y");
  });
  it("keeps the expected output, the line number and the key out of the page before the reveal, even after a wrong check", () => {
    for (const html of [render([]), render(checkPredictState([], "1 1\n2 4\n3 6"), "1 1\n2 4\n3 6")]) {
      expect(html).toContain("Your predicted output for P1");
      expect(html).toContain("Check prediction for P1");
      expect(html).toContain("Show the answer for P1");
      expect(html).toContain(`maxLength="${PREDICT_MAX}"`);
      expect(html).not.toContain("Expected output");
      expect(html).not.toContain("First difference");
      expect(html).not.toContain("2 3");
      expect(html).not.toMatch(/line 2/i);
    }
    const wrong = render(checkPredictState([], "1 1\n2 4\n3 6"), "1 1\n2 4\n3 6");
    expect(wrong).toContain("Does not match the guide&#x27;s key yet. Edit and check again, or show the answer.");
    expect(render(checkPredictState([], "1 1\n2 3\n3 6"), "1 1\n2 3\n3 6")).toContain("did not run the code");
  });
  it("says so when the text changed since the check", () => {
    expect(render(checkPredictState([], "1 1"), "1 1\n2")).toContain("changed since the last check");
  });
  it("after the reveal shows the expected output, the key source and the first difference, or a match", () => {
    const html = render(revealPredict(checkPredictState([], "1 1\n2 4\n3 6")), "1 1\n2 4\n3 6");
    expect(html).toContain('aria-label="Expected output for P1"');
    expect(html).toContain("the guide&#x27;s computed key; Lumen did not run the code");
    expect(html).toContain("First difference: line 2.");
    expect(html).toMatch(/Expected <code>2 3<\/code>\. You typed <code>2 4<\/code>/);
    expect(html).not.toContain("Show the answer for P1");
    expect(render(revealPredict([]), "1 1\n2 3\n3 6\n")).toContain("matches the expected output line by line");
    expect(render(revealPredict([]), "")).toContain("Type your output to compare it line by line.");
    expect(render(revealPredict([]), "1 1")).toMatch(/line 2\.<\/strong> Expected <code>2 3<\/code>\. You typed <code>no line<\/code>/);
  });
  it("disables Check until something is typed, and says why next to it", () => {
    const empty = render([], "");
    const id = /aria-describedby="([^"]+)"/.exec(empty)?.[1];
    expect(id).toBeTruthy();
    expect(empty).toMatch(/<button type="button" disabled="" aria-describedby="[^"]+">Check prediction for/);
    expect(empty).toContain(`id="${id}"`);
    expect(empty).toContain("Type your output to turn on Check prediction.");
    expect(render([], "1")).not.toMatch(/disabled="">Check prediction/);
    expect(render([], "1")).not.toContain("turn on Check prediction");
  });
  it("keeps the status region mounted and empty before any check", () => {
    expect(render([], "")).toMatch(/<p role="status" class="small muted"><\/p>/);
  });
  it("hides nothing from the line numbers in the markup: they are CSS content with empty alt text", () => {
    const css = readFileSync("src/style.css", "utf8");
    expect(css).toMatch(/\.guide-code-line::before \{[^}]*content: counter\(code-line\) \/ ""/);
    expect(renderToStaticMarkup(<CodeBlock id="P1" code={code()} />)).not.toMatch(/>\s*[1-4]\s*</);
  });
});

describe("printing", () => {
  it("prints the code and an output box in the questions and the expected output only in the answers", () => {
    const html = renderStudySheetHtml(sheet());
    const [questions, answers] = html.split("Answers and worked steps");
    expect(questions).toContain("for i in range(1, 4):");
    expect(questions).toContain("python");
    expect(questions).toContain("outbox");
    expect(questions).toContain('<td class="ask"></td>');
    expect(questions).not.toContain("1 1\n2 3");
    expect(answers).toContain("Expected output");
    expect(answers).toContain("1 1\n2 3\n3 6</pre>");
    expect(answers).toContain("computed key, code not run");
    expect(answers).toContain('<td class="ask key">6</td>');
  });
  it("escapes code text", () => {
    const html = renderStudySheetHtml(sheet({ code: { language: "html", text: "<script>x</script>" } }));
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
  });
});

describe("backup envelope", () => {
  const state = () => ({ "@#predict": writeAnswer("1 1\n2 4\n3 6", PREDICT_MAX), "@#pstate": revealPredict(checkPredictState([], "1 1\n2 4\n3 6")) });
  it("round-trips the code, predict, trace table, typed output and state at envelope 11 into an empty profile", async () => {
    let w = withWidgets(guideWith(), "P1", state());
    w = withWidgets(w, "P2", { "@": ["1", "1", "2", "3", "3", "7"] });
    const g = w.guides![0];
    const v = view(w, 0);
    w = recordAttempt(w, g, g.current, v, { part: "check", response: ["1 1\n2 4\n3 6"], correct: false, rule: "predict-output-v1", mark: "computed-key", assisted: true });
    expect(usesCode(w)).toBe(true);
    expect(usesTrace(w)).toBe(true);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(11);
    const merged = merge(blank(), back.workspace);
    expect(merged.guides).toEqual(w.guides);
    const p = progressFor(merged, merged.guides![0]);
    expect(readAnswer(p.widgets[predictKey(`${g.current}/P1`)], PREDICT_MAX)).toBe("1 1\n2 4\n3 6");
    expect(readPredictState(p.widgets[predictStateKey(`${g.current}/P1`)]).shown).toBe(true);
    expect(p.widgets[`${g.current}/P2`]).toEqual(["1", "1", "2", "3", "3", "7"]);
    expect(merged.guideAttempts![0]).toMatchObject({ rule: "predict-output-v1", assisted: true, correct: false });
  });
  it("is refused under envelopes 8, 9 and 10 for each new field alone, and kept at 11", async () => {
    const onlyCode = sheet({ predict: null, trace: null });
    const onlyPredict = sheet({ trace: null });
    const onlyTrace = sheet({ predict: null });
    delete (onlyTrace.questions[0] as { code?: unknown }).code;
    for (const s of [onlyCode, onlyPredict, onlyTrace]) {
      const w = guideWith(s);
      expect(usesLateSheetFields(w)).toBe(true);
      for (const version of [8, 9, 10]) await expect(readBackup(await manifestZip(version, w))).rejects.toThrow(/not a valid Lumen/);
      await expect(readBackup(await manifestZip(11, w))).resolves.toMatchObject({ version: 11 });
    }
  });
  it("keeps the older envelope for a guide without them, plain tables included", async () => {
    const w = guideWith(plain());
    expect(usesCode(w)).toBe(false);
    expect(usesTrace(w)).toBe(false);
    expect(usesModelAnswer(w)).toBe(false);
    expect(usesLateSheetFields(w)).toBe(false);
    expect((await readBackup((await exportBackup(w, noMedia)).blob)).version).toBe(8);
    await expect(readBackup(await manifestZip(8, w))).resolves.toMatchObject({ version: 8 });
  });
  it("is detected from structure, never from text, and covers earlier revisions and sheet files", () => {
    const s = plain();
    s.questions[0].prompt = 'Mention "code": {"language":"x"} and "trace": true in a prompt.';
    expect(usesLateSheetFields(guideWith(s))).toBe(false);
    let w = guideWith();
    w = importGuide(w, { ...plain(), title: "SYNTHETIC revised" }, { now: T0 + 1 }).workspace;
    expect(w.guides![0].revisions).toHaveLength(2);
    expect(usesCode(w) && usesTrace(w)).toBe(true);
    const file = (body: string, kind = "sheet") => ({ guides: [], studyFiles: [{ revisions: [{ kind, body }] }] }) as never;
    expect(usesCode(file(JSON.stringify(sheet())))).toBe(true);
    expect(usesTrace(file(JSON.stringify(sheet())))).toBe(true);
    expect(usesCode(file(JSON.stringify(plain())))).toBe(false);
    expect(usesTrace(file(JSON.stringify(plain())))).toBe(false);
    expect(usesCode(file(JSON.stringify(sheet()), "lesson"))).toBe(false);
  });
});

describe("table result marks", () => {
  const labels = ["Value of i at Step 1, P2", "Value of i at Step 2, P2", "Value of total at Step 2, P2", "Value of total at Step 3, P2"];
  it("separates a wrong cell from a blank one and names each failing cell", () => {
    const states = cellStates(["1", "", "x", "6"], [true, false, false, true]);
    expect(states).toEqual(["ok", "empty", "miss", "ok"]);
    const msg = cellResultMessage(labels, states);
    expect(msg).toContain("2 of 4 cells do not match yet.");
    expect(msg).toContain("Not matching: Value of total at Step 2, P2.");
    expect(msg).toContain("Left blank: Value of i at Step 2, P2.");
    expect(cellResultMessage(labels, ["ok", "ok", "ok", "ok"])).toBe("Every cell matches the key.");
  });
  it("shortens a long list of failing cells", () => {
    const many = Array.from({ length: 9 }, (_, i) => `c${i}`);
    expect(cellResultMessage(many, many.map(() => "miss" as const))).toContain("c5; and 3 more");
  });
  it("sets aria-invalid and a written mark on a wrong cell only", () => {
    const r = (state: "ok" | "miss" | "empty" | null) => renderToStaticMarkup(<ResultCell state={state} aria-label="x" defaultValue="" />);
    expect(r("miss")).toContain('aria-invalid="true"');
    expect(r("miss")).toContain("not yet");
    expect(r("empty")).not.toContain("aria-invalid");
    expect(r("empty")).toContain("blank");
    expect(r("ok")).not.toContain("aria-invalid");
    expect(r("ok")).toContain("matches");
    expect(r(null)).not.toContain("guide-cell-mark");
  });
  it("labels a scrolling table as a focusable region", () => {
    const html = renderToStaticMarkup(<ScrollRegion label="Trace of total (P2)"><table /></ScrollRegion>);
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Trace of total (P2)"');
    expect(html).toContain('tabindex="0"');
  });
});

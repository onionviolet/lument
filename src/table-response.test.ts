import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { importGuide, itemView, keyMark, policyFor, progressFor, recordAttempt, tableRule, tableResponse, validateGuideWorkspace, ATTEMPT_RESPONSES, ATTEMPT_RESPONSES_READ } from "./guide";
import { blank, type Workspace } from "./model";
import { merge } from "./storage";
import type { FillTable, StudySheet } from "./study-sheet";

// A plain fillable table may hold up to 20 rows of 14 cells. Recording one response per blank
// could exceed the 40 entries a restore accepts, which made such a backup unrestorable.
const T0 = Date.UTC(2026, 11, 5, 12);
const big = (): FillTable => ({
  head: ["Row", ...Array.from({ length: 6 }, (_, i) => "c" + i)],
  rows: Array.from({ length: 10 }, (_, ri) => [String(ri + 1), ...Array.from({ length: 6 }, (_, ci) => ({ ask: ri * 10 + ci }))]),
  key: "printed",
});
const sheet = (): StudySheet => ({
  schema: "lumen-study-sheet-2",
  id: "synthetic-table",
  title: "SYNTHETIC wide table",
  source: { label: "SYNTHETIC source" },
  styles: [{ id: "s1", name: "Tables", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [{ id: "T1", style: "s1", prompt: "Fill the table.", steps: ["One row at a time."], teach: "Rows.", ref: { label: "T1" }, table: big() }],
});
const setup = () => {
  const w0 = importGuide(blank(), sheet(), { now: T0 }).workspace;
  const g = w0.guides![0];
  const v = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w0, g), progressFor(w0, g));
  return { w0, g, v };
};
const attempt = (w: Workspace, response: string[]) => {
  const { g, v } = setup();
  return recordAttempt(w, g, g.current, v, { part: "table", response, correct: false, rule: tableRule(big()), mark: keyMark("printed"), now: T0 + 1 });
};

describe("table attempt responses", () => {
  it("keeps one entry per blank up to the limit", () => {
    const small: FillTable = { head: ["a", "b"], rows: [["x", { ask: 1 }], ["y", { ask: 2 }]], key: "printed" };
    expect(tableResponse(small, ["1", "2"])).toEqual(["1", "2"]);
  });
  it("groups a table with more than 40 blanks by row, so every build can restore it", async () => {
    const entries = Array.from({ length: 60 }, (_, i) => String(i));
    const resp = tableResponse(big(), entries);
    expect(resp).toHaveLength(10);
    expect(resp.length).toBeLessThanOrEqual(ATTEMPT_RESPONSES);
    expect(resp[1]).toBe("Row 2: 6 | 7 | 8 | 9 | 10 | 11");
    const w1 = attempt(setup().w0, resp);
    expect(() => validateGuideWorkspace(w1)).not.toThrow();
    const back = await readBackup((await exportBackup(w1, async () => undefined)).blob);
    expect(merge(blank(), back.workspace).guideAttempts![0].response).toEqual(resp);
  });
  it("still restores an attempt an older build stored with one entry per blank", async () => {
    const old = attempt(setup().w0, Array.from({ length: 60 }, (_, i) => String(i)));
    expect(old.guideAttempts![0].response).toHaveLength(60);
    expect(() => validateGuideWorkspace(old)).not.toThrow();
    const back = await readBackup((await exportBackup(old, async () => undefined)).blob);
    expect(merge(blank(), back.workspace).guideAttempts![0].response).toHaveLength(60);
  });
  it("still refuses an attempt above the read limit", () => {
    const tooMany = attempt(setup().w0, Array.from({ length: ATTEMPT_RESPONSES_READ + 1 }, () => "x"));
    expect(() => validateGuideWorkspace(tooMany)).toThrow(/attempt response/);
  });
});

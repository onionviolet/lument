import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { exportBackup, readBackup } from "./backup";
import {
  guideSheetProblems,
  importGuide,
  itemView,
  patternKey,
  policyFor,
  progressFor,
  readPatternState,
  revealPatternCell,
  saveProgress,
  showAllPattern,
  togglePatternColumn,
  usesPatternTable,
  validateGuideWorkspace,
} from "./guide";
import { blank, type Workspace } from "./model";
import { PatternTableWidget } from "./PatternTableWidget";
import { merge } from "./storage";
import { patternTableProblem, renderStudySheetHtml, type PatternTable, type StudySheet } from "./study-sheet";
import { buildZip } from "./zip";

const T0 = Date.UTC(2026, 11, 5, 12);
const noMedia = async () => undefined;
const table = (): PatternTable => ({
  head: ["Pattern", "Example", "Pinyin", "Meaning"],
  rows: [
    ["SYNTHETIC 把 + O + V", "SYNTHETIC 我把书放好了", "wǒ bǎ shū fàng hǎo le", "I put the book away"],
    ["SYNTHETIC 被 + V", "SYNTHETIC 书被他拿走了", "shū bèi tā ná zǒu le", "The book was taken by him"],
    ["SYNTHETIC 连 ... 都", "SYNTHETIC 他连水都不喝", "tā lián shuǐ dōu bù hē", "He won't even drink water"],
  ],
  caption: "SYNTHETIC grammar patterns",
});
const sheet = (patternTable: PatternTable | null = table()): StudySheet => ({
  schema: "lumen-study-sheet-2",
  id: "synthetic-patterns",
  title: "SYNTHETIC pattern guide",
  source: { label: "SYNTHETIC source" },
  styles: [{ id: "s1", name: "Patterns", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [
    {
      id: "P1",
      style: "s1",
      prompt: "Recall each column of the pattern table.",
      steps: ["Hide a column.", "Say it aloud, then show the cell."],
      teach: "Recall beats rereading.",
      ref: { label: "P1" },
      ...(patternTable ? { patternTable } : {}),
    },
  ],
});
const guideWith = (s = sheet()) => importGuide(blank(), s, { now: T0 }).workspace;
const withState = (w: Workspace, entries: string[]) => {
  const g = w.guides![0];
  return saveProgress(w, g, (p) => ({ widgets: { ...p.widgets, [patternKey(`${g.current}/P1`)]: entries } }), T0);
};
const manifestZip = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("pattern table validation", () => {
  it("accepts a good block and requires schema 2", () => {
    expect(guideSheetProblems(sheet())).toEqual([]);
    expect(guideSheetProblems({ ...sheet(), schema: "lumen-study-sheet-1" }).join()).toContain("patternTable needs schema");
  });
  it("refuses malformed blocks", () => {
    const t = table();
    const bad: unknown[] = [
      { ...t, head: ["only one"], rows: [["a"]] },
      { ...t, head: Array.from({ length: 9 }, (_, i) => "h" + i), rows: [Array.from({ length: 9 }, () => "x")] },
      { ...t, head: ["a", "  "], rows: [["a", "b"]] },
      { ...t, rows: [] },
      { ...t, rows: Array.from({ length: 21 }, () => ["a", "b", "c", "d"]) },
      { ...t, rows: [["a", "b", "c"]] },
      { ...t, rows: [["a", "b", "c", 4]] },
      { ...t, rows: [["a", "b", "c", ""]] },
      { ...t, rows: [["a", "b", "c", "x".repeat(201)]] },
      { ...t, extra: 1 },
      { ...t, caption: 3 },
      "table",
      [],
      null,
    ];
    for (const b of bad) expect(patternTableProblem(b), JSON.stringify(b)).toBeTruthy();
    for (const b of bad.filter((x) => x !== null)) expect(guideSheetProblems(sheet(b as PatternTable)).length, JSON.stringify(b)).toBeGreaterThan(0);
  });
  it("is refused on collected work", () => {
    const s = sheet();
    s.questions[0] = { id: "P1", style: "s1", prompt: "Collected.", steps: [], teach: "", ref: { label: "P1" }, collected: true, patternTable: table() };
    expect(guideSheetProblems(s).join()).toContain("collected work is never keyed");
  });
  it("fits a restored guide only when valid", () => {
    const w = guideWith();
    expect(() => validateGuideWorkspace(w)).not.toThrow();
    const broken = structuredClone(w);
    (broken.guides![0].revisions[0].sheet.questions[0].patternTable as PatternTable).rows[0] = ["only"];
    expect(() => validateGuideWorkspace(broken)).toThrow(/guide sheet/);
  });
  it("prints every cell and exposes the block on the item view", () => {
    const html = renderStudySheetHtml(sheet());
    expect(html).toContain("wǒ bǎ shū fàng hǎo le");
    expect(html).toContain("SYNTHETIC grammar patterns");
    const w = guideWith();
    const g = w.guides![0];
    expect(itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w, g), progressFor(w, g)).patternTable).toEqual(table());
  });
});

describe("pattern table state", () => {
  const t = table();
  it("hides a column, reveals cells one at a time and starts over when the column toggles", () => {
    let s = togglePatternColumn(t, [], 2);
    expect(s).toEqual(["h:2"]);
    s = revealPatternCell(t, s, 1, 2);
    s = revealPatternCell(t, s, 1, 2);
    expect(s).toEqual(["h:2", "r:1:2"]);
    s = togglePatternColumn(t, s, 3);
    expect(readPatternState(t, s)).toEqual({ hidden: [2, 3], revealed: ["1:2"] });
    s = togglePatternColumn(t, s, 2);
    expect(s).toEqual(["h:3"]);
    s = togglePatternColumn(t, s, 3);
    expect(s).toEqual([]);
    expect(showAllPattern()).toEqual([]);
  });
  it("ignores stale entries instead of trusting them", () => {
    const st = readPatternState(t, ["h:9", "h:1", "r:0:1", "r:0:2", "r:7:1", "junk", "r:1", "h:-1"]);
    expect(st).toEqual({ hidden: [1], revealed: ["0:1"] });
    expect(revealPatternCell(t, ["h:1"], 0, 0)).toEqual(["h:1"]);
    expect(revealPatternCell(t, ["h:1"], 9, 1)).toEqual(["h:1"]);
  });
  it("keeps the widest state inside the stored widget limit", () => {
    const wide: PatternTable = { head: Array.from({ length: 8 }, (_, i) => "h" + i), rows: Array.from({ length: 20 }, () => Array.from({ length: 8 }, () => "x")) };
    let s: string[] = [];
    for (let c = 0; c < 8; c++) s = togglePatternColumn(wide, s, c);
    for (let r = 0; r < 20; r++) for (let c = 0; c < 8; c++) s = revealPatternCell(wide, s, r, c);
    expect(s.length).toBeLessThanOrEqual(200);
  });
});

describe("pattern table widget", () => {
  const render = (saved: string[]) => renderToStaticMarkup(<PatternTableWidget id="P1" table={table()} saved={saved} onChange={() => {}} />);
  it("shows every cell and offers a toggle per column when nothing is hidden", () => {
    const html = render([]);
    expect(html).toContain("wǒ bǎ shū fàng hǎo le");
    // The toggle is named by its action and object as visible text, with no aria-pressed pairing.
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain('aria-label="Hide Pinyin"');
    expect(html).toMatch(/<button[^>]*guide-pattern-toggle[^>]*>Hide Pinyin<\/button>/);
    expect(html.match(/guide-pattern-toggle/g)).toHaveLength(4);
    expect(html).toContain("quiz-table-wrap");
    expect(html).toMatch(/role="region" aria-label="SYNTHETIC grammar patterns \(P1\)" tabindex="0"/);
    expect(html).toMatch(/aria-describedby="[^"]+"[^>]*>Show all of P1|<button[^>]*disabled=""[^>]*aria-describedby=/);
    expect(html).toContain('data-label="Pinyin"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Show all of P1/);
  });
  it("leaves hidden text out of the page and gives each hidden cell its own Show button", () => {
    const html = render(["h:2", "r:1:2"]);
    expect(html).not.toContain("wǒ bǎ shū fàng hǎo le");
    expect(html).not.toContain("tā lián shuǐ dōu bù hē");
    expect(html).toContain("shū bèi tā ná zǒu le");
    expect(html).toContain("SYNTHETIC 我把书放好了");
    expect(html).toContain(">Show Pinyin</button>");
    expect(html).not.toContain(">Hide Pinyin</button>");
    expect(html).toContain('aria-label="Show Pinyin, row 1, item P1"');
    expect(html).toContain('aria-label="Show Pinyin, row 3, item P1"');
    expect(html).not.toContain('aria-label="Show Pinyin, row 2, item P1"');
    expect(html).toContain("2 hidden cells left");
  });
});

describe("pattern table backup envelope", () => {
  it("round-trips the block and its widget state at envelope 11 into an empty profile", async () => {
    const w = withState(guideWith(), ["h:2", "r:1:2"]);
    expect(usesPatternTable(w)).toBe(true);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(11);
    const merged = merge(blank(), back.workspace);
    expect(merged.guides).toEqual(w.guides);
    const g = merged.guides![0];
    expect(merged.guideProgress![0].widgets[patternKey(`${g.current}/P1`)]).toEqual(["h:2", "r:1:2"]);
    expect(readPatternState(table(), progressFor(merged, g).widgets[patternKey(`${g.current}/P1`)])).toEqual({ hidden: [2], revealed: ["1:2"] });
  });
  it("is refused under envelopes 8, 9 and 10", async () => {
    const w = withState(guideWith(), ["h:2"]);
    for (const version of [8, 9, 10]) await expect(readBackup(await manifestZip(version, w))).rejects.toThrow(/not a valid Lumen/);
    await expect(readBackup(await manifestZip(11, w))).resolves.toMatchObject({ version: 11 });
  });
  it("keeps the older envelope for a guide without pattern tables", async () => {
    const w = guideWith(sheet(null));
    expect(usesPatternTable(w)).toBe(false);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(8);
    await expect(readBackup(await manifestZip(8, w))).resolves.toMatchObject({ version: 8 });
  });
  it("is detected from structure, never from text", async () => {
    const s = sheet(null);
    s.questions[0].prompt = 'Mention "patternTable": {"head":[]} in a prompt.';
    const w = guideWith(s);
    expect(usesPatternTable(w)).toBe(false);
    expect((await readBackup((await exportBackup(w, noMedia)).blob)).version).toBe(8);
  });
  it("covers earlier revisions and sheet study files", () => {
    let w = guideWith();
    w = importGuide(w, { ...sheet(null), title: "SYNTHETIC revised" }, { now: T0 + 1 }).workspace;
    expect(w.guides![0].revisions).toHaveLength(2);
    expect(usesPatternTable(w)).toBe(true);
    const file = (body: string, kind = "sheet") => ({ revisions: [{ kind, body }] });
    const files = (f: unknown) => ({ guides: [], studyFiles: [f] }) as never;
    expect(usesPatternTable(files(file(JSON.stringify(sheet()))))).toBe(true);
    expect(usesPatternTable(files(file(JSON.stringify(sheet(null)))))).toBe(false);
    expect(usesPatternTable(files(file(JSON.stringify(sheet()), "lesson")))).toBe(false);
    expect(usesPatternTable(files(file("not json")))).toBe(false);
  });
});

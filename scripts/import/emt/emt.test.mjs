import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { validateItem, validateMeta, NREMT_DOMAINS } from "../../../src/assessment.ts";
import { runImport } from "./batches.mjs";
import { parseAlbert } from "./albert.mjs";
import { parseExamProse } from "./exam1.mjs";
import { parseStems } from "./stems.mjs";
import { parseAnkiSuspended } from "./anki.mjs";
import { main, parseArgs, REPO_ROOT } from "./emt-batches.mjs";
import { assertOutAllowed } from "./safety.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, "fixtures");
const WORK = path.join(REPO_ROOT, "work", "_emt-test");
const base = (extra = {}) => ({
  vault: path.join(FIX, "vault"),
  itembank: path.join(FIX, "itembank"),
  itembankCourses: path.join(FIX, "itembank-courses"),
  retrieved: "2000-01-01",
  ...extra,
});
const tmpOut = (name) => path.join(WORK, name + "-" + process.pid);
afterAll(() => fs.rmSync(WORK, { recursive: true, force: true }));

const read = (p) => fs.readFileSync(p, "utf8");
const drafts = (res) => res.batches.filter((b) => b.kind === "choice-draft");
const allItems = (res) => drafts(res).flatMap((b) => b.body.items);
const bound = (it) => ({ ...it, source: { ...it.source, id: "s", revision: "r", excerpt: "x" } });

describe("parsers", () => {
  it("parses Albert blocks with types, tags and distractor bullets", () => {
    const text = read(path.join(FIX, "vault/02_Skills_Learning/Courses/EMT/EMT_Ch1_7_Practice_Bank.md"));
    const b = parseAlbert(text);
    expect(b.map((x) => x.label)).toEqual(["Q1", "Q2"]);
    expect(b[0].options).toHaveLength(4);
    expect(b[0].fields.CORRECT).toBe("C");
    expect(b[1].tags.TYPE).toBe("table");
    expect(b[1].pairs).toHaveLength(2);
  });
  it("parses prose exam items, sections and key entries", () => {
    const text = read(path.join(FIX, "vault/02_Skills_Learning/Courses/EMT/EMT_Exam_Bank.md"));
    const p = parseExamProse(text.split("## Quiz C1-B")[0]);
    expect(p.items.map((i) => i.format)).toEqual(["mc", "mr", "table", "build", "dnd", "mc", "mc", "mc"]);
    expect(p.sections.A.domain).toBe("scene-size-up");
    expect(p.sections.A.chapters).toEqual([2]);
    expect(p.sections.B.chapters).toEqual([1, 3, 4, 9]);
    expect(p.sections.D.domain).toBeUndefined();
    expect(p.keys.A2.answer).toBe("A, C");
    expect(p.keys.A3.answer).toBeUndefined();
  });
  it("parses stems and Anki text export", () => {
    const s = parseStems(read(path.join(FIX, "vault/Archive/2026-08_EMT_Chapter_Stems/ch01_stems.md")), "ch1");
    expect(s).toHaveLength(3);
    expect(s[0].pages).toBe("4-5");
    expect(s[1].pages).toBe("3-9");
    expect(s[0].tags).toEqual(["ch1", "R"]);
    expect(s[1].virginiaFlag).toBe(true);
    expect(s[2].virginiaFlag).toBe(false);
    const a = parseAnkiSuspended(read(path.join(FIX, "vault/02_Skills_Learning/Anki/EMT_Anki_Capture.md")));
    expect(a).toHaveLength(3);
    expect(a[2].prompt).toContain("_____");
    expect(a[2].modelAnswer).toContain("hidden words; more");
    expect(a[1].virginiaFlag).toBe(true);
    expect(a[0].tags).not.toContain("future-itembank");
  });
});

describe("conversion", () => {
  const out = tmpOut("conv");
  const res = runImport({ ...base(), out, dryRun: true });
  const items = allItems(res);
  const byLabel = (l) => items.find((i) => i.meta.origin.label === l);

  it("produces the expected formats", () => {
    const c = {};
    for (const i of items) c[i.format] = (c[i.format] ?? 0) + 1;
    expect(c["single-choice"]).toBeGreaterThan(0);
    expect(c["multiple-response"]).toBeGreaterThan(0);
    expect(c["options-table"]).toBeGreaterThan(0);
    expect(c["ordering"]).toBeGreaterThan(0);
    expect(byLabel("Exam 1 B1").format).toBe("ordering");
    expect(byLabel("Exam 1 B1").key).toEqual(["b", "d", "a", "c"]);
  });
  it("converts options tables and drag-and-drop to row=option keys", () => {
    const t = byLabel("Exam 1 A3");
    expect(t.format).toBe("options-table");
    expect(t.rule).toBe("exact-table-v1");
    expect(t.key).toEqual(["r1=a", "r2=b", "r3=a"]);
    const d = byLabel("Exam 1 B2");
    expect(d.key).toEqual(["r1=a", "r2=b", "r3=c"]);
    expect(byLabel("Quiz C1-B Q4").key).toEqual(["r1=a", "r2=b", "r3=a"]);
  });
  it("carries rationales, domain, chapter, target, mental action, pages", () => {
    const a1 = byLabel("Exam 1 A1");
    expect(a1.options[0].rationale).not.toBe("");
    expect(a1.options[1].rationale).toBe("");
    expect(a1.meta.nremtDomain).toBe("scene-size-up");
    expect(a1.meta.aaosChapter).toBe(2);
    expect(byLabel("Exam 1 B1").meta.aaosChapter).toBeUndefined();
    expect(byLabel("Exam 1 B1").meta.nremtDomain).toBe("operations");
    expect(byLabel("Exam 1 D1").meta.nremtDomain).toBeUndefined();
    expect(byLabel("Exam 1 D1").meta.target).toBe("course-final");
    const e = byLabel("Exam bank E2-1");
    expect(e.meta.mentalAction).toBe("contraindication or exception");
    expect(e.meta.target).toBe("both");
    expect(e.meta.aaosChapter).toBe(16);
    expect(e.meta.aaosPages).toBe("656-662");
    expect(e.source.page).toBe(656);
    expect(e.options[0].rationale).not.toBe("");
    const e2 = byLabel("Exam bank E2-2");
    expect(e2.meta.target).toBe("nremt");
    expect(e2.meta.aaosChapter).toBe(11);
    const u = byLabel("Unit 1 Q1");
    expect(u.meta.target).toBe("course-final");
    expect(u.meta.aaosChapter).toBe(1);
    expect(u.meta.aaosPages).toBe("4-7");
    expect(u.source.page).toBe(4);
    expect(u.options[0].rationale).not.toBe("");
  });
  it("flags training variants and Virginia items", () => {
    expect(byLabel("Quiz C1-B Q2").meta.trainingVariant).toBeUndefined();
    expect(byLabel("Quiz C1-B Q3").meta.trainingVariant).toBe(true);
    expect(byLabel("Exam 1 A2").meta.trainingVariant).toBeUndefined();
    const v = byLabel("Exam 1 B3");
    expect(v.meta.jurisdiction).toBe("virginia");
    expect(v.meta.audit.note).toContain("Virginia regulatory detail unverified; needs a dated OEMS or protocol record");
    expect(byLabel("Exam 1 A1").meta.jurisdiction).toBe("national");
  });
  it("skips what it cannot convert, with reasons", () => {
    const m = res.manifest.batches;
    const quiz = m.find((b) => b.batchId.startsWith("emt-quiz-c1b-"));
    expect(quiz.skipped).toEqual([{ label: "Quiz C1-B Q7", reason: "a row names an unknown category" }]);
    const unit = m.find((b) => b.batchId.startsWith("emt-unit1-"));
    expect(unit.skipped).toHaveLength(1);
    expect(unit.skipped[0].reason).toMatch(/short-answer/);
  });
  it("writes seed files, not choice drafts, for stems and Anki notes", () => {
    const seeds = res.batches.filter((b) => b.kind === "prompt-seeds");
    expect(seeds.map((s) => s.slug)).toEqual(["stems-ch01", "anki-future-itembank"]);
    for (const s of seeds) {
      expect(Object.keys(s.body)).toEqual(["batchId", "kind", "note", "prompts"]);
      expect(s.body.kind).toBe("prompt-seeds");
      expect(s.body.note).toBe("agent model answers are not evidence of what the learner knew");
      for (const p of s.body.prompts)
        expect(Object.keys(p)).toEqual(["label", "prompt", "modelAnswer", "pages", "tags", "virginiaFlag"]);
    }
  });
});

describe("draft rules and real validators", () => {
  const res = runImport({ ...base(), out: tmpOut("val"), dryRun: true });
  const items = allItems(res);
  it("has items", () => expect(items.length).toBeGreaterThan(15));
  it("every item is draft, agent-keyed, authority-free, unbound", () => {
    for (const i of items) {
      expect(i.meta.status).toBe("draft");
      expect(i.meta.keyOrigin).toBe("agent");
      expect("authority" in i.meta).toBe(false);
      expect(i.meta.audit.rights).toBe("unknown");
      expect(i.meta.audit.accuracy).toBe("unchecked");
      expect(i.meta.audit.currency.checked).toBe("");
      expect(i.hints).toEqual([]);
      expect(i.revision).toBe(1);
      expect(i.source.id).toBe("");
      expect(i.source.revision).toBe("");
      expect(i.source.excerpt).toBe("");
      expect(i.source.title.endsWith("(unbound)")).toBe(true);
    }
  });
  it("passes validateItem once a dummy source is bound, and validateMeta as is", () => {
    for (const i of items) {
      expect(() => validateItem(bound(i)), i.id).not.toThrow();
      expect(() => validateMeta(i.meta), i.id).not.toThrow();
      if (i.meta.nremtDomain) expect(NREMT_DOMAINS.some((d) => d.id === i.meta.nremtDomain)).toBe(true);
    }
  });
  it("uses deterministic ids: <batchId>:<n>", () => {
    for (const b of drafts(res)) {
      expect(b.body.id).toBe(b.batchId);
      expect(b.body.updated).toBe(0);
      expect(b.body.title.startsWith("EMT import · ")).toBe(true);
      b.body.items.forEach((i) => expect(i.id.startsWith(b.batchId + ":")).toBe(true));
      expect(new Set(b.body.items.map((i) => i.id)).size).toBe(b.body.items.length);
    }
  });
});

describe("idempotence and batch ids", () => {
  it("rewrites byte-identical files on a second run", () => {
    const out = tmpOut("idem");
    runImport({ ...base(), out });
    const first = Object.fromEntries(fs.readdirSync(out).map((f) => [f, read(path.join(out, f))]));
    const second = runImport({ ...base(), out, retrieved: "2099-12-31" });
    const files = fs.readdirSync(out);
    expect(files.sort()).toEqual(Object.keys(first).sort());
    for (const f of files) expect(read(path.join(out, f)), f).toBe(first[f]);
    expect(second.files.length).toBe(files.length);
    expect(first["manifest.json"]).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
  it("changes the batch id (new file) when source bytes change", () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), "emt-fix-"));
    fs.cpSync(FIX, copy, { recursive: true });
    const out = tmpOut("chg");
    const a = runImport({ ...base({ vault: path.join(copy, "vault"), itembank: path.join(copy, "itembank"), itembankCourses: path.join(copy, "itembank-courses") }), out });
    fs.appendFileSync(path.join(copy, "vault/02_Skills_Learning/Courses/EMT/EMT_Ch1_7_Practice_Bank.md"), "\nSYNTHETIC trailing change\n");
    const b = runImport({ ...base({ vault: path.join(copy, "vault"), itembank: path.join(copy, "itembank"), itembankCourses: path.join(copy, "itembank-courses") }), out });
    const id = (r) => r.manifest.batches.find((x) => x.batchId.startsWith("emt-ch1-7-practice-")).batchId;
    expect(id(a)).not.toBe(id(b));
    expect(id(a)).toMatch(/^emt-ch1-7-practice-[0-9a-f]{8}$/);
    // Untouched sources keep their ids.
    const same = (r) => r.manifest.batches.find((x) => x.batchId.startsWith("emt-exam1-")).batchId;
    expect(same(a)).toBe(same(b));
    expect(fs.existsSync(path.join(out, id(a) + ".draft.json"))).toBe(true);
    expect(fs.existsSync(path.join(out, id(b) + ".draft.json"))).toBe(true);
    fs.rmSync(copy, { recursive: true, force: true });
  });
  it("--only limits batches", () => {
    const r = runImport({ ...base({ only: ["stems"] }), out: tmpOut("only"), dryRun: true });
    expect(r.manifest.batches.map((b) => b.batchId.split("-").slice(0, 3).join("-"))).toEqual(["emt-stems-ch01"]);
  });
  it("does not write on --dry-run", () => {
    const out = tmpOut("dry");
    runImport({ ...base(), out, dryRun: true });
    expect(fs.existsSync(out)).toBe(false);
  });
});

describe("output safety", () => {
  it("refuses out-dirs outside <repo>/work/", () => {
    for (const bad of [os.tmpdir(), REPO_ROOT, path.join(REPO_ROOT, "src"), path.join(REPO_ROOT, "work"), path.join(REPO_ROOT, "work", "..", "x"), "/", path.join(os.homedir(), "Library/Application Support/Google/Chrome/Default/IndexedDB")])
      expect(() => assertOutAllowed(bad, REPO_ROOT), bad).toThrow(/Refusing/);
  });
  it("refuses browser profile and database paths even inside work/", () => {
    for (const bad of ["work/x/IndexedDB", "work/browser-profiles/p", "work/a/collection.anki2", "work/a/chrome-profile/Default"])
      expect(() => assertOutAllowed(path.join(REPO_ROOT, bad), REPO_ROOT), bad).toThrow(/Refusing/);
  });
  it("accepts subfolders of work/", () => {
    expect(() => assertOutAllowed(path.join(REPO_ROOT, "work", "emt-import"), REPO_ROOT)).not.toThrow();
  });
  it("the CLI refuses a bad --out before reading or writing", () => {
    expect(() => main(["--out", os.tmpdir(), "--vault", path.join(FIX, "vault")])).toThrow(/Refusing/);
    expect(() => main(["--out", "../outside"])).toThrow(/Refusing/);
  });
  it("parses CLI flags", () => {
    const a = parseArgs(["--vault", "v", "--itembank", "i", "--itembank-courses", "c", "--out", "o", "--dry-run", "--only", "a,b"]);
    expect(a).toMatchObject({ vault: "v", itembank: "i", itembankCourses: "c", out: "o", dryRun: true, only: ["a", "b"] });
    expect(() => parseArgs(["--nope"])).toThrow();
  });
});

// Runs only when the real importer output exists locally. Prints no text.
const REAL = path.join(REPO_ROOT, "work", "emt-import");
describe.skipIf(!fs.existsSync(path.join(REAL, "manifest.json")))("real output (local only)", () => {
  it("every real draft item passes the real validators after binding a dummy source", () => {
    const files = fs.readdirSync(REAL).filter((f) => f.endsWith(".draft.json"));
    expect(files.length).toBeGreaterThan(0);
    let n = 0;
    for (const f of files) {
      const body = JSON.parse(read(path.join(REAL, f)));
      expect(Object.keys(body)).toEqual(["id", "title", "items", "updated"]);
      for (const i of body.items) {
        n++;
        expect(() => validateItem(bound(i)), i.id).not.toThrow();
        expect(i.meta.status).toBe("draft");
        expect(i.meta.keyOrigin).toBe("agent");
        expect("authority" in i.meta).toBe(false);
      }
    }
    expect(n).toBeGreaterThan(0);
  });
});

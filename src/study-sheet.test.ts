import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inline, renderQuestion, renderStudySheetHtml, renderVisual, validateStudySheet, type StudySheet } from "./study-sheet";

const er2 = (): StudySheet => JSON.parse(readFileSync("scripts/study-sheet/math1400-er2.sheet.json", "utf8"));

const mini = (): StudySheet => ({
  schema: "lumen-study-sheet-1",
  id: "mini",
  title: "Mini",
  source: { label: "Synthetic" },
  styles: [{ id: "s", name: "Pick", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [{ id: "A1", style: "s", prompt: "Count <it>", steps: ["2 × 3 = **6**"], teach: "Multiply stages." }],
});

describe("study sheet", () => {
  it("validates the MATH 1400 ER2 example", () => {
    const s = er2();
    expect(validateStudySheet(s)).toEqual([]);
    expect(s.questions).toHaveLength(100);
    expect(s.questions.filter((q) => q.readings?.length).length).toBe(20);
    expect(s.source.label).toMatch(/study note/);
  });

  it("renders every style lesson, question card and the read-first table", () => {
    const html = renderStudySheetHtml(er2());
    expect((html.match(/class="lesson"/g) ?? []).length).toBe(er2().styles.length);
    expect((html.match(/<div class="q[ "]/g) ?? []).length).toBe(100);
    expect(html).toContain("Read this first");
    expect(html).toContain("Possible readings");
    expect(html).toContain("<b>Teach:</b>");
  });

  it("escapes HTML in prompts and keeps only bold/italic markup", () => {
    const html = renderQuestion(mini().questions[0]);
    expect(html).toContain("Count &lt;it&gt;");
    expect(html).toContain("<b>6</b>");
    expect(inline("<script>x</script> *a* **b**")).toBe("&lt;script&gt;x&lt;/script&gt; <i>a</i> <b>b</b>");
  });

  it("reports structural problems", () => {
    const s = mini();
    s.questions.push({ ...s.questions[0], style: "missing", teach: "", visual: { kind: "nope" } as never });
    const errs = validateStudySheet(s);
    expect(errs.join("\n")).toMatch(/duplicate question A1/);
    expect(errs.join("\n")).toMatch(/unknown style missing/);
    expect(errs.join("\n")).toMatch(/Teach line/);
    expect(errs.join("\n")).toMatch(/unknown visual kind nope/);
    const noSource = mini();
    noSource.source.label = "";
    expect(validateStudySheet(noSource).join("\n")).toMatch(/source.label/);
    expect(() => renderStudySheetHtml(s)).toThrow(/Invalid study sheet/);
  });

  it("computes lattice path counts and Pascal entries from the spec", () => {
    const lat = renderVisual({ kind: "lattice", a: 6, b: 4, nums: true, avoid: [2, 2] });
    expect(lat).toContain(">120<");
    expect(lat).toContain(">X<");
    const pas = renderVisual({ kind: "pascal", rows: 13, res: [[12, 5]] });
    expect(pas).toContain('class="c res">792<');
  });

  it("derives Venn regions and bar values", () => {
    const v = renderVisual({ kind: "venn2", nA: 35, nB: 30, both: 20, total: 60 });
    expect(v).toContain(">15<");
    expect(renderVisual({ kind: "bars", values: [1, 9, 36], highlight: [0] })).toContain('fill="#2b8a3e"');
  });
});

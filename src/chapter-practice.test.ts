import { describe, expect, it } from "vitest";
import { blank } from "./model";
import { parseAssessmentDraft, recordSourceReview, saveCollection, startRun, discloseDefinition, checkPractice, answerRun } from "./assessment";
import { buildPractice } from "./emt";
import { termsIn } from "./MedicalTerms";

const context = [{ kind: "source" as const, id: "s", revision: "r", title: "Synthetic", text: "A circle is round; a triangle has corners." }];
const row = (id: string, text: string) => ({ id, text, rationale: "Reason based on the source." });
const classification = { prompt: "Sort the shapes", format: "category-sort", options: [row("a", "Round"), row("b", "Angular")], rows: [row("x", "Circle"), row("y", "Triangle")], key: ["x=a", "y=b"], rule: "exact-table-v1", explanation: "Compare shapes.", hints: [], sourceId: "s", meta: { aaosChapter: 26, status: "verified" } };
const draft = (q: object) => parseAssessmentDraft({ title: "Practice", items: [q] }, context, "artifact");
describe("chapter practice and interactive generation", () => {
  it("parses all interactive formats as source-bound drafts and rejects bad keys", () => {
    for (const q of [classification, { ...classification, format: "options-table" }, { ...classification, format: "build-list", rows: undefined, options: [row("a", "First"), row("b", "Second"), row("c", "Omit")], key: ["a", "b"], rule: "exact-sequence-v1" }]) {
      const item = draft(q).items[0];
      expect(item.meta?.status).toBe("draft");
      expect(item.source.revision).toBe("r");
    }
    expect(() => draft({ ...classification, key: ["x=a"] })).toThrow();
    expect(() => draft({ ...classification, sourceId: "other" })).toThrow();
  });
  it("selects reviewed chapter items and records definition use as assisted, while tests forbid it", () => {
    let w = blank();
    w.sources = [{ id: "s", title: "Synthetic", location: "", author: "", kind: "text", current: "r", missing: false, revisions: [{ id: "r", text: context[0].text, original: context[0].text, name: "s", created: 1, modified: 1 }] }];
    const q = recordSourceReview(draft(classification).items[0], "Reviewer", "2026-10-31", "Checked");
    w = saveCollection(w, { id: "c", title: "Chapter", items: [q], updated: 1 });
    expect(buildPractice(w, { chapters: [26] }, 10, "even").items).toHaveLength(1);
    expect(buildPractice(w, { chapters: [27] }, 10, "even").items).toHaveLength(0);
    const c = w.questionCollections![0];
    w = startRun(w, c, "practice", c.items, 0, 1000);
    const id = w.assessmentRuns!.at(-1)!.id;
    w = discloseDefinition(w, id, q.id, "shock");
    w = answerRun(w, id, q.id, q.key);
    w = checkPractice(w, id, q.id);
    expect(w.questionAttempts!.at(-1)!.assistance).toBe("assisted");
    let t = startRun(w, c, "test", c.items, 0, 1000);
    expect(() => discloseDefinition(t, t.assessmentRuns!.at(-1)!.id, q.id, "shock")).toThrow();
  });
  it("matches whole medical terms without substituting nearby words", () => {
    expect(termsIn("Cyanosis and shock").map((x) => x.term)).toEqual(["cyanosis", "shock"]);
    expect(termsIn("shocking")).toHaveLength(0);
  });
});

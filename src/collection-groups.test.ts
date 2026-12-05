import { describe, expect, it } from "vitest";
import { collectionGroups } from "./collection-groups";

const item = (id: string, sourceId: string, sourceTitle: string) => ({
  id, source: { id: sourceId, revision: "r", title: sourceTitle, excerpt: "x" },
});
const col = (id: string, title: string, items = [item(id + "q", "s-" + id, "Pamphlet " + id)]) =>
  ({ id, title, items, updated: 1 });
const ws = (collections: any[], courses: any[] = []) =>
  ({ courses, questionCollections: collections, sets: [], sources: [], notes: [], artifacts: [], sessions: [], courseGraphs: [] }) as any;

describe("collectionGroups", () => {
  it("groups unlinked collections by the title prefix and sorts A-Z", () => {
    const g = collectionGroups(ws([col("1", "EMT · Airway"), col("2", "Chem · Acids"), col("3", "EMT · Bleeding")]));
    expect(g.map((x) => x.label)).toEqual(["Chem", "EMT"]);
    expect(g[1].collections.map((c) => c.title)).toEqual(["EMT · Airway", "EMT · Bleeding"]);
    expect(g.every((x) => x.kind === "topic")).toBe(true);
  });
  it("falls back to the source title most items cite", () => {
    const items = [item("a", "s1", "Field Guide"), item("b", "s2", "Other Book"), item("c", "s1", "Field Guide")];
    const g = collectionGroups(ws([col("1", "Untitled mix", items)]));
    expect(g).toHaveLength(1);
    expect(g[0].label).toBe("Field Guide");
  });
  it("puts collections with no prefix and no source title in Other, last", () => {
    const blank = [item("a", "s1", "")];
    const g = collectionGroups(ws([col("1", "Loose", blank), col("2", "Zed · One"), col("3", "Alpha · One")]));
    expect(g.map((x) => x.label)).toEqual(["Alpha", "Zed", "Other"]);
    expect(g[2].kind).toBe("other");
  });
  it("lists course-linked collections first, labelled by course title", () => {
    const course = { id: "c1", title: "BIO 101 · Biology", objectives: [{ id: "o1", sourceId: "s-1" }], studySetIds: [] };
    const g = collectionGroups(ws([col("1", "EMT · Airway"), col("2", "Cells quiz")], [course]));
    expect(g[0]).toMatchObject({ kind: "course", label: "BIO 101 · Biology", courseId: "c1" });
    expect(g[0].collections.map((c) => c.id)).toEqual(["1"]);
    expect(g.slice(1).some((x) => x.collections.some((c) => c.id === "1"))).toBe(false);
  });
  it("is stable and places every collection exactly once", () => {
    const cols = Array.from({ length: 20 }, (_, i) => col(String(i), i % 3 ? `T${i % 4} · n${i}` : `loose ${i}`, [item("q" + i, "s", i % 2 ? "" : "Src")]));
    const a = collectionGroups(ws(cols)), b = collectionGroups(ws([...cols].reverse()));
    expect(a).toEqual(b);
    const ids = a.flatMap((x) => x.collections.map((c) => c.id)).sort();
    expect(ids).toEqual(cols.map((c) => c.id).sort());
  });
  it("returns no groups when there are no collections", () => {
    expect(collectionGroups(ws([]))).toEqual([]);
  });
});

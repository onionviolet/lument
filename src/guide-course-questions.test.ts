import { describe, expect, it } from "vitest";
import { collectionGroups } from "./collection-groups";
import { courseIndex } from "./course-index";
import { courseResources } from "./course-workspace";
import { blank, type Workspace } from "./model";

const course = (id: string) => ({ id, title: "Synthetic " + id, subject: "F", description: "", objectives: [] }) as any;
const q = (id: string, guideId?: string) => ({
  id, source: { id: "guide-review:" + (guideId ?? "none"), revision: "r", title: "Review", excerpt: "x" },
  ...(guideId ? { meta: { guideRef: { guideId, revisionId: "r", itemId: "Q1" } } } : {}),
}) as any;

function ws(): Workspace {
  return {
    ...blank(),
    courses: [course("c1"), course("c2")],
    guides: [{ id: "g1", courseId: "c1" }, { id: "g2" }] as any,
    questionCollections: [
      { id: "a", title: "From c1 guide", items: [q("qa", "g1")], updated: 1 },
      { id: "b", title: "From unfiled guide", items: [q("qb", "g2")], updated: 1 },
      { id: "c", title: "No guide link", items: [q("qc")], updated: 1 },
    ] as any,
  };
}

describe("questions drafted from a course guide", () => {
  it("belong to the guide's course only", () => {
    const w = ws();
    const c1 = courseResources(w, w.courses[0]);
    expect(c1.collections.map((c) => c.id)).toEqual(["a"]);
    expect(c1.includesQuestion(q("qa", "g1"))).toBe(true);
    expect(c1.includesQuestion(q("qb", "g2"))).toBe(false);
    expect(courseResources(w, w.courses[1]).collections).toEqual([]);
    // Library and the filing review read the same membership.
    expect(courseIndex(w).ofCollection.get("a")?.id).toBe("c1");
    expect(courseIndex(w).ofCollection.has("b")).toBe(false);
    expect(collectionGroups(w).find((g) => g.kind === "course")).toMatchObject({ courseId: "c1" });
  });
});

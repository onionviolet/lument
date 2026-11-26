import { describe, expect, it } from "vitest";
import { isNewPlace, navOrder, parseHash, routes, toHash } from "./routes";

describe("routes", () => {
  it("lists every nav page in the route table", () => {
    for (const p of navOrder) expect(routes[p]?.nav).toBe(true);
  });

  it("round-trips a source position through the hash", () => {
    const n = { page: "sources", courseId: "c 1", sourceId: "s/1", sourceRevision: "r2", sourcePage: 4 };
    const parsed = parseHash(toHash(n));
    expect(parsed).toEqual({ kind: "position", position: n });
  });

  it("drops fields that do not belong to the page", () => {
    const hash = toHash({ page: "courses", courseId: "c", sourceId: "s", selected: "x", sessionId: "y", mode: "Learn" });
    expect(hash).toBe("#page=courses&course=c");
  });

  it("preserves the checked question when returning to a course practice run", () => {
    const position = { page: "courses", courseId: "course", quizRunId: "run", quizItemId: "item" };
    expect(parseHash(toHash(position))).toEqual({ kind: "position", position });
    expect(toHash({ ...position, courseId: undefined })).toBe("#page=courses");
  });

  it("carries the citation's return destination only on source links for a run", () => {
    const position = { page: "sources", sourceId: "s", quizRunId: "r", quizItemId: "q", quizOrigin: "questions" as const };
    expect(parseHash(toHash(position))).toEqual({ kind: "position", position });
    expect(toHash({ ...position, page: "questions" })).toBe("#page=questions&run=r&question=q");
    expect(toHash({ ...position, quizRunId: undefined })).not.toContain("from=");
  });

  it("keeps study session and mode", () => {
    const n = { page: "study", selected: "set1", sessionId: "run1", mode: "Learn" as const };
    expect(parseHash(toHash(n))).toEqual({ kind: "position", position: n });
  });

  it("treats older single-key links as legacy", () => {
    const parsed = parseHash("#course=abc");
    expect(parsed.kind).toBe("legacy");
    if (parsed.kind === "legacy") expect(parsed.params.get("course")).toBe("abc");
    expect(parseHash("#capture=1").kind).toBe("legacy");
  });

  it("ignores empty, unknown and malformed hashes", () => {
    expect(parseHash("")).toEqual({ kind: "none" });
    expect(parseHash("#")).toEqual({ kind: "none" });
    expect(parseHash("#page=nowhere")).toEqual({ kind: "none" });
    expect(parseHash("#page=sources&source=s&p=-2")).toEqual({ kind: "position", position: { page: "sources", sourceId: "s" } });
  });

  it("pushes history for a new place and replaces for a page scroll", () => {
    const a = { page: "sources", sourceId: "s", sourcePage: 1 };
    expect(isNewPlace(a, { ...a, sourcePage: 2 })).toBe(false);
    expect(isNewPlace(a, { ...a, sourceId: "t" })).toBe(true);
    expect(isNewPlace(a, { page: "home" })).toBe(true);
    expect(isNewPlace(undefined, a)).toBe(false);
  });
});

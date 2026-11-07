import type { AIArtifact, ContextItem, Workspace } from "./model";
import { belongsToCourse, linkNoteToCourse } from "./course-workspace";
import { tagsOf, withHistory } from "./note-links";

const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const exact = (x: unknown, keys: string[]): x is Record<string, unknown> =>
  object(x) && Object.keys(x).every((k) => keys.includes(k));

// A construction job produces a proposal, never direct writes or executable actions.
export function parseNoteOrganization(a: AIArtifact) {
  const value: unknown = JSON.parse(a.body);
  if (
    !exact(value, ["proposals"]) ||
    !Array.isArray(value.proposals) ||
    !value.proposals.length ||
    value.proposals.length > 30
  )
    throw new Error("Organization needs 1–30 note proposals.");
  const seen = new Set<string>();
  const proposals = value.proposals.map((p: unknown) => {
    if (
      !exact(p, ["noteId", "courseIds", "tags", "reason"]) ||
      typeof p.noteId !== "string" ||
      seen.has(p.noteId) ||
      !a.context.some((c) => c.kind === "note" && c.id === p.noteId) ||
      typeof p.reason !== "string" ||
      !p.reason.trim() ||
      p.reason.length > 2000
    )
      throw new Error(
        "Each proposal needs one distinct selected note and a rationale.",
      );
    seen.add(p.noteId);
    function strings(x: unknown): string[] {
      if (
        !Array.isArray(x) ||
        x.length > 8 ||
        x.some((v) => typeof v !== "string") ||
        new Set(x).size !== x.length
      )
        throw new Error(
          "Use at most eight distinct course links and topic tags per note.",
        );
      return x as string[];
    }
    const courseIds = strings(p.courseIds),
      tags = strings(p.tags);
    if (
      courseIds.some(
        (id) => !a.context.some((c) => c.kind === "course" && c.id === id),
      )
    )
      throw new Error("A proposed course was not selected for this request.");
    if (
      tags.some(
        (tag) => tag.length > 80 || !/^[A-Za-z][\w-]*(?:\/[\w-]+)*$/.test(tag),
      )
    )
      throw new Error(
        "Topic tags must be plain slash-separated names, without #.",
      );
    return {
      noteId: p.noteId,
      courseIds,
      tags: [...new Set(tags.map((t) => t.toLowerCase()))],
      reason: p.reason,
    };
  });
  return { type: "note-organization" as const, proposals };
}

// Freeze complete notes for an inspectable request. Never send search truncations.
export function organizationContext(w: Workspace, selected: ContextItem[]) {
  const context = selected
    .filter((c) => c.kind === "note" || c.kind === "course")
    .map((c) => {
      if (c.kind === "note") {
        const n = w.notes.find((n) => n.id === c.id);
        if (!n) throw new Error("A selected note is missing.");
        return {
          kind: "note" as const,
          id: n.id,
          title: n.title,
          text: n.body,
          sourceId: n.sourceId,
          revision: n.sourceRevision,
        };
      }
      const course = w.courses.find((course) => course.id === c.id);
      if (!course) throw new Error("A selected course is missing.");
      return {
        kind: "course" as const,
        id: course.id,
        title: course.title,
        text: course.description,
      };
    });
  if (!context.some((c) => c.kind === "note"))
    throw new Error("Select saved notes to organize first.");
  return context;
}

export function applyNoteOrganization(w: Workspace, a: AIArtifact): Workspace {
  const saved = w.artifacts?.find((x) => x.id === a.id);
  if (!saved || saved.targetIds.length || saved.status === "accepted")
    throw new Error("Organization is missing or has already been applied.");
  if (
    a.status !== "reviewed" ||
    saved.status !== "reviewed" ||
    saved.body !== a.body ||
    JSON.stringify(saved.context) !== JSON.stringify(a.context)
  )
    throw new Error(
      "Review the current organization draft before applying it.",
    );
  const { proposals } = parseNoteOrganization(a);
  // Validate every base before changing anything, including courses that changed title.
  for (const c of a.context) {
    if (c.kind === "note") {
      const n = w.notes.find((n) => n.id === c.id);
      if (
        !n ||
        n.title !== c.title ||
        n.body !== c.text ||
        n.sourceId !== c.sourceId ||
        n.sourceRevision !== c.revision
      )
        throw new Error(
          "A selected note changed or is missing. Generate a fresh organization draft.",
        );
    } else if (c.kind === "course") {
      const course = w.courses.find((x) => x.id === c.id);
      if (!course || course.title !== c.title || course.description !== c.text)
        throw new Error(
          "A selected course changed or is missing. Generate a fresh organization draft.",
        );
    }
  }
  const now = Date.now();
  const notes = w.notes.map((n) => {
    const p = proposals.find((p) => p.noteId === n.id);
    if (!p) return n;
    let after = n;
    for (const courseId of p.courseIds) {
      const course = w.courses.find((c) => c.id === courseId)!;
      if (!belongsToCourse(after, course))
        after = linkNoteToCourse(after, course);
    }
    const existing = tagsOf(after.body);
    const added = p.tags.filter((t) => !existing.includes(t));
    if (added.length)
      after = {
        ...after,
        body: after.body + "\n\n" + added.map((t) => "#" + t).join(" "),
      };
    return after.body === n.body
      ? n
      : withHistory(n, { ...after, updated: now }, true);
  });
  return {
    ...w,
    notes,
    artifacts: w.artifacts!.map((x) =>
      x.id === a.id
        ? {
            ...x,
            status: "accepted",
            updated: now,
            targetIds: proposals.map((p) => p.noteId),
          }
        : x,
    ),
  };
}

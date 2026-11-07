import { id, type Course, type Source, type Workspace } from "./model";
import { readCourseGraph, saveCourseGraph } from "./course-graph";
import { extractObjectives } from "./emt-objectives";
import { activeTest } from "./assessment";

export interface IntakeObjective {
  sourceId: string;
  revision: string;
  sourceTitle: string;
  title: string;
  section: string;
}
export interface IntakePlan {
  courseId: string;
  baseRevision: string;
  sources: { id: string; revision: string; text: string }[];
  objectives: IntakeObjective[];
  warnings: string[];
}
const heading =
  /^(?:#{1,6}\s*)?(?:\*\*)?\s*(?:(?:course|learning|module|unit|knowledge|skills?|student)\s+)?(?:objectives?|outcomes?|competencies)(?:\s+(?:and|&)\s+(?:objectives?|outcomes?))?\s*:?(?:\*\*)?\s*$/i;
const stop =
  /^(?:#{1,6}\s+|(?:course\s+)?(?:schedule|calendar|assignments?|assessment|grading|polic(?:y|ies)|materials|readings?|required\s+texts?|instructor|attendance)\b.*:?\s*$)/i;
const list = /^\s*(?:(?:\d{1,3}|[A-Za-z])[.)]|[-*•])\s*(\S.*)$/;
const verb =
  /^(?:identify|describe|explain|discuss|demonstrate|apply|analy[sz]e|compare|evaluate|create|write|trace|use|define|recognize|perform|solve|construct|interpret|calculate|understand|list|develop|distinguish|summari[sz]e|implement|design|read|communicate|apply)\b/i;
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();

// Extract only explicit objective/outcome sections. This is a conservative local
// parser, not a guarantee that a syllabus contains no other assessed material.
export function outlineObjectives(source: Source) {
  const rev = source.revisions.find((r) => r.id === source.current);
  if (!rev || source.missing) return [];
  const lines = rev.text.replace(/\r\n/g, "\n").split("\n");
  const found: { title: string; section: string }[] = [];
  let section = "",
    last = -1;
  for (const raw of lines) {
    const line = raw.trim();
    if (heading.test(line)) {
      section = norm(
        line
          .replace(/^#+\s*/, "")
          .replace(/\*\*/g, "")
          .replace(/:$/, ""),
      );
      last = -1;
      continue;
    }
    if (!section || !line) continue;
    if (stop.test(line)) {
      section = "";
      last = -1;
      continue;
    }
    const item = line.match(list);
    if (item || verb.test(line)) {
      const title = norm(item ? item[1] : line);
      if (title.length >= 8 && title.length <= 1000) {
        found.push({ title, section });
        last = found.length - 1;
      }
    } else if (last >= 0 && !/^\s/.test(raw) && line.length > 150) {
      // Do not silently attach a long block without an objective marker.
      last = -1;
    } else if (
      last >= 0 &&
      /^\s{2,}\S/.test(raw) &&
      found[last].title.length + line.length < 1000
    ) {
      found[last].title = norm(found[last].title + " " + line);
    }
  }
  // The saved AAOS outlines have a specialized, already-tested extractor.
  if (/aaos|jbl/i.test(source.title)) {
    const aaos = extractObjectives(rev.text);
    if (aaos.length)
      return aaos.map((o) => ({
        sourceId: source.id,
        revision: rev.id,
        sourceTitle: source.title,
        title: o.text,
        section:
          o.kind === "skill" ? "Skills objectives" : "Knowledge objectives",
      }));
  }
  return found
    .filter(
      (o, i, a) =>
        a.findIndex(
          (x) =>
            norm(x.title).toLocaleLowerCase() ===
            norm(o.title).toLocaleLowerCase(),
        ) === i,
    )
    .map((o) => ({
      sourceId: source.id,
      revision: rev.id,
      sourceTitle: source.title,
      ...o,
    }));
}
export function planCourseIntake(
  w: Workspace,
  course: Course,
  sourceIds: string[],
): IntakePlan {
  const graph = readCourseGraph(w, course);
  const unique = [...new Set(sourceIds)];
  if (!unique.length) throw new Error("Choose at least one saved source.");
  const sources = unique.map((id) => {
    const s = w.sources.find((x) => x.id === id);
    if (!s || s.missing || !s.revisions.some((r) => r.id === s.current))
      throw new Error("A selected source or revision is unavailable.");
    return s;
  });
  const objectives = sources.flatMap(outlineObjectives);
  return {
    courseId: course.id,
    baseRevision: graph.document?.revisions.at(-1)?.id || "legacy",
    sources: sources.map((s) => ({
      id: s.id,
      revision: s.current,
      text: s.revisions.find((r) => r.id === s.current)!.text,
    })),
    objectives,
    warnings: sources
      .filter((s) => !objectives.some((o) => o.sourceId === s.id))
      .map(
        (s) =>
          `No explicit objective section extracted from ${s.title}. Inspect it or add objectives manually.`,
      ),
  };
}
export function applyCourseIntake(
  w: Workspace,
  course: Course,
  plan: IntakePlan,
  accepted: IntakeObjective[],
) {
  if (activeTest(w))
    throw new Error("Submit the active test before changing course materials.");
  if (course.id !== plan.courseId || !w.courses.some((c) => c.id === course.id))
    throw new Error("Course changed or is unavailable.");
  if (
    plan.sources.some(
      (p) =>
        !w.sources.some(
          (s) =>
            s.id === p.id &&
            !s.missing &&
            s.current === p.revision &&
            s.revisions.some((r) => r.id === p.revision && r.text === p.text),
        ),
    )
  )
    throw new Error(
      "A source changed. Refresh the objective preview before saving.",
    );
  const current = readCourseGraph(w, course);
  if (
    (current.document?.revisions.at(-1)?.id || "legacy") !== plan.baseRevision
  )
    throw new Error(
      "Course structure changed. Refresh the objective preview before saving.",
    );
  const allowed = new Set(plan.objectives.map((o) => JSON.stringify(o)));
  if (accepted.some((o) => !allowed.has(JSON.stringify(o))))
    throw new Error("An objective was not in this preview.");
  const graph = structuredClone(current.graph);
  graph.objectives ||= [];
  let added = 0;
  for (const item of accepted) {
    const duplicate =
      graph.objectives.some(
        (o) =>
          o.sourceId === item.sourceId &&
          norm(o.title).toLocaleLowerCase() ===
            norm(item.title).toLocaleLowerCase(),
      ) ||
      course.objectives.some(
        (o) =>
          o.sourceId === item.sourceId &&
          norm(o.title).toLocaleLowerCase() ===
            norm(item.title).toLocaleLowerCase(),
      );
    if (duplicate) continue;
    const unitId = `intake:${item.sourceId}`;
    let unit = graph.units.find((u) => u.id === unitId);
    if (!unit) {
      unit = { id: unitId, title: item.sourceTitle, objectiveIds: [] };
      graph.units.push(unit);
    } else if (unit.title !== item.sourceTitle)
      throw new Error(
        "An intake unit has changed. Review the course structure before importing.",
      );
    const objectiveId = id();
    graph.objectives.push({
      id: objectiveId,
      title: item.title,
      sourceId: item.sourceId,
      sourceRevision: item.revision,
    });
    unit.objectiveIds.push(objectiveId);
    added++;
  }
  return {
    workspace: added ? saveCourseGraph(w, course, graph, plan.baseRevision) : w,
    added,
  };
}

import { id, type Course, type Note, type Workspace } from "./model";
import { courseLink } from "./course-reference";

export interface CourseUnit {
  id: string;
  title: string;
  objectiveIds: string[];
}
export interface GraphObjective {
  id: string;
  title: string;
  noteId?: string;
  sourceId?: string;
  sourceRevision?: string;
}
export interface CourseGraph {
  objectives?: GraphObjective[];
  units: CourseUnit[];
  prerequisites: Record<string, string[]>;
  artifacts: Record<string, string[]>;
}
interface GraphRevision {
  id: string;
  created: number;
  graph: CourseGraph;
}
interface GraphDocument {
  version: 1;
  courseId: string;
  revisions: GraphRevision[];
}
const marker = "```lumen-course-graph\n";
const graphTitle = (courseId: string) => `Course structure · ${courseId}`;

// Ordinary portable note content keeps older clients lossless. No learner store
// migration is needed. Every accepted topology remains an immutable revision.
export function readCourseGraph(
  w: Workspace,
  course: Course,
  allowMissingReferences = false,
): {
  graph: CourseGraph;
  note?: Note;
  document?: GraphDocument;
} {
  const notes = w.notes.filter(
    (n) =>
      n.title === graphTitle(course.id) ||
      (n.body.includes(marker) &&
        (n.body.includes(`](#course=${encodeURIComponent(course.id)})`) ||
          (() => {
            const start = n.body.indexOf(marker) + marker.length;
            const end = n.body.indexOf("\n```", start);
            try {
              return (
                JSON.parse(n.body.slice(start, end)).courseId === course.id
              );
            } catch {
              return false;
            }
          })())),
  );
  if (notes.length > 1)
    throw new Error(
      "Multiple structure notes exist. Resolve the duplicate notes before editing.",
    );
  const note = notes[0];
  if (!note)
    return {
      graph: {
        units: [
          {
            id: `legacy-${course.id}`,
            title: "Objectives",
            objectiveIds: course.objectives.map((o) => o.id),
          },
        ],
        prerequisites: {},
        artifacts: {},
      },
    };
  const start = note.body.indexOf(marker);
  const end = note.body.indexOf("\n```", start + marker.length);
  if (
    start < 0 ||
    end < 0 ||
    note.body.indexOf(marker, start + marker.length) >= 0
  )
    throw new Error(
      "The course structure note is incomplete. Restore or repair it before editing.",
    );
  let document: GraphDocument;
  try {
    document = JSON.parse(note.body.slice(start + marker.length, end));
  } catch {
    throw new Error(
      "The course structure note contains invalid JSON. Nothing was changed.",
    );
  }
  if (
    document?.version !== 1 ||
    document.courseId !== course.id ||
    !Array.isArray(document.revisions) ||
    !document.revisions.length
  )
    throw new Error(
      "This course structure version is unsupported. Nothing was changed.",
    );
  const revisions = document.revisions;
  if (
    new Set(revisions.map((r) => r?.id)).size !== revisions.length ||
    revisions.some(
      (r) =>
        !r ||
        typeof r.id !== "string" ||
        !r.id ||
        !Number.isFinite(r.created) ||
        !r.graph ||
        typeof r.graph !== "object",
    )
  )
    throw new Error(
      "The structure revision history is malformed. Nothing was changed.",
    );
  const graph = document.revisions.at(-1)?.graph;
  validateCourseGraph(w, course, graph, allowMissingReferences);
  return { graph, note, document };
}

export function validateCourseGraph(
  w: Workspace,
  course: Course,
  graph: unknown,
  allowMissingReferences = false,
): asserts graph is CourseGraph {
  const g = graph as CourseGraph;
  if (
    !g ||
    !Array.isArray(g.units) ||
    !g.units.length ||
    !g.prerequisites ||
    typeof g.prerequisites !== "object" ||
    Array.isArray(g.prerequisites) ||
    !g.artifacts ||
    typeof g.artifacts !== "object" ||
    Array.isArray(g.artifacts)
  )
    throw new Error(
      "A course structure needs units, prerequisites and artifact links.",
    );
  if (g.objectives !== undefined && !Array.isArray(g.objectives))
    throw new Error("Invalid authored objectives.");
  const objectives = new Set(course.objectives.map((o) => o.id));
  for (const o of g.objectives || []) {
    if (
      !o ||
      typeof o.id !== "string" ||
      !o.id ||
      objectives.has(o.id) ||
      typeof o.title !== "string" ||
      !o.title.trim()
    )
      throw new Error("Objectives need unique IDs and nonempty titles.");
    if (
      [o.noteId, o.sourceId, o.sourceRevision].some(
        (value) => value !== undefined && typeof value !== "string",
      )
    )
      throw new Error("Objective resource references must be strings.");
    objectives.add(o.id);
    if (
      !allowMissingReferences &&
      o.noteId !== undefined &&
      !w.notes.some((n) => n.id === o.noteId)
    )
      throw new Error("An objective references a missing note.");
    const source = w.sources.find((s) => s.id === o.sourceId);
    if (!allowMissingReferences && o.sourceId !== undefined && !source)
      throw new Error("An objective references a missing source.");
    if (
      !allowMissingReferences &&
      o.sourceRevision !== undefined &&
      !source?.revisions.some((r) => r.id === o.sourceRevision)
    )
      throw new Error("An objective references a missing source revision.");
  }
  const unitIds = new Set<string>(),
    members = new Set<string>();
  for (const u of g.units) {
    if (
      !u ||
      typeof u.id !== "string" ||
      !u.id ||
      unitIds.has(u.id) ||
      typeof u.title !== "string" ||
      !u.title.trim() ||
      !Array.isArray(u.objectiveIds)
    )
      throw new Error("Units need unique IDs and nonempty titles.");
    unitIds.add(u.id);
    for (const objective of u.objectiveIds) {
      if (!objectives.has(objective) || members.has(objective))
        throw new Error(
          "Each existing objective must belong to exactly one unit.",
        );
      members.add(objective);
    }
  }
  if (members.size !== objectives.size)
    throw new Error(
      "Every objective must belong to a unit. Reload after changing the course's objectives.",
    );
  for (const [objective, parents] of Object.entries(g.prerequisites)) {
    if (
      !objectives.has(objective) ||
      !Array.isArray(parents) ||
      new Set(parents).size !== parents.length ||
      parents.some((p) => !objectives.has(p))
    )
      throw new Error(
        "Prerequisites must reference distinct objectives in this course.",
      );
  }
  const active = new Set<string>(),
    visited = new Set<string>();
  function visit(objective: string) {
    if (active.has(objective))
      throw new Error(
        "That prerequisite creates a cycle. Nothing was changed.",
      );
    if (visited.has(objective)) return;
    active.add(objective);
    for (const parent of g.prerequisites[objective] || []) visit(parent);
    active.delete(objective);
    visited.add(objective);
  }
  for (const objective of objectives) visit(objective);
  const artifacts = new Set((w.artifacts || []).map((a) => a.id));
  for (const [objective, links] of Object.entries(g.artifacts))
    if (
      !objectives.has(objective) ||
      !Array.isArray(links) ||
      new Set(links).size !== links.length ||
      links.some((link) => typeof link !== "string") ||
      (!allowMissingReferences && links.some((a) => !artifacts.has(a)))
    )
      throw new Error(
        "Artifact links must reference existing artifacts and objectives.",
      );
}

export function saveCourseGraph(
  w: Workspace,
  course: Course,
  graph: CourseGraph,
  expectedRevision?: string,
): Workspace {
  validateCourseGraph(w, course, graph);
  const current = readCourseGraph(w, course, true);
  const latest = current.document?.revisions.at(-1)?.id || "legacy";
  if (expectedRevision !== undefined && expectedRevision !== latest)
    throw new Error(
      "Course structure changed elsewhere. Your draft is unchanged; reload before saving.",
    );
  if (
    current.document &&
    JSON.stringify(graph) === JSON.stringify(current.graph)
  )
    return w;
  const now = Date.now();
  const document: GraphDocument = {
    version: 1,
    courseId: course.id,
    revisions: [
      ...(current.document?.revisions || []),
      { id: id(), created: now, graph: structuredClone(graph) },
    ],
  };
  const initialBody = `${courseLink(course)}\n\nCourse structure. Earlier accepted revisions are retained below.\n\n${marker}${JSON.stringify(document, null, 2)}\n\`\`\``;
  const body = current.note
    ? current.note.body.replace(
        /```lumen-course-graph\n[\s\S]*?\n```/,
        () => `${marker}${JSON.stringify(document, null, 2)}\n\`\`\``,
      )
    : initialBody;
  const note: Note = current.note
    ? { ...current.note, body, updated: now }
    : {
        id: id(),
        title: graphTitle(course.id),
        body,
        created: now,
        updated: now,
        authorship: "learner",
        reviewed: true,
      };
  return {
    ...w,
    notes: current.note
      ? w.notes.map((n) => (n.id === note.id ? note : n))
      : [...w.notes, note],
  };
}

// Explicit repair removes only dangling bindings. Historical revisions stay intact.
export function repairCourseGraph(w: Workspace, course: Course): CourseGraph {
  const graph = structuredClone(readCourseGraph(w, course, true).graph);
  for (const objective of graph.objectives || []) {
    if (objective.noteId && !w.notes.some((n) => n.id === objective.noteId))
      delete objective.noteId;
    const source = w.sources.find((s) => s.id === objective.sourceId);
    if (objective.sourceId && !source) {
      delete objective.sourceId;
      delete objective.sourceRevision;
    } else if (
      objective.sourceRevision &&
      !source?.revisions.some((r) => r.id === objective.sourceRevision)
    )
      delete objective.sourceRevision;
  }
  for (const objectiveId of Object.keys(graph.artifacts))
    graph.artifacts[objectiveId] = graph.artifacts[objectiveId].filter((id) =>
      (w.artifacts || []).some((a) => a.id === id),
    );
  validateCourseGraph(w, course, graph);
  return graph;
}

import type { Workspace } from "./model";
import { readCourseGraph } from "./course-graph";

const cached = new WeakMap<Workspace, { id: string; label: string }[]>();
export function questionObjectiveChoices(w: Workspace) {
  const prior = cached.get(w);
  if (prior) return prior;
  const sources = new Map(w.sources.map((source) => [source.id, source]));
  const notes = new Set(w.notes.map((note) => note.id));
  const result = w.courses.flatMap((course) => {
    let authored: ReturnType<typeof readCourseGraph>["graph"]["objectives"] = [];
    try { authored = readCourseGraph(w, course, true).graph.objectives; }
    catch { /* Keep legacy choices and explicitly show unresolved saved bindings. */ }
    return [...course.objectives, ...(authored || [])].map((objective) => {
      const source = sources.get(objective.sourceId || "");
      const revision = "sourceRevision" in objective ? objective.sourceRevision : undefined;
      const noteId = "noteId" in objective ? objective.noteId : undefined;
      const missing = (objective.sourceId && (!source || source.missing || !source.revisions.some((r) => r.id === (revision || source.current)))) || (noteId && !notes.has(noteId));
      const suffix = missing ? " · unavailable resource" : revision && revision !== source?.current ? " · stale source revision" : "";
      return { id: objective.id, label: `${course.title} · ${objective.title}${suffix}` };
    });
  });
  cached.set(w, result);
  return result;
}


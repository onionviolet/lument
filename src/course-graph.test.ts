import { describe, expect, it } from "vitest";
import { blank, type Course, type AIArtifact } from "./model";
import { demo } from "./demo";
import {
  readCourseGraph,
  saveCourseGraph,
  repairCourseGraph,
} from "./course-graph";
import { exportBackup, readBackup } from "./backup";
import { backup, validate } from "./storage";
import { courseResources, organizedNotes } from "./course-workspace";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { CourseGraphEditor } from "./CourseGraphEditor";

const course: Course = {
  id: "math",
  title: "Mathematics",
  subject: "Math",
  description: "",
  objectives: [],
};
function fixture() {
  const w = blank();
  w.courses = [course];
  w.notes = [
    {
      id: "notes",
      title: "Functions",
      body: "Original learner text",
      created: 1,
      updated: 1,
      authorship: "learner",
      reviewed: true,
    },
  ];
  return w;
}
describe("portable course structure", () => {
  it("derives the legacy unit without modifying learner objects or evidence", () => {
    const w = demo(),
      original = JSON.stringify(w),
      c = w.courses[0];
    expect(readCourseGraph(w, c).graph.units[0].objectiveIds).toEqual(
      c.objectives.map((o) => o.id),
    );
    expect(JSON.stringify(w)).toBe(original);
  });
  it("authors a planning objective without activities and appends topology revisions", () => {
    const w = fixture(),
      graph = readCourseGraph(w, course).graph;
    graph.objectives = [
      { id: "objective", title: "Explain functions", noteId: "notes" },
    ];
    graph.units[0].objectiveIds.push("objective");
    const first = saveCourseGraph(w, course, graph, "legacy");
    expect(first.courses).toBe(w.courses);
    expect(first.evidence).toBe(w.evidence);
    expect(first.notes[0]).toBe(w.notes[0]);
    const current = readCourseGraph(first, course);
    const old = structuredClone(current.document!.revisions[0]);
    const changed = structuredClone(current.graph);
    changed.units[0].title = "Functions";
    const next = saveCourseGraph(first, course, changed, old.id);
    const saved = readCourseGraph(next, course);
    expect(saved.document!.revisions).toHaveLength(2);
    expect(saved.document!.revisions[0]).toEqual(old);
    expect(() => saveCourseGraph(next, course, changed, old.id)).toThrow(
      /changed elsewhere/,
    );
    expect(saveCourseGraph(next, course, changed)).toBe(next);
  });
  it("rejects cycles, duplicate membership and missing references without mutation", () => {
    const w = fixture(),
      graph = readCourseGraph(w, course).graph;
    graph.objectives = [
      { id: "a", title: "A" },
      { id: "b", title: "B" },
    ];
    graph.units[0].objectiveIds = ["a", "b"];
    graph.prerequisites = { a: ["b"], b: ["a"] };
    expect(() => saveCourseGraph(w, course, graph)).toThrow(/cycle/);
    graph.prerequisites = {};
    graph.units.push({ id: "second", title: "Next", objectiveIds: ["a"] });
    expect(() => saveCourseGraph(w, course, graph)).toThrow(/exactly one/);
    graph.units.pop();
    graph.artifacts = { a: ["missing"] };
    expect(() => saveCourseGraph(w, course, graph)).toThrow(/Artifact links/);
    graph.artifacts = {};
    graph.objectives[0].noteId = "missing";
    expect(() => saveCourseGraph(w, course, graph)).toThrow(/missing note/);
    expect(w.notes).toHaveLength(1);
  });
  it("preserves structure and original notes through JSON and ZIP backups", async () => {
    const w = fixture(),
      graph = readCourseGraph(w, course).graph;
    graph.units.push({
      id: "unit-two",
      title: "Second unit",
      objectiveIds: [],
    });
    const saved = saveCourseGraph(w, course, graph);
    expect(validate(backup(saved))).toEqual(saved);
    const out = await exportBackup(saved);
    expect((await readBackup(out.blob)).workspace).toEqual(saved);
  });
  it("includes graph-linked resources in course lists and repairs deleted targets without losing history", () => {
    const w = fixture();
    w.sources = [demo().sources[0]];
    w.artifacts = [{ id: "reused", context: [] } as unknown as AIArtifact];
    const graph = readCourseGraph(w, course).graph;
    graph.objectives = [
      {
        id: "planning",
        title: "Functions",
        noteId: "notes",
        sourceId: w.sources[0].id,
        sourceRevision: w.sources[0].current,
      },
    ];
    graph.units[0].objectiveIds = ["planning"];
    graph.artifacts = { planning: ["reused"] };
    const saved = saveCourseGraph(w, course, graph);
    const resources = courseResources(saved, course);
    expect(resources.notes).toContain(w.notes[0]);
    expect(organizedNotes(saved, { courseId: course.id })).toContain(
      w.notes[0],
    );
    expect(organizedNotes(saved, { courseId: "inbox" })).not.toContain(
      w.notes[0],
    );
    expect(resources.sources).toEqual(w.sources);
    expect(resources.artifacts).toEqual(w.artifacts);
    const removed = {
      ...saved,
      notes: saved.notes.slice(1),
      sources: [],
      artifacts: [],
    };
    expect(() => readCourseGraph(removed, course)).toThrow(/missing/);
    const html = renderToStaticMarkup(
      createElement(CourseGraphEditor, {
        w: removed,
        course,
        change: () => {},
        artifact: () => {},
        note: () => {},
        read: () => {},
      }),
    );
    expect(html).toContain("Remove missing resource links");
    const repaired = saveCourseGraph(
      removed,
      course,
      repairCourseGraph(removed, course),
    );
    const result = readCourseGraph(repaired, course);
    expect(result.document!.revisions).toHaveLength(2);
    expect(result.document!.revisions[0].graph).toEqual(graph);
    expect(result.graph.objectives).toEqual([
      { id: "planning", title: "Functions" },
    ]);
    expect(result.graph.artifacts.planning).toEqual([]);
  });
  it("refuses corrupt, future, duplicated or ambiguous structure notes and preserves prose", () => {
    const w = fixture(),
      saved = saveCourseGraph(w, course, readCourseGraph(w, course).graph);
    const note = saved.notes[1];
    const corrupt = {
      ...saved,
      notes: [
        saved.notes[0],
        { ...note, body: note.body.replace('"version": 1', '"version": 99') },
      ],
    };
    expect(() => readCourseGraph(corrupt, course)).toThrow(/unsupported/);
    expect(() =>
      saveCourseGraph(corrupt, course, readCourseGraph(w, course).graph),
    ).toThrow(/unsupported/);
    expect(() =>
      readCourseGraph(
        {
          ...saved,
          notes: [
            ...saved.notes,
            { ...note, id: "copy", title: "Renamed copy" },
          ],
        },
        course,
      ),
    ).toThrow(/Multiple/);
    expect(() =>
      readCourseGraph(
        {
          ...saved,
          notes: [
            saved.notes[0],
            { ...note, body: note.body + "\n```lumen-course-graph\n{}\n```" },
          ],
        },
        course,
      ),
    ).toThrow(/incomplete/);
    const withProse = {
      ...saved,
      notes: [
        saved.notes[0],
        { ...note, body: note.body + "\nMy annotation." },
      ],
    };
    const g = structuredClone(readCourseGraph(withProse, course).graph);
    g.units[0].title = "First $& $`";
    const changed = saveCourseGraph(withProse, course, g);
    expect(changed.notes[1].body).toContain("My annotation.");
    expect(readCourseGraph(changed, course).graph.units[0].title).toBe(
      "First $& $`",
    );
  });
});

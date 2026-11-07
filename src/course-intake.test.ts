import { describe, expect, it } from "vitest";
import { blank, type Course, type Source } from "./model";
import { planCourseIntake, applyCourseIntake } from "./course-intake";
import { readCourseGraph, saveCourseGraph } from "./course-graph";
import { exportBackup, readBackup } from "./backup";
const course: Course = {
  id: "course",
  title: "Synthetic course",
  subject: "General",
  description: "",
  objectives: [],
};
const source = (id: string, text: string): Source => ({
  id,
  title: `Synthetic ${id}`,
  kind: "text",
  location: "",
  author: "",
  current: "r1",
  missing: false,
  revisions: [
    {
      id: "r1",
      text,
      original: text,
      name: "synthetic.txt",
      created: 1,
      modified: 1,
    },
  ],
});
const fixture = () => {
  const w = blank();
  w.courses = [course];
  w.sources = [
    source(
      "fire",
      "# Learning Objectives\n- Identify hazards on approach.\n- Explain the incident command role.\n# Grading\n- Attend every session.",
    ),
    source(
      "code",
      "Course Outcomes:\n1. Trace loop output.\n2. Write a short function.\n\nSchedule:\n1. Week 1 introductions.",
    ),
  ];
  return w;
};
describe("course materials intake", () => {
  it("extracts explicit objectives across subjects without treating the schedule as scope", () => {
    const w = fixture(),
      p = planCourseIntake(w, course, ["fire", "code"]);
    expect(p.objectives.map((o) => o.title)).toEqual([
      "Identify hazards on approach.",
      "Explain the incident command role.",
      "Trace loop output.",
      "Write a short function.",
    ]);
    expect(p.warnings).toEqual([]);
  });
  it("adds source-bound objectives idempotently, preserving other course content and history", async () => {
    const w = fixture(),
      p = planCourseIntake(w, course, ["fire", "code"]);
    const before = structuredClone({
      courses: w.courses,
      sources: w.sources,
      runs: w.assessmentRuns,
      reviews: w.reviews,
    });
    const result = applyCourseIntake(w, course, p, p.objectives);
    expect(result.added).toBe(4);
    expect({
      courses: result.workspace.courses,
      sources: result.workspace.sources,
      runs: result.workspace.assessmentRuns,
      reviews: result.workspace.reviews,
    }).toEqual(before);
    const next = planCourseIntake(result.workspace, course, ["fire", "code"]);
    expect(
      applyCourseIntake(result.workspace, course, next, next.objectives).added,
    ).toBe(0);
    const restored = (
      await readBackup(
        (await exportBackup(result.workspace, async () => undefined)).blob,
      )
    ).workspace;
    expect(readCourseGraph(restored, course).graph.objectives).toHaveLength(4);
  });
  it("refuses stale sources, stale structures and invented preview entries", () => {
    const w = fixture(),
      p = planCourseIntake(w, course, ["fire"]);
    const changed = structuredClone(w);
    changed.sources[0].current = "r2";
    changed.sources[0].revisions.push({
      ...changed.sources[0].revisions[0],
      id: "r2",
    });
    expect(() => applyCourseIntake(changed, course, p, p.objectives)).toThrow(
      /source changed/i,
    );
    const graph = readCourseGraph(w, course).graph;
    graph.units[0].title = "Changed";
    const other = saveCourseGraph(w, course, graph);
    expect(() => applyCourseIntake(other, course, p, p.objectives)).toThrow(
      /structure changed/i,
    );
    expect(() =>
      applyCourseIntake(w, course, p, [
        { ...p.objectives[0], title: "invented" },
      ]),
    ).toThrow(/not in this preview/i);
  });
  it("reports unextractable material without inventing exclusions", () => {
    const w = fixture();
    w.sources.push(
      source(
        "unknown",
        "A schedule and reading list with no explicit outcomes.",
      ),
    );
    const p = planCourseIntake(w, course, ["unknown"]);
    expect(p.objectives).toEqual([]);
    expect(p.warnings).toHaveLength(1);
  });
  it("refuses a source changed in place even if its revision id is unchanged", () => {
    const w = fixture(),
      p = planCourseIntake(w, course, ["fire"]);
    const changed = structuredClone(w);
    changed.sources[0].revisions[0].text += "\nChanged";
    expect(() => applyCourseIntake(changed, course, p, p.objectives)).toThrow(
      /source changed/i,
    );
  });
});

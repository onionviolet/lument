import { describe, it, expect } from "vitest";
import { blank, id, newSet, type Course, type Note } from "./model";
import {
  courseLink,
  linkNoteToCourse,
  unlinkNoteFromCourse,
  organizedNotes,
  noteSummary,
  courseResources,
  courseWebsites,
  safeWebsite,
} from "./course-workspace";
import { newExample, exampleStep, secant } from "./InteractiveExample";
import { validate } from "./storage";
import { deckGroup } from "./deck-groups";

describe("course relationships and portable examples", () => {
  const course: Course = {
    id: "course-a",
    title: "A [course]",
    subject: "Math",
    description: "[Class site](https://example.org/class)",
    objectives: [],
  };
  const note: Note = {
    id: "note-a",
    title: "Capture",
    body: courseLink(course) + "\n\n[Canvas](https://example.org/canvas)",
    created: 1,
    updated: 1,
    authorship: "learner",
    reviewed: true,
    sourceId: "source-a",
    sourceRevision: "revision-a",
  };
  it("derives captured course resources without assigning unrelated material", () => {
    const w = blank();
    w.courses = [course];
    w.notes = [note];
    w.sources = [
      {
        id: "source-a",
        title: "Original",
        location: "https://example.org/source",
        author: "",
        kind: "Plain text",
        missing: false,
        current: "revision-a",
        revisions: [
          {
            id: "revision-a",
            text: "A source",
            original: "A source",
            name: "source.txt",
            created: 1,
            modified: 1,
          },
        ],
      },
    ];
    const set = newSet();
    set.cards[0].sourceId = "source-a";
    w.sets = [set, newSet("Unrelated")];
    expect(courseResources(w, course).sets.map((s) => s.id)).toEqual([set.id]);
    expect(courseResources(w, { ...course, id: "other" }).notes).toEqual([]);
    expect(courseWebsites(w, course).map((s) => s.url)).toEqual([
      "https://example.org/source",
      "https://example.org/class",
      "https://example.org/canvas",
    ]);
    expect(
      validate({ format: "lumen-backup", version: 1, workspace: w }).notes,
    ).toEqual(w.notes);
  });
  it("restores explicit study-set links without needing a source or objective", () => {
    const w = blank();
    const set = newSet("Standalone vocabulary");
    const archived = { ...newSet("Archived vocabulary"), archived: true };
    w.sets = [set, archived, newSet("Unrelated")];
    w.courses = [{ ...course, studySetIds: [set.id, archived.id] }];
    const restored = validate({ format: "lumen-backup", version: 1, workspace: w });
    expect(courseResources(restored, restored.courses[0]).sets.map((entry) => entry.id)).toEqual([set.id]);
    expect(deckGroup(restored, set.title, set.id).subject).toBe(course.subject);
    expect(courseResources(restored, course).sets).toEqual([]);
  });
  it("organizes course and Inbox notes without copying records or losing provenance", () => {
    const w = blank();
    const sourceCourse = {
      ...course,
      objectives: [{ id: "objective", sourceId: "source-a" }],
    } as Course;
    const loose = {
      ...note,
      id: "loose",
      title: "Loose",
      body: "#math/counting Keep $x^2$",
      sourceId: undefined,
      updated: 3,
    };
    w.courses = [sourceCourse];
    w.notes = [note, loose];
    expect(organizedNotes(w, { courseId: "inbox" })).toEqual([loose]);
    expect(organizedNotes(w, { courseId: course.id, query: "canvas" })).toEqual(
      [note],
    );
    expect(organizedNotes(w, { tag: "math" })).toEqual([loose]);
    expect(organizedNotes(w).map((n) => n.id)).toEqual(["loose", note.id]);
    expect(organizedNotes(w, { sort: "title" }).map((n) => n.id)).toEqual([
      note.id,
      "loose",
    ]);
    const linked = linkNoteToCourse(loose, course);
    expect(linkNoteToCourse(linked, course)).toBe(linked);
    expect(unlinkNoteFromCourse(linked, course).body).toBe(loose.body);
    expect(unlinkNoteFromCourse(note, course).sourceRevision).toBe(
      "revision-a",
    );
    expect(
      organizedNotes(
        { ...w, notes: [unlinkNoteFromCourse(note, course)] },
        { courseId: course.id },
      ),
    ).toHaveLength(1);
    expect(w.notes).toEqual([note, loose]);
  });
  it("keeps course routing and Mandarin markup out of short note previews", () => {
    expect(
      noteSummary({
        ...note,
        body: courseLink(course) + "\n\n{{银行|yín háng|bank}} and **math**",
      }),
    ).toBe("银行 and math");
  });
  it("accepts only web links without credentials", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "https://user:secret@example.com",
      "not a link",
    ])
      expect(safeWebsite(url)).toBeNull();
    expect(safeWebsite("https://example.org/")).toBe("https://example.org/");
  });
  it("stores a reusable semantic example in ordinary Markdown preserved by old readers", () => {
    const w = blank(),
      n = newExample(course);
    w.courses = [course];
    w.notes = [n];
    expect(exampleStep(n.body)).toBe(2);
    expect(
      validate({ format: "lumen-backup", version: 1, workspace: w }).notes[0],
    ).toEqual(n);
    expect(w.evidence).toEqual([]);
  });
  it("checks boundaries and refuses unrecognized or executable specs", () => {
    expect(secant(0.25)).toEqual({
      x: 1.25,
      y: 1.5625,
      rise: 0.5625,
      slope: 2.25,
    });
    expect(secant(3).slope).toBe(5);
    expect(() => secant(0)).toThrow();
    expect(() => secant(NaN)).toThrow();
    for (const body of [
      '```lumen-example\n{"kind":"secant-v1","step":0}\n```',
      '```lumen-example\n{"kind":"secant-v1","step":2,"code":"alert(1)"}\n```',
      '```lumen-example\n{"kind":"other","step":2}\n```',
    ])
      expect(exampleStep(body)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type Course, type Note, type Source, type Workspace } from "./model";
import type { QuestionCollection } from "./assessment";
import type { StudyGuide } from "./guide";
import { newExamProfile } from "./exam-profile";
import { PALETTE_CAP, paletteActionPage, paletteEntries } from "./palette-entries";

const course = (id: string, title: string, extra: Partial<Course> = {}): Course =>
  ({ id, title, subject: "x", description: "", objectives: [], ...extra }) as Course;
const source = (id: string, title: string): Source => ({
  id, title, location: "", author: "", kind: "text", current: "r1", missing: false,
  revisions: [{ id: "r1", text: "SYNTHETIC text", original: "", name: "s.txt", created: 1, modified: 1 }],
});
const note = (id: string, title: string, sourceId?: string): Note => ({
  id, title, body: "", sourceId, created: 1, updated: 1, authorship: "learner", reviewed: true,
});
const guide = (id: string, title: string, courseId?: string) =>
  ({ id, title, courseId, revisions: [], current: "r", created: 1, updated: 1 }) as StudyGuide;
const collection = (id: string, title: string): QuestionCollection => ({ id, title, items: [], updated: 1 });
const artifact = (id: string, title: string, targetIds: string[] = []) =>
  ({ id, title, body: "", status: "accepted", targetIds, context: [] }) as unknown as NonNullable<Workspace["artifacts"]>[number];

function fixture(): Workspace {
  return {
    ...blank(),
    courses: [course("c1", "CHIN 3101 · Intermediate Chinese", { questionCollectionIds: ["qc1"] })],
    sets: [
      { ...newSet("Tone drills"), cards: [{ ...newCard(), term: "a", definition: "b" }] },
      { ...newSet("Old tone set"), archived: true },
    ],
    sources: [source("s1", "Tone reading")],
    notes: [note("n1", "Tone note", "s1")],
    artifacts: [artifact("a1", "Tone sheet", ["c1"]), artifact("a2", "Loose sheet")],
    questionCollections: [collection("qc1", "Tone questions"), collection("qc2", "Free questions")],
    guides: [guide("g1", "Tone guide", "c1"), guide("g2", "Loose guide")],
    examProfiles: [{ ...newExamProfile("Midterm tones", "c1", 1, "xp1") }, { ...newExamProfile("Loose final", undefined, 1, "xp2") }],
  };
}

describe("paletteEntries", () => {
  const w = fixture();

  it("lists every kind", () => {
    const kinds = new Set(paletteEntries(w, "").map((e) => e.kind));
    expect([...kinds].sort()).toEqual(
      ["Action", "AI artifact", "Course", "Exam profile", "Note", "Question collection", "Set", "Source", "Study guide"].sort(),
    );
    const hit = (q: string) => paletteEntries(w, q).map((e) => `${e.kind}:${e.id}`);
    expect(hit("tone sheet")).toEqual(["AI artifact:a1"]);
    expect(hit("tone questions")).toEqual(["Question collection:qc1"]);
    expect(hit("tone guide")).toEqual(["Study guide:g1"]);
  });

  it("names the owning course when there is one", () => {
    const by = (kind: string, id: string) => paletteEntries(w, "").find((e) => e.kind === kind && e.id === id);
    expect(by("Note", "n1")?.course).toBeUndefined(); // source s1 is in no course yet
    expect(by("AI artifact", "a1")?.course).toBe("CHIN 3101"); // accepted into course c1
    expect(by("AI artifact", "a2")?.course).toBeUndefined();
    const filed = { ...w, courses: [{ ...w.courses[0], objectives: [{ id: "o1", sourceId: "s1" }] as Course["objectives"] }] };
    const f = (kind: string, id: string) => paletteEntries(filed, "").find((e) => e.kind === kind && e.id === id);
    expect(f("Source", "s1")?.course).toBe("CHIN 3101");
    expect(f("Note", "n1")?.course).toBe("CHIN 3101");
    expect(by("Question collection", "qc1")?.course).toBe("CHIN 3101");
    expect(by("Question collection", "qc2")?.course).toBeUndefined();
    expect(by("Study guide", "g1")?.course).toBe("CHIN 3101");
    expect(by("Study guide", "g2")?.course).toBeUndefined();
  });

  it("ranks Actions, then titles that start with the query, then titles that contain it", () => {
    const ranked = {
      ...w,
      sets: [
        { ...newSet("Unit about questions"), cards: [] },
        { ...newSet("Questions on units"), cards: [] },
      ],
      artifacts: [],
      sources: [],
      notes: [],
      guides: [],
      questionCollections: [],
    };
    expect(paletteEntries(ranked, "question").map((e) => `${e.kind}:${e.label}`)).toEqual([
      "Action:Question collections",
      "Set:Questions on units",
      "Set:Unit about questions",
    ]);
  });

  it("leaves archived sets out", () => {
    expect(paletteEntries(w, "old tone")).toEqual([]);
    expect(paletteEntries(w, "").some((e) => e.label === "Old tone set")).toBe(false);
  });

  it("caps the list", () => {
    const many = { ...w, notes: Array.from({ length: 80 }, (_, i) => note("n" + i, "Note " + i)) };
    expect(paletteEntries(many, "").length).toBe(PALETTE_CAP);
    expect(paletteEntries(many, "note").length).toBe(PALETTE_CAP);
  });

  it("offers Go to actions for the main pages, found by page name", () => {
    const hit = (q: string) => paletteEntries(w, q).filter((e) => e.kind === "Action").map((e) => e.label);
    expect(hit("progress")).toEqual(["Go to Progress"]);
    expect(hit("today")).toEqual(["Go to Today"]);
    expect(hit("guides")).toEqual(["Go to Study guides"]);
    expect(hit("practice")).toEqual(["Go to Practice"]);
    expect(hit("library")).toEqual(["Go to Library"]);
    const first = paletteEntries(w, "progress")[0];
    expect(paletteActionPage(first.id)).toBe("stats");
    expect(paletteActionPage("capture")).toBeUndefined();
    const keys = ["home", "sets", "sources", "stats", "guides"];
    // Boards are a page of their own, outside the pages the sidebar lists.
    expect(paletteEntries(w, "go to").filter((e) => e.id !== "boards").map((e) => paletteActionPage(e.id))).toEqual(keys);
  });

  it("lists saved exam profiles by name with their course code", () => {
    const hit = (q: string) => paletteEntries(w, q).map((e) => `${e.kind}:${e.id}:${e.course ?? ""}`);
    expect(hit("midterm")).toEqual(["Exam profile:xp1:CHIN 3101"]);
    expect(hit("loose final")).toEqual(["Exam profile:xp2:"]);
    expect(paletteEntries(w, "exam profile").filter((e) => e.kind === "Exam profile")).toHaveLength(2);
  });
});

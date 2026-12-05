import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blankFor, newItem, saveCollection } from "./assessment";
import { newExamProfile, type ExamProfile } from "./exam-profile";
import { blank, type Workspace } from "./model";
import RehearsalPanel from "./RehearsalPanel";

const from = "Synthetic syllabus page 2";
const noop = () => {};

function bank(n: number): Workspace {
  let w = blank();
  w.sources = [{ id: "s", title: "Synthetic s", location: "synthetic", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: "SYNTHETIC passage.", original: "x", name: "s.txt", modified: 1, created: 1 }] }];
  const items = Array.from({ length: n }, (_, i) => ({
    ...newItem({ id: "s", revision: "r1", title: "Synthetic s", excerpt: "SYNTHETIC passage." }),
    id: `q${i}`, prompt: `SYNTHETIC prompt ${i}`,
    options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }], key: ["a"],
  }));
  w = saveCollection(w, { id: "c", title: "Synthetic bank", items, updated: 1 });
  for (const q of w.questionCollections![0].items) q.meta = { ...q.meta, status: "reviewed" };
  return w;
}
const render = (w: Workspace, p: ExamProfile) => renderToStaticMarkup(<RehearsalPanel w={w} profile={p} blocked={false} launch={noop} />);

describe("rehearsal panel", () => {
  it("lists unknown parts with their reason and never offers a run it cannot build", () => {
    const html = render(bank(3), newExamProfile("Synthetic final", undefined, 0, "p"));
    expect(html).toContain("Format unknown");
    expect(html).toContain("duration is unknown, so the rehearsal is untimed");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Start rehearsal \(0\)/);
  });

  it("shows drawn counts, known points and the timer from the profile", () => {
    const p: ExamProfile = {
      ...newExamProfile("Synthetic final", undefined, 0, "p"),
      durationMinutes: { value: 50, from },
      parts: [{ id: "mc", label: "Multiple choice", format: { value: "single-choice", from }, count: { value: 5, from }, points: { value: 40, from } }],
    };
    const html = render(bank(3), p);
    expect(html).toContain("Timed for 50 minutes");
    expect(html).toContain("3 of 5");
    expect(html).toContain("Multiple choice: 3 of 5 available");
    expect(html).toContain(">40<");
    expect(html).toContain("Start rehearsal (3)");
    expect(html).not.toMatch(/<button[^>]*disabled/);
  });

  it("lists a runnable essay part with its drawn count and names the shortfall", () => {
    const w = bank(1);
    const q = { ...blankFor("short-answer", { id: "s", revision: "r1", title: "Synthetic s", excerpt: "SYNTHETIC passage." }),
      id: "w1", prompt: "SYNTHETIC explain.", options: [{ id: "pt", text: "Point.", rationale: "" }], key: ["pt"], explanation: "SYNTHETIC model answer." };
    const w2 = saveCollection(w, { id: "c2", title: "Synthetic written", items: [q], updated: 1 });
    for (const x of w2.questionCollections!.find((c) => c.id === "c2")!.items) x.meta = { ...x.meta, status: "reviewed" };
    const p: ExamProfile = {
      ...newExamProfile("Synthetic final", undefined, 0, "p"),
      parts: [{ id: "es", label: "Essay", format: { value: "essay", from }, count: { value: 2, from }, points: { value: 30, from } }],
    };
    const html = render(w2, p);
    expect(html).toContain("Essay: 1 of 2 available");
    expect(html).not.toContain("self-marked later");
    expect(html).toContain("Start rehearsal (1)");
  });
});

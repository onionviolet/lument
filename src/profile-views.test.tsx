import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { answerRun, blankFor, newItem, saveCollection, startRun, submitRun, type ChoiceItem } from "./assessment";
import { coverage, domainEvidence } from "./emt";
import { newExamProfile, saveExamProfile, type ExamPart, type ExamProfile } from "./exam-profile";
import { importGuide } from "./guide";
import { blank, type Workspace } from "./model";
import { NO_FILTER, profileCoverage, profileEvidence, profileItems } from "./profile-views";
import ProfileViews from "./ProfileViews";
import QuizHub from "./QuizHub";
import { QUIZ_HUB_SETUP_KEY } from "./quiz-hub-setup";
import type { StudySheet } from "./study-sheet";

const from = "Synthetic syllabus";
const k = <T,>(value: T) => ({ value, from });
const src = { id: "s-mine", revision: "r1", title: "Synthetic reading", excerpt: "SYNTHETIC passage." };
const sheet = (): StudySheet => JSON.parse(readFileSync("studio/examples/number-theory-review.sheet.json", "utf8"));
const noop = () => {};

function question(id: string, extra: Partial<ChoiceItem> = {}, status: "reviewed" | "disputed" = "reviewed"): ChoiceItem {
  return {
    ...newItem(src), id, prompt: `<b>SYNTHETIC</b> prompt ${id}`,
    options: [{ id: "a", text: "A", rationale: "x" }, { id: "b", text: "B", rationale: "y" }], key: ["a"],
    ...extra, meta: { status, ...extra.meta },
  };
}
function sit(w: Workspace, answers: Record<string, string>, at: number): Workspace {
  const c = w.questionCollections!.find((x) => x.id === "bank")!;
  const items = c.items.filter((q) => q.id in answers);
  let next = startRun(w, c, "test", items, 0, at);
  const id = next.assessmentRuns!.at(-1)!.id;
  for (const q of items) next = answerRun(next, id, q.id, [answers[q.id]], at + 10);
  return submitRun(next, id, at + 20);
}

function workspace() {
  const imported = importGuide(blank(), sheet(), { now: 1 });
  const guide = { ...imported.workspace.guides![0], courseId: "course-1" };
  const ref = (itemId: string) => ({ guideId: guide.id, revisionId: guide.current, itemId });
  let w: Workspace = { ...imported.workspace, guides: [guide] };
  const source = (id: string, title: string) => ({ id, title, location: "synthetic", author: "fixture", kind: "text" as const, current: "r1", missing: false,
    revisions: [{ id: "r1", text: "SYNTHETIC passage.", original: "x", name: "s.txt", modified: 1, created: 1 }] });
  w.sources = [...w.sources, source("s-mine", "Synthetic reading"), source("s-other", "Other reading")];
  const short = { ...blankFor("short-answer", src), id: "sa1", prompt: "SYNTHETIC explain.", options: [{ id: "p1", text: "Point.", rationale: "" }], key: ["p1"], explanation: "SYNTHETIC model answer.", meta: { status: "reviewed" as const } };
  const items = [
    question("g1", { meta: { guideRef: ref("Q1") } }),
    question("g2", { meta: { guideRef: ref("Q3") } }),
    question("loose"),
    question("held1", {}, "disputed"),
    short,
  ];
  w = saveCollection(w, { id: "bank", title: "Synthetic bank", items, updated: 1 });
  // Another course's question must stay out of every view.
  w = saveCollection(w, { id: "other", title: "Other bank", items: [question("foreign", { source: { ...src, id: "s-other", title: "Other reading" } })], updated: 1 });
  w.courses = [{
    id: "course-1", title: "Synthetic course", subject: "x", description: "",
    objectives: [], questionCollectionIds: ["bank"],
  } as never];
  w = sit(w, { g1: "b", loose: "a" }, 10);
  w = sit(w, { g1: "a" }, 100);
  const g2 = items[1];
  const parts: ExamPart[] = [
    { id: "p1", label: "Choice", format: k("single-choice"), count: k(4), points: k(40) },
    { id: "p2", label: "Written", format: k("short-answer"), count: k(2), points: { unknown: true } },
    { id: "p3", label: "Oral", format: { unknown: true }, count: { unknown: true }, points: { unknown: true } },
  ];
  const profile: ExamProfile = { ...newExamProfile("Synthetic final", "course-1", 1, "pf"), parts };
  return { w: saveExamProfile(w, profile, 1), profile, g2 };
}

describe("profile coverage", () => {
  it("counts reviewed questions against each part, by guide section, source and collection", () => {
    const { w, profile } = workspace();
    const c = profileCoverage(w, profile);
    expect(c.parts).toEqual([
      { partId: "p1", label: "Choice", format: "Single choice", needed: 4, ready: 3, tried: 2 },
      { partId: "p2", label: "Written", format: "Short answer", needed: 2, ready: 1, tried: 0 },
      { partId: "p3", label: "Oral", format: "Unknown", needed: "unknown", reason: "Format unknown" },
    ]);
    // Reviewed or verified only: g1, g2, loose, sa1. The disputed one and the other course's question are not.
    expect(c.totals).toMatchObject({ ready: 4, other: 1, tried: 2, neededKnown: 6, neededUnknownParts: 1 });
    const guide = c.groups.find((g) => g.id === "guide")!.rows;
    expect(guide.map((r) => [r.label.split(" · ").pop(), r.ready, r.tried])).toEqual(expect.arrayContaining([
      ["Remainders without the big number", 1, 1], ["The Euclidean algorithm", 1, 0],
    ]));
    expect(guide.find((r) => r.label === "Not linked to a guide")).toMatchObject({ ready: 2, other: 1, tried: 1 });
    expect(c.groups.find((g) => g.id === "source")!.rows).toEqual([{ label: "Synthetic reading", ready: 4, other: 1, tried: 2 }]);
    expect(c.groups.find((g) => g.id === "collection")!.rows).toEqual([{ label: "Synthetic bank", ready: 4, other: 1, tried: 2 }]);
  });

  it("is empty with a note when the profile's course is gone", () => {
    const { w, profile } = workspace();
    const c = profileCoverage(w, { ...profile, courseId: "course-gone" });
    expect(c.totals.ready).toBe(0);
    expect(c.notes[0]).toMatch(/no longer in this workspace/);
  });

  it("scopes a profile with no course to every question", () => {
    const { w, profile } = workspace();
    expect(profileCoverage(w, { ...profile, courseId: undefined }).totals.ready).toBe(5);
  });
});

describe("profile items", () => {
  it("lists the course's questions and filters by status, format, guide link and tried", () => {
    const { w, profile } = workspace();
    const ids = (f: Partial<typeof NO_FILTER>) => profileItems(w, profile, { ...NO_FILTER, ...f }).map((r) => r.id).sort();
    expect(ids({})).toEqual(["g1", "g2", "held1", "loose", "sa1"]);
    expect(ids({ status: "disputed" })).toEqual(["held1"]);
    expect(ids({ format: "short-answer" })).toEqual(["sa1"]);
    expect(ids({ guide: "linked" })).toEqual(["g1", "g2"]);
    expect(ids({ guide: "unlinked" })).toEqual(["held1", "loose", "sa1"]);
    expect(ids({ tried: "untried" })).toEqual(["g2", "held1", "sa1"]);
    expect(ids({ search: "prompt loose" })).toEqual(["loose"]);
    const row = profileItems(w, profile, NO_FILTER).find((r) => r.id === "g1")!;
    expect(row).toMatchObject({ prompt: "SYNTHETIC prompt g1", status: "reviewed", attempts: 2 });
    expect(row.guide).toMatch(/ · Remainders without the big number$/);
  });
});

describe("profile evidence", () => {
  it("reports raw attempts per part and per question with the latest result", () => {
    const { w, profile } = workspace();
    const e = profileEvidence(w, profile);
    expect(e.parts).toEqual([
      { partId: "p1", label: "Choice", format: "Single choice", questions: 4, seen: 2, attempts: 3, correct: 2 },
      { partId: "p2", label: "Written", format: "Short answer", questions: 1, seen: 0, attempts: 0, correct: 0 },
      { partId: "p3", label: "Oral", format: "Unknown", reason: "Format unknown" },
    ]);
    expect(e.totals).toEqual({ questions: 5, seen: 2, attempts: 3, correct: 2 });
    const g1 = e.questions.find((q) => q.id === "g1")!;
    expect(g1).toMatchObject({ attempts: 2, correct: 1, sittings: 2, last: { correct: true, time: 120 }, part: "Choice" });
    expect(e.questions[0].id).toBe("g1");
    expect(JSON.stringify(e)).not.toMatch(/readiness|pass/i);
  });
});

describe("profile views markup", () => {
  it("renders the three views with data-label cells and no readiness wording", () => {
    const { w, profile } = workspace();
    const html = renderToStaticMarkup(<ProfileViews w={w} profile={profile} openQuestions={noop} />);
    expect(html).toContain("quiz-table quiz-diagnostics");
    expect(html).toContain('data-label="Reviewed"');
    expect(html).toContain("Format unknown");
    expect(html).toContain("4 reviewed questions ready, 2 tried.");
    expect(html).not.toMatch(/readiness score is|will pass|likely to pass/i);
  });
});

describe("EMT profile is unchanged", () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = (setup: object) => vi.stubGlobal("sessionStorage", { getItem: (key: string) => key === QUIZ_HUB_SETUP_KEY ? JSON.stringify({ version: 1, ...setup }) : null, setItem: noop, removeItem: noop });
  const hub = (w: Workspace) => renderToStaticMarkup(<QuizHub w={w} change={noop} openSource={noop} openQuestions={noop} generateChapter={noop} openCourse={noop} browseSets={noop} notify={noop} />);

  it("keeps its own tabs and shows no generic views, and a saved profile adds none to its numbers", () => {
    const { w } = workspace();
    for (const tab of ["coverage", "items", "evidence"]) {
      store({ target: "emt", tab });
      const html = hub(w);
      expect(html).toContain('id="emt-tab-coverage"');
      expect(html).not.toContain("question views");
    }
    store({ target: "emt", tab: "coverage" });
    expect(hub(w)).toContain("Prepare your EMT questions");
    // The generic derivations never feed the EMT numbers.
    const bare = { ...w, examProfiles: undefined };
    expect(coverage(w)).toEqual(coverage(bare));
    expect(domainEvidence(w)).toEqual(domainEvidence(bare));
  });

  it("shows the generic views for a saved non-EMT profile", () => {
    const { w } = workspace();
    store({ target: "pf", tab: "start" });
    const html = hub(w);
    expect(html).toContain("Synthetic final: question views");
    expect(html).not.toContain('id="emt-tab-coverage"');
  });
});

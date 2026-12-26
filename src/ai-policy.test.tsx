import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AIWorkspace from "./AIWorkspace";
import { blank, type ContextItem, type Workspace } from "./model";
import { courseResources } from "./course-workspace";
import { checkAgentRequestPolicy, aiBlockedCourses, aiPolicyReason, courseIdsOf } from "./ai-policy";

const obj = (id: string, sourceId: string) => ({ id, title: id, sourceId, setId: "set-" + id, introduced: false, studied: false, activity: {} as never });
function world(aiHelp?: "allowed" | "not-allowed" | "unset"): Workspace {
  const w = blank();
  w.courses = [
    { id: "c1", title: "Synthetic Course", subject: "s", description: "d", objectives: [obj("o1", "s1")] },
    { id: "c2", title: "Other Course", subject: "s", description: "d", objectives: [obj("o2", "s2")] },
  ];
  const mk = (id: string) => ({ id, title: id, location: "", author: "", kind: "text", revisions: [], current: "", missing: false });
  w.sources = [mk("s1"), mk("s2")];
  w.sets = [{ id: "set-o1", title: "set", cards: [] } as never];
  w.notes = [{ id: "n1", title: "n", body: "b", sourceId: "s1", created: 1, updated: 1, authorship: "learner", reviewed: true }];
  if (aiHelp) w.coursePolicies = [{ id: "c1", aiHelp, collected: [], examWindows: [], updated: 0 }];
  return w;
}
const src = (id: string): ContextItem => ({ kind: "source", id, title: id, text: "t" });

describe("course AI policy gate", () => {
  it("blocks material of a not-allowed course", () => {
    const w = world("not-allowed");
    expect(aiBlockedCourses(w, [src("s1")])).toEqual([{ id: "c1", title: "Synthetic Course" }]);
    expect(aiPolicyReason(w, [src("s1")])).toContain("Synthetic Course");
    expect(aiPolicyReason(w, [{ kind: "objective", id: "o1", title: "o", text: "" }])).not.toBe("");
    expect(aiPolicyReason(w, [{ kind: "note", id: "n1", title: "n", text: "" }])).not.toBe("");
    expect(aiPolicyReason(w, [{ kind: "card", id: "set-o1", title: "c", text: "" }])).not.toBe("");
    expect(aiPolicyReason(w, [{ kind: "course", id: "c1", title: "c", text: "" }])).not.toBe("");
  });
  it("blocks a source filed into the course through a note, with no objective or schedule link", () => {
    const w = world("not-allowed");
    w.sources = [...w.sources, { id: "filed-src", title: "Filed", location: "", author: "", kind: "text", revisions: [], current: "", missing: false }];
    w.notes = [...w.notes, { id: "n2", title: "filed", body: "[Course: Synthetic Course](#course=c1)", sourceId: "filed-src", created: 1, updated: 1, authorship: "learner", reviewed: true }];
    expect(w.courses[0].objectives.some((o) => o.sourceId === "filed-src")).toBe(false);
    const viaCanonical = courseResources(w, w.courses[0]);
    expect(viaCanonical.sources.map((x) => x.id)).toContain("filed-src");
    expect(aiPolicyReason(w, [src("filed-src")])).toContain("Synthetic Course");
  });
  it("allows allowed and unset policies", () => {
    expect(aiPolicyReason(world("allowed"), [src("s1")])).toBe("");
    expect(aiPolicyReason(world("unset"), [src("s1")])).toBe("");
  });
  it("allows a course with no policy", () => {
    expect(aiPolicyReason(world(), [src("s1")])).toBe("");
  });
  it("allows material that belongs to no course", () => {
    const w = world("not-allowed");
    expect(courseIdsOf(w, src("loose"))).toEqual([]);
    expect(aiPolicyReason(w, [src("loose"), { kind: "preference", id: "p", title: "p", text: "" }])).toBe("");
  });
  it("blocks a mixed selection and names only the blocked course", () => {
    const w = world("not-allowed");
    const reason = aiPolicyReason(w, [src("s2"), src("loose"), src("s1")]);
    expect(reason).toContain("Synthetic Course");
    expect(reason).not.toContain("Other Course");
  });
  it("disables Preview request and shows the reason", () => {
    const w = world("not-allowed");
    w.preferences.aiEnabled = true;
    const render = (ww: Workspace) =>
      renderToStaticMarkup(
        <AIWorkspace w={ww} change={() => {}} saveArtifact={() => {}} seed={[src("s1")]} openSource={() => {}} openSet={() => {}} openCourse={() => {}} openQuestions={() => {}} openSettings={() => {}} />,
      );
    const html = render(w);
    expect(html).toContain("AI help is turned off by the course policy for Synthetic Course");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Preview request/);
    const ok = world("allowed");
    ok.preferences.aiEnabled = true;
    const html2 = render(ok);
    expect(html2).not.toContain("turned off by the course policy");
    expect(html2).not.toMatch(/<button[^>]*disabled=""[^>]*>Preview request/);
  });
});

it("requires a reliable link for tool reads in a protected library", () => {
  const w = world("not-allowed");
  const access = (lessonPath: string, folders: Record<string, string>, courseId?: string) =>
    checkAgentRequestPolicy(w, { kind: "check-agent-access", lessonPath, courseId }, folders);
  expect(() => access("/notes/memo.md", {})).toThrow(/confirm/);
  expect(() => access("/notes/memo.md", { c2: "/elsewhere" }, "c2")).toThrow(/confirm/);
  expect(() => access("/notes/memo.md", { c1: "/notes", c2: "/notes" })).toThrow(/policy/);
  expect(() => access("/notes", { c1: "/notes/private", c2: "/notes" })).toThrow(/policy/);
  expect(() => access("/notes/memo.md", { c2: "/notes" }, "gone")).toThrow(/unavailable/);
  expect(() => access("/notes/memo.md", { c2: "/notes" }, "c2")).not.toThrow();
  expect(() => access("/notes/../private/memo.md", { c2: "/notes" })).toThrow(/path/);
  expect(() => access("C:/NOTES/Memo.md", { c1: "c:/notes" })).toThrow(/policy/);
});

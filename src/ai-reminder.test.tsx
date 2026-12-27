import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AIWorkspace from "./AIWorkspace";
import { blank, type ContextItem, type Workspace } from "./model";
import { courseResources } from "./course-workspace";
import { courseIdsOf, coursesNotedNoAI, noAIReminder } from "./ai-reminder";
import { AINotice } from "./ai-notice";
import { configuration } from "./ai-config";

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
const reminderFor = (w: Workspace, items: ContextItem[]) => noAIReminder(coursesNotedNoAI(w, items));
const src = (id: string): ContextItem => ({ kind: "source", id, title: id, text: "t" });

describe("course AI reminder", () => {
  it("reminds about material of a course marked not allowed", () => {
    const w = world("not-allowed");
    expect(coursesNotedNoAI(w, [src("s1")])).toEqual([{ id: "c1", title: "Synthetic Course" }]);
    expect(reminderFor(w, [src("s1")])).toContain("Synthetic Course");
    expect(reminderFor(w, [{ kind: "objective", id: "o1", title: "o", text: "" }])).not.toBe("");
    expect(reminderFor(w, [{ kind: "note", id: "n1", title: "n", text: "" }])).not.toBe("");
    expect(reminderFor(w, [{ kind: "card", id: "set-o1", title: "c", text: "" }])).not.toBe("");
    expect(reminderFor(w, [{ kind: "course", id: "c1", title: "c", text: "" }])).not.toBe("");
  });
  it("reminds about a source filed into the course through a note, with no objective or schedule link", () => {
    const w = world("not-allowed");
    w.sources = [...w.sources, { id: "filed-src", title: "Filed", location: "", author: "", kind: "text", revisions: [], current: "", missing: false }];
    w.notes = [...w.notes, { id: "n2", title: "filed", body: "[Course: Synthetic Course](#course=c1)", sourceId: "filed-src", created: 1, updated: 1, authorship: "learner", reviewed: true }];
    expect(w.courses[0].objectives.some((o) => o.sourceId === "filed-src")).toBe(false);
    const viaCanonical = courseResources(w, w.courses[0]);
    expect(viaCanonical.sources.map((x) => x.id)).toContain("filed-src");
    expect(reminderFor(w, [src("filed-src")])).toContain("Synthetic Course");
  });
  it("says nothing for allowed and unset courses", () => {
    expect(reminderFor(world("allowed"), [src("s1")])).toBe("");
    expect(reminderFor(world("unset"), [src("s1")])).toBe("");
  });
  it("says nothing for a course with no policy", () => {
    expect(reminderFor(world(), [src("s1")])).toBe("");
  });
  it("says nothing for material that belongs to no course", () => {
    const w = world("not-allowed");
    expect(courseIdsOf(w, src("loose"))).toEqual([]);
    expect(reminderFor(w, [src("loose"), { kind: "preference", id: "p", title: "p", text: "" }])).toBe("");
  });
  it("names only the noted course in a mixed selection", () => {
    const w = world("not-allowed");
    const reason = reminderFor(w, [src("s2"), src("loose"), src("s1")]);
    expect(reason).toContain("Synthetic Course");
    expect(reason).not.toContain("Other Course");
  });
  it("reminds about the review behind a guide with no course that is marked not allowed", () => {
    const w = world();
    w.guides = [{ id: "g1", title: "Loose review", sourceId: "loose", revisions: [], current: "", created: 1, updated: 1 }];
    w.coursePolicies = [{ id: "guide:g1", aiHelp: "not-allowed", collected: [], examWindows: [], updated: 0 }];
    expect(reminderFor(w, [src("loose")])).toBe("You noted that Loose review doesn't allow AI help.");
    expect(reminderFor(w, [{ kind: "note", id: "n9", title: "n", text: "", sourceId: "loose" }])).toContain("Loose review");
    expect(reminderFor(w, [src("s1")])).toBe("");
    w.guides = [{ ...w.guides[0], courseId: "c1" }];
    expect(reminderFor(w, [src("loose")])).toBe("");
    w.guides = [{ ...w.guides[0], courseId: undefined, sourceId: undefined }];
    expect(reminderFor(w, [src("loose"), { kind: "preference", id: "p", title: "p", text: "" }])).toBe("");
  });
  it("follows a course's guide review and saved study file, and a card made from its source", () => {
    const w = world("not-allowed");
    w.guides = [{ id: "g1", title: "Review", sourceId: "review", courseId: "c1", revisions: [], current: "", created: 1, updated: 1 }];
    w.studyFiles = [{ id: "f1", courseId: "c1", revisions: [] } as never];
    w.sets = [...w.sets, { id: "loose-set", title: "Loose", cards: [{ id: "k", sourceId: "s1" }] } as never];
    for (const item of [src("review"), src("study-file-source:f1"), { kind: "card", id: "loose-set", title: "c", text: "" } as ContextItem])
      expect(reminderFor(w, [item])).toBe("You noted that Synthetic Course doesn't allow AI help.");
  });
  it("joins several courses in one sentence", () => {
    expect(noAIReminder([])).toBe("");
    expect(noAIReminder([{ title: "A" }])).toBe("You noted that A doesn't allow AI help.");
    expect(noAIReminder([{ title: "A" }, { title: "B" }, { title: "C" }])).toBe("You noted that A, B and C don't allow AI help.");
  });
  it("offers Use it anyway beside the reminder, and never disables the request", () => {
    const render = (w: Workspace, on: boolean) => {
      w.preferences.aiEnabled = on;
      return renderToStaticMarkup(
        <AIWorkspace w={w} change={() => {}} saveArtifact={() => {}} seed={[src("s1")]} openSource={() => {}} openSet={() => {}} openCourse={() => {}} openQuestions={() => {}} openSettings={() => {}} withAI={() => {}} />,
      );
    };
    for (const on of [true, false]) {
      const noted = render(world("not-allowed"), on);
      expect(noted).toMatch(/<button class="primary">Use it anyway<\/button><p role="status"[^>]*>You noted that Synthetic Course doesn&#x27;t allow AI help\./);
      expect(noted).not.toContain("Preview request</button>");
      const clear = render(world("allowed"), on);
      expect(clear).toMatch(/<button class="primary">Preview request<\/button>/);
      expect(clear).not.toContain("You noted that");
    }
  });
});

describe("Use AI notice", () => {
  it("says what is sent, where, that it can be wrong, course rules and cost", () => {
    const html = renderToStaticMarkup(<AINotice w={blank()} />);
    for (const words of ["the text you pick", "Local model (on this device)", "It can be wrong", "their own rules about AI", "It may cost money"])
      expect(html).toContain(words);
  });
  it("names only models the learner's own settings could use", () => {
    const w = blank();
    const local = configuration(w).providers[0];
    w.ai = { ...configuration(w), providers: [local, { ...local, id: "far", name: "Far model", locality: "external" }, { ...local, id: "off", name: "Unused model", enabled: false }] };
    expect(renderToStaticMarkup(<AINotice w={w} />)).not.toContain("Far model");
    w.ai = { ...w.ai, policy: "balanced" };
    const html = renderToStaticMarkup(<AINotice w={w} />);
    expect(html).toContain("Local model (on this device), Far model (over the internet)");
    expect(html).not.toContain("Unused model");
    w.ai = { ...w.ai, providers: [] };
    expect(renderToStaticMarkup(<AINotice w={w} />)).toContain("None is ready yet");
  });
});

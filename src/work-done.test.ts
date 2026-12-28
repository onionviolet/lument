import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type Attempt, type Note, type Session, type Workspace } from "./model";
import { createSession } from "./engine";
import { defaults } from "./model";
import { weekLine, workDone } from "./work-done";

const now = new Date(2026, 11, 28, 15).getTime(), DAY = 86_400_000;
const attempt = (id: string, time: number, correct: boolean | null, response = "x"): Attempt => ({ id, cardId: "c", revision: 1, prompt: "p", expected: "e", response, correct, kind: "typed", time, latency: 1 });
function base() {
  const set = { ...newSet(), id: "set", title: "Synthetic set", cards: [{ ...newCard(), id: "c", term: "a", definition: "b" }] }, w: Workspace = { ...blank(), sets: [set] };
  const session = (id: string, attempts: Attempt[], more: Partial<Session> = {}): Session => ({ ...createSession(w, ["set"], "Write", defaults), id, title: "Synthetic set", attempts, ...more });
  return { w, session };
}
const note = (id: string, created: number, more: Partial<Note> = {}): Note => ({ id, title: id, body: "words", created, updated: created, authorship: "learner", reviewed: true, ...more });

describe("work done", () => {
  it("leaves out a session that was only opened, and splits one worked on over two days", () => {
    const { w, session } = base();
    const got = workDone({ ...w, sessions: [session("idle", []), session("s", [attempt("1", now - DAY, false), attempt("2", now - 1000, true), attempt("3", now - 900, null, "known"), attempt("4", now - 800, null, "learning")])] }, now);
    expect(got.days.map((d) => d.items.map((x) => x.detail))).toEqual([["Write · 2 of 3 answers right"], ["Write · 0 of 1 answer right"]]);
    expect(weekLine(got)).toBe("4 card answers on 2 days in the last week.");
  });
  it("doesn't tell how an unfinished test is going", () => {
    const { w, session } = base();
    expect(workDone({ ...w, sessions: [session("t", [attempt("1", now - 5, true)], { mode: "Test", done: false })] }, now).days[0].items[0].detail).toBe("Test · in progress");
  });
  it("gathers notes and highlights by reading, and leaves out an AI's drafts and old work", () => {
    const { w } = base(), source = { id: "r", title: "Synthetic reading", location: "", author: "", kind: "text" as const, current: "r1", missing: false, revisions: [] };
    const at = { sourceId: "r", excerpt: "some words" };
    const got = workDone({ ...w, sources: [source], notes: [note("a", now - 50, at), note("b", now - 40, { ...at, body: "" }), note("c", now - 30, { ...at, body: "" }), note("ai", now - 20, { authorship: "AI draft" }), note("old", now - 40 * DAY)] }, now);
    expect(got.days.flatMap((d) => d.items)).toMatchObject([{ title: "Synthetic reading", detail: "1 note written · 2 highlights", at: { kind: "notes", noteId: "c" } }]);
  });
  it("is empty for a new library", () => { const got = workDone(blank(), now); expect(got.days).toEqual([]); expect(weekLine(got)).toBe(""); });
});

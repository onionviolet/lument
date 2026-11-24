import { describe, expect, it } from "vitest";
import { blank, newCard, newSet } from "./model";
import { dueReviewSession } from "./study-mode";
import { workspaceStats } from "./stats";
import { peeks, todayOf } from "./today";

const now = new Date(2026, 10, 12, 15, 0);
const item = (title: string, done = false, kind: "source" | "note" = "source") => ({
  kind,
  target: title,
  title,
  scope: "",
  done,
});
const base = () => {
  const w = blank();
  return w;
};

describe("today", () => {
  it("lists today's readings, unread earlier ones and later class days", () => {
    const w = base();
    w.courses = [
      {
        ...(w.courses[0] ?? {}),
        id: "c1",
        title: "POL",
        readingSchedule: [
          { id: "d0", date: "2026-11-10", topic: "Old", items: [item("late"), item("read", true)] },
          { id: "d1", date: "2026-11-12", topic: "Now", items: [item("a"), item("b", true), item("aid", false, "note")] },
          { id: "d2", date: "2026-11-14", topic: "Next", items: [item("c")] },
          { id: "d3", date: "", topic: "Loose", items: [item("d")] },
        ],
      } as any,
    ];
    const t = todayOf(w, now);
    expect(t.date).toBe("2026-11-12");
    expect(t.readings.map((r) => [r.item.title, r.overdue])).toEqual([
      ["late", true],
      ["a", false],
      ["b", false],
    ]);
    expect(t.upcoming.map((u) => u.day.id)).toEqual(["d2"]);
    expect(t.headline).toBe("2 readings left today.");
  });

  it("counts due cards the way a due session draws them", () => {
    const w = base();
    const card = (id: string, term = "t") => ({ id, revision: 1, term, definition: "d" }) as any;
    w.sets = [
      { id: "s1", title: "Set", cards: [card("a"), card("b"), card("blank", " "), card("c")] } as any,
      { id: "s2", title: "Archived", archived: true, cards: [card("z")] } as any,
    ];
    const review = (cardId: string, due: number, revision = 1) => ({ cardId, revision, due }) as any;
    w.reviews = [
      review("a", now.getTime() - 1),
      review("b", now.getTime() + 60_000),
      review("blank", 0),
      review("c", 0, 2),
      review("z", 0),
    ];
    const t = todayOf(w, now);
    expect(t.due.map((d) => [d.set.id, d.count])).toEqual([["s1", 1]]);
    expect(t.headline).toBe("1 card to review left today.");
  });

  it("launches due diagram cards and ignores archived and superseded review dates", () => {
    const marker = { ...newCard(), term: "Marker", definitionImage: "image", hotspot: { x: .5, y: .5 } };
    const archived = { ...newCard(), term: "Archived", definition: "Answer" };
    const w = base();
    w.sets = [
      { ...newSet(), cards: [marker] },
      { ...newSet(), cards: [archived], archived: true },
    ];
    const time = now.getTime();
    const due = { cardId: marker.id, revision: marker.revision, due: time, last: time - 1,
      correct: 1, wrong: 0, known: 0, streak: 1, interval: 1 };
    w.reviews = [due, { ...due, revision: marker.revision + 1, due: time + 5 },
      { ...due, cardId: archived.id, due: time + 10 }];
    expect(todayOf(w, now).dueCount).toBe(1);
    expect(workspaceStats(w, time).due).toEqual([due]);
    expect(dueReviewSession(w, undefined, now)?.questions.map((q) => q.card.id)).toEqual([marker.id]);
    expect(todayOf({ ...w, reviews: w.reviews.slice(1) }, now).nextDue).toBeUndefined();
  });

  it("says so when nothing is scheduled", () => {
    expect(todayOf(base(), now).headline).toBe("Nothing scheduled for today.");
  });
  it("writes hover peeks for a course with and without readings", () => {
    const w = base();
    const course = { ...(w.courses[0] ?? {}), id: "c1", title: "POL", readingSchedule: [
      { id: "d1", date: "2026-11-12", topic: "Now", items: [item("one"), item("two", true)] },
      { id: "d2", date: "2026-11-14", topic: "Next", items: [item("three")] },
    ] } as (typeof w.courses)[number];
    w.courses = [course, { ...course, id: "c2", title: "Empty", readingSchedule: [] }];
    const p = peeks(w, now);
    expect(p.course(w.courses[0]).split("\n").slice(0, 2)).toEqual(["POL", "1 reading to do"]);
    expect(p.course(w.courses[0])).toMatch(/Next class .*14/);
    expect(p.course(w.courses[1])).toBe("Empty\nNo readings scheduled");
  });
});

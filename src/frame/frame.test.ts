import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { blank, newSet, type Workspace } from "../model";
import type { Navigation } from "../course-workspace";
import { courseIndex } from "../course-index";
import { newBoard } from "../board/model";
import { parseHash, toHash } from "../routes";
import { arrive, close, isLive, MOST, move, noTabs, prune, readTabs, scrolled, tabKey, writeTabs, type Tabs } from "./tabs";
import { courseOf, nameOf, pathTo, up } from "./places";

const keys = (t: Tabs) => t.list.map((x) => x.key);
const walk = (...places: Navigation[]) => places.reduce((t, n, i) => arrive(t, n, i + 1).tabs, noTabs());
const reading: Navigation = { page: "sources", sourceId: "r1" }, board: Navigation = { page: "board", boardId: "b1" };

describe("what gets a tab", () => {
  it("opens one tab for each thing, beside the one it was opened from", () => {
    const t = walk(reading, board, { page: "home" }, { page: "set", selected: "s1" });
    expect(keys(t)).toEqual(["today", "set:s1", "source:r1", "board:b1"]);
    expect(t.open).toBe("set:s1");
  });
  it("keeps moving about in one thing inside its tab", () => {
    const t = walk({ page: "set", selected: "s1" }, { page: "setup", selected: "s1", mode: "Learn" }, { page: "study", selected: "s1", sessionId: "x" });
    expect(keys(t)).toEqual(["today", "set:s1"]);
    expect(t.list[1].at.page).toBe("study");
  });
  it("shares one tab between the pages for finding things", () => {
    expect(keys(walk({ page: "sets" }, { page: "sources" }, { page: "settings" }, { page: "stats" }, { page: "courses" }, { page: "board" }))).toEqual(["today", "browse"]);
  });
  it("keeps a quiz apart from the course it was started from", () => {
    expect(tabKey({ page: "courses", courseId: "c1", quizRunId: "q1" })).toBe("quiz:q1");
    expect(tabKey({ page: "sources", sourceId: "r1", quizRunId: "q1" })).toBe("source:r1");
  });
  it("lets the longest unused tab go once there are too many, never Today or the open one", () => {
    const t = walk(...Array.from({ length: MOST + 4 }, (_, i): Navigation => ({ page: "set", selected: "s" + i })));
    expect(t.list).toHaveLength(MOST);
    expect(keys(t)).toContain("today");
    expect(keys(t)).not.toContain("set:s0");
    expect(t.open).toBe("set:s" + (MOST + 3));
  });
});

describe("coming back to a tab", () => {
  it("shows a thing as it was left when it is asked for by name", () => {
    let t = walk({ page: "set", selected: "s1" }, { page: "study", selected: "s1", sessionId: "x" }, reading);
    const r = arrive(t, { page: "set", selected: "s1" }, 9);
    expect(r.back?.at).toEqual({ page: "study", selected: "s1", sessionId: "x" });
    t = scrolled(walk(reading, board), "source:r1", 740);
    expect(arrive(t, reading, 9)).toMatchObject({ tabs: { open: "source:r1", list: [{}, { y: 740 }, {}] } });
  });
  it("goes to the spot when a spot is asked for", () => {
    const t = scrolled(walk({ ...reading, sourcePage: 3 }, board), "source:r1", 740), r = arrive(t, { ...reading, sourcePage: 9 }, 9);
    expect(r.back).toBeUndefined();
    expect(r.tabs.list[1]).toMatchObject({ at: { sourcePage: 9 } });
    expect(r.tabs.list[1].y).toBeUndefined();
  });
  it("changes nothing when nothing moved", () => { const t = walk(reading); expect(arrive(t, { ...reading, noteId: undefined }, 9).tabs).toBe(t); });
});

describe("closing and moving", () => {
  it("shows the tab used last, and never closes Today", () => {
    const t = walk(reading, board, { page: "home" }, board), r = close(t, "board:b1");
    expect(r.show?.key).toBe("today");
    expect(close(t, "source:r1").tabs.open).toBe("board:b1");
    expect(close(t, "source:r1").show).toBeUndefined();
    expect(close(t, "today").tabs).toBe(t);
  });
  it("opens a list when asked for one, not the page last seen in that tab", () => {
    for (const page of ["guides", "sources", "quiz", "sets", "questions", "board", "courses"] as Navigation["page"][]) {
      const t = walk({ page: "settings" }, { page: "home" }), r = arrive(t, { page });
      expect(r.back, page).toBeUndefined(); expect(r.tabs.list.find((x) => x.key === r.tabs.open)?.at).toEqual({ page });
    }
  });
  it("moves a tab but keeps Today first", () => {
    const t = walk(reading, board);
    expect(keys(move(t, "board:b1", 0))).toEqual(["today", "board:b1", "source:r1"]);
    expect(move(t, "today", 2)).toBe(t);
  });
});

function library(): Workspace {
  const w = blank(), set = { ...newSet(), id: "s1", title: "Tides" }, loose = { ...newSet(), id: "s2", title: "Loose" };
  w.sets = [set, loose];
  w.sources = [{ id: "r1", title: "The shore", kind: "Text", location: "", author: "", revisions: [], current: "v1" } as unknown as Workspace["sources"][number]];
  w.courses = [{ id: "c1", title: "OCN 101 · Oceans", subject: "", description: "", studySetIds: ["s1"], objectives: [{ id: "o1", title: "", sourceId: "r1" }] } as unknown as Workspace["courses"][number]];
  const b = newBoard("Shore board", "testdevice");
  w.boards = [{ ...b, id: "b1", cards: [{ id: "k", kind: "reading", place: { x: 0, y: 0, w: 1, h: 1 }, source: { id: "r1", revision: "v1" }, at: {} } as never] }];
  return w;
}
describe("where a place sits", () => {
  const w = library(), index = courseIndex(w), path = (n: Navigation, section?: never) => pathTo(w, courseOf(w, index, n), n, section).map((s) => s.label).join(" > ");
  it("names every step down to it, also when it was opened from elsewhere", () => {
    expect(path(reading)).toBe("Courses > OCN 101 · Oceans > Readings > The shore");
    expect(path({ page: "setup", selected: "s1" })).toBe("Courses > OCN 101 · Oceans > Cards > Tides > Choose how");
    expect(path({ page: "set", selected: "s2" })).toBe("Practice > Cards > Loose");
    expect(path({ page: "sources" })).toBe("Library > Sources & notes");
    expect(path(board)).toBe("Boards > Shore board");
    expect(path({ page: "home" })).toBe("Today");
  });
  it("puts a board with the course of what is read on it", () => expect(courseOf(w, index, board)?.id).toBe("c1"));
  it("leads up from anywhere to Today in a few steps", () => {
    for (const start of [reading, board, { page: "study", selected: "s1", sessionId: "x" }, { page: "set", selected: "s2" }, { page: "settings" }, { page: "ai", courseId: "c1" }, { page: "guides" }] as Navigation[]) {
      let n = start, steps = 0;
      while (tabKey(n) !== "today" && steps++ < 8) {
        const section = n.page === "courses" && n.courseId ? (n as { section?: never }).section : undefined, to = up(pathTo(w, courseOf(w, index, n), n, section), n)!;
        expect(to.go, JSON.stringify(n)).toBeTruthy();
        n = to.go as Navigation;
      }
      expect(steps, start.page).toBeLessThan(6);
    }
  });
  it("still has a step to stand on when the open thing was just deleted", () => {
    const empty = blank(), none = courseIndex(empty);
    for (const n of [reading, board, { page: "courses", courseId: "c1" }, { page: "set", selected: "s1" }, { page: "study", selected: "s1", sessionId: "x" }, { page: "sources", noteId: "n" }, { page: "guides", guideId: "g" }, { page: "quiz", quizRunId: "q" }] as Navigation[])
      expect(pathTo(empty, courseOf(empty, none, n), n).length, JSON.stringify(n)).toBeGreaterThan(0);
  });
  it("falls back to a plain name when the thing is gone", () => expect(nameOf(w, { page: "sources", sourceId: "no" })).toBe("Sources & notes"));
});

describe("tabs whose material is gone", () => {
  it("drops them, except the open one, and keeps a set whose practice was cleared", () => {
    const w = library(), t = walk({ page: "set", selected: "gone" }, { page: "study", selected: "s1", sessionId: "gone" }, reading, board, { page: "board", boardId: "gone" });
    const kept = prune(w, t);
    expect(keys(kept)).toEqual(["today", "set:s1", "source:r1", "board:b1", "board:gone"]);
    expect(kept.list[1].at).toEqual({ page: "set", selected: "s1" });
    expect(prune(w, kept)).toBe(kept);
    w.boards![0].gone = true;
    expect(isLive(w, board)).toBe(false);
  });
});

describe("tabs on this device", () => {
  let store: Map<string, string>;
  beforeEach(() => { store = new Map(); Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } }); });
  afterEach(() => { delete (globalThis as { localStorage?: Storage }).localStorage; });
  it("a page for finding things opens itself, not the last one looked at", () => {
    const settings: Navigation = { page: "settings" }, boards: Navigation = { page: "board" };
    const { tabs, back } = arrive(walk(settings, reading), boards);
    expect([back, tabs.open, tabs.list.find((t) => t.key === "browse")?.at]).toEqual([undefined, "browse", boards]);
  });
  it("come back after closing", () => {
    const t = scrolled(walk({ ...reading, sourcePage: 4 }, board), "source:r1", 512);
    writeTabs(t);
    expect(readTabs()).toEqual(t);
  });
  it("start over from anything damaged", () => {
    for (const bad of ["", "{", "[]", '{"list":3}', '{"list":[null,{"at":{"page":"nowhere"}},{"at":{"page":"set","selected":7}}],"open":"x"}']) { store.set("lumen.tabs.v1", bad); expect(readTabs()).toEqual(noTabs()); }
  });
});

describe("a board's address", () => {
  it("goes round, and the one from before tabs still opens", () => {
    expect(parseHash(toHash(board))).toEqual({ kind: "position", position: board });
    expect(parseHash("#board&id=b1")).toEqual({ kind: "position", position: board });
    expect(parseHash("#board")).toEqual({ kind: "position", position: { page: "board" } });
  });
});

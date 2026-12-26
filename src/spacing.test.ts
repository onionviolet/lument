import { describe, expect, it } from "vitest";
import { applyAttempts, attempt, createSession, withSession } from "./engine";
import { blank, defaults, newCard, newSet, type Attempt, type Workspace } from "./model";
import { setExport } from "./storage";

const day = 86400000;
const card = { ...newCard(), term: "greeting", definition: "hello" };
const first = { ...newSet("A"), cards: [card] };
const second = { ...newSet("B"), cards: [{ ...newCard(), term: "color", definition: "blue" }] };
const start: Workspace = { ...blank(), sets: [first, second] };

function study(w: Workspace, response: string, time: number, mode: "Flashcards" | "Write" = "Flashcards", sets = [first.id]) {
  const s = createSession(w, sets, mode, defaults);
  return withSession(w, { ...s, attempts: s.questions.map((q) => ({ ...attempt(q, response, defaults), time })) });
}
function edit(w: Workspace, change: Partial<Attempt>, index = w.sessions.length - 1) {
  const s = w.sessions[index];
  return withSession(w, { ...s, attempts: s.attempts.map((a) => ({ ...a, ...change })) });
}
// A set export keeps this card's schedule but leaves out a session that covered two sets.
function longKnown() {
  const mixed = study(start, "hello", 0, "Write", [first.id, second.id]);
  const w = setExport(mixed, first);
  expect(w.sessions).toHaveLength(0);
  return { ...w, reviews: w.reviews.map((r) => ({ ...r, streak: 6, interval: 60, due: 60 * day })) };
}
const timing = (w: Workspace) => w.reviews.map(({ streak, interval, due, last }) => ({ streak, interval, due, last }));

describe("review spacing after a correction", () => {
  it.each([["learning", "known"], ["known", "learning"]])("keeps a long imported interval when %s becomes %s", (from, to) => {
    const answered = study(longKnown(), from, 2 * day);
    const corrected = edit(answered, { response: to });
    expect(timing(answered)[0].due).toBe(60 * day);
    expect(timing(corrected)).toEqual(timing(answered));
    expect(corrected.reviews[0].known).toBe(to === "known" ? 1 : 0);
    expect(edit(corrected, { response: from }).reviews).toEqual(answered.reviews);
  });

  it("still brings a card back within minutes when a right answer is changed to a miss", () => {
    const answered = study(longKnown(), "hello", 61 * day, "Write");
    const corrected = edit(answered, { correct: false });
    expect(timing(corrected)[0]).toMatchObject({ streak: 0, interval: 0, due: 61 * day + 600000 });
  });

  it("matches a plain replay through random corrections, undos and removals when no history is missing", () => {
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 2000; run++) {
      let w = start, time = 0;
      for (let step = 0; step < 10; step++) {
        const at = w.sessions.length && pick(3) ? pick(w.sessions.length) : -1;
        if (at < 0) {
          time += [0.001, 0.3, 1, 4][pick(4)] * day;
          const typed = pick(2);
          w = study(w, (typed ? ["hello", "miss"] : ["known", "learning"])[pick(2)], time, typed ? "Write" : "Flashcards", pick(3) ? [first.id] : [first.id, second.id]);
        } else {
          const s = w.sessions[at], a = s.attempts[0];
          const next = !pick(5) ? withSession(w, { ...s, attempts: [] })
            : !a ? w : edit(w, a.correct === null ? { response: pick(2) ? "known" : "learning" } : { override: !!pick(2) }, at);
          w = pick(4) ? next : withSession(next, s);
        }
        const all = w.sessions.flatMap((s) => s.attempts).sort((a, b) => a.time - b.time);
        const plain = applyAttempts({ ...w, reviews: [] }, all).reviews;
        const sorted = (rows: typeof plain) => rows.slice().sort((a, b) => a.cardId.localeCompare(b.cardId));
        expect(sorted(w.reviews)).toEqual(sorted(plain));
      }
    }
  });
});

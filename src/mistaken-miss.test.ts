import { describe, expect, it } from "vitest";
import { attempt, createSession, withSession } from "./engine";
import { blank, defaults, newCard, newSet, type Attempt, type Review, type Workspace } from "./model";
import { backup, setExport, validate } from "./storage";

const day = 86400000, soon = 600000;
const first = { ...newSet("A"), cards: [{ ...newCard(), term: "greeting", definition: "hello" }] };
const second = { ...newSet("B"), cards: [{ ...newCard(), term: "color", definition: "blue" }] };
const cardId = first.cards[0].id, mixed = [first.id, second.id];
const empty: Workspace = { ...blank(), sets: [first, second] };

/** One answer to the card in set A, in a session of its own. */
function answer(w: Workspace, response: string, time: number, sets = [first.id]) {
  const typed = !["known", "learning"].includes(response);
  const s = createSession(w, sets, typed ? "Write" : "Flashcards", { ...defaults, shuffle: false });
  const q = s.questions.find((x) => x.card.id === cardId)!;
  return withSession(w, { ...s, attempts: [{ ...attempt(q, response, defaults), time }] });
}
const mark = (w: Workspace, change: Partial<Attempt>, index = w.sessions.length - 1) => {
  const s = w.sessions[index];
  return withSession(w, { ...s, attempts: s.attempts.map((a) => ({ ...a, ...change })) });
};
const fix = (w: Workspace, index?: number) => mark(w, { override: true }, index);
const unfix = (w: Workspace, index?: number) => mark(w, { override: undefined }, index);
const row = (w: Workspace) => {
  const { streak, interval, due, last, known, correct, wrong } = w.reviews.find((r) => r.cardId === cardId)!;
  return { streak, interval, due: due / day, last: last / day, known, correct, wrong };
};
const file = (w: Workspace) => validate(JSON.parse(JSON.stringify(backup(w))));
/** A card from someone else's file: an eight-day gap earned in sessions the file leaves out. */
const sent = (extra: Partial<Review> = {}): Workspace => ({ ...empty, reviews: [{ cardId, revision: 1, correct: 4, wrong: 1, known: 7, streak: 4, interval: 8, last: 0, due: 8 * day, ...extra }] });

describe("a miss that was a mistake", () => {
  it.each([[9, "when due"], [3, "before it was due"], [8, "at the very moment it was due"]])("corrected on day %s, %s: the same as right the first time", (at) => {
    const right = answer(sent(), "hello", at * day), corrected = fix(answer(sent(), "helo", at * day));
    expect(row(corrected)).toEqual(row(right));
    expect(row(corrected).due).toBe(at < 8 ? 8 : at + 16);
  });

  it("gives back the gap after reopening from a backup, and in a set file sent on", () => {
    expect(row(fix(file(answer(sent(), "helo", 9 * day))))).toEqual(row(answer(sent(), "hello", 9 * day)));
    expect(row(fix(file(setExport(answer(sent(), "helo", 9 * day), first)))).due).toBe(25);
  });
  it("leaves a true miss alone: it comes back in ten minutes, and the next right answer starts from one day", () => {
    const missed = answer(sent(), "helo", 9 * day);
    expect(row(missed)).toEqual({ streak: 0, interval: 0, due: 9 + soon / day, last: 9, known: 7, correct: 4, wrong: 2 });
    expect(row(answer(missed, "hello", 9.5 * day))).toMatchObject({ streak: 1, interval: 1, due: 10.5 });
  });
  it("can be undone and redone, in any order, any number of times", () => {
    const missed = answer(sent(), "helo", 9 * day), fixed = fix(missed);
    expect(unfix(fixed).reviews).toEqual(missed.reviews);
    expect(fix(unfix(fixed)).reviews).toEqual(fixed.reviews);
    expect(unfix(fix(unfix(fixed))).reviews).toEqual(missed.reviews);
    expect(row(answer(unfix(fixed), "hello", 9.5 * day)).due).toBe(10.5);
  });
  it("keeps the cautious gap when the card was reviewed again before the correction", () => {
    for (const next of ["hello", "helo", "learning"]) {
      const w = answer(answer(sent(), "helo", 9 * day), next, 9.02 * day), right = answer(answer(sent(), "hello", 9 * day), next, 9.02 * day);
      const { known, correct, wrong } = row(right);
      expect(row(fix(w, 0)), next).toMatchObject({ known, correct, wrong });
      expect(row(fix(w, 0)).due, next).toBeLessThanOrEqual(row(right).due);
      expect(row(fix(w, 0)).due, next).toBeLessThanOrEqual(10.02);
    }
    // Three days later, not minutes. The four right answers and a miss the file leaves out could have come in between, so
    // the card keeps the date it had, day 13.
    expect(row(fix(answer(answer(sent(), "helo", 9 * day), "hello", 12 * day), 0))).toMatchObject({ correct: 6, wrong: 1, streak: 1, due: 13 });
  });
  it("moves the date on when every answer is here, whichever comes first, the correction or the next right answer", () => {
    const missed = answer(answer(answer(empty, "hello", day), "hello", 2 * day), "helo", 5 * day);
    expect(row(answer(fix(missed), "hello", 6 * day))).toMatchObject({ correct: 4, wrong: 0, streak: 3, interval: 6, due: 11 });
    expect(row(fix(answer(missed, "hello", 6 * day), 2))).toMatchObject({ correct: 4, wrong: 0, streak: 3, interval: 6, due: 11 });
  });
  it("correcting one card leaves another card's miss in the same session as it was, and still correctable", () => {
    const other = second.cards[0].id, start = { ...sent(), reviews: [...sent().reviews, { ...sent().reviews[0], cardId: other }] };
    const s = createSession(start, mixed, "Write", { ...defaults, shuffle: false });
    let w = withSession(start, { ...s, attempts: s.questions.map((q) => ({ ...attempt(q, "nope", defaults), time: 9 * day })) });
    const one = (id: string) => { const x = w.sessions[0]; w = withSession(w, { ...x, attempts: x.attempts.map((a) => (a.cardId === id ? { ...a, override: true } : a)) }); };
    const before = w.reviews.find((r) => r.cardId === other); one(cardId);
    expect(w.reviews.find((r) => r.cardId === other)).toEqual(before); one(other);
    expect(w.reviews.map((r) => r.due / day)).toEqual([25, 25]);
  });
});

describe("the faults an earlier attempt had", () => {
  // An older version doesn't know the memory: it keeps the field on a new answer, and drops it when it corrects.
  const forget = (w: Workspace): Workspace => ({ ...w, reviews: w.reviews.map(({ beforeMiss: _, ...r }) => r) });
  const x = answer(answer(empty, "learning", day), "x", 1.5 * day);

  it("F1: Learning taken away and put back before a miss leaves the miss due in ten minutes", () => {
    const s = x.sessions[0], back = withSession(withSession(x, { ...s, attempts: [] }), s);
    expect(row(back).due).toBe(1.5 + soon / day);
    expect(row(fix(back)).due).toBe(2);
  });
  it.each(["learning", "hello"])("F2: a file that leaves out an earlier %s never brings the card back late", (r) => {
    const w = fix(file(setExport(answer(answer(empty, r, day, mixed), "x", 1.5 * day), first)));
    expect(row(w).due).toBe(2);
    expect(row(answer(w, "hello", 1.75 * day)).due).toBe(2);
  });
  it("F3: an earlier miss corrected in an older version isn't mistaken for the state before this one", () => {
    const w = answer(answer(empty, "x", day), "x", 1.5 * day), old = forget(fix(forget(w), 0));
    expect(row(fix(old)).due).toBe(2);
    // Even if that version had left the memory in place.
    expect(row(fix({ ...old, reviews: old.reviews.map((r) => ({ ...r, beforeMiss: w.reviews[0].beforeMiss })) })).due).toBe(2);
  });
  it("F4: a second miss that a file leaves out still counts", () => {
    const w = file(setExport(answer(answer(answer(empty, "hello", day), "x", 2 * day), "x", 2 * day, mixed), first));
    expect(w.sessions).toHaveLength(2);
    expect(row(fix(w)).due).toBe(2 + soon / day);
    // The same from an older version's file, when the unseen miss came later.
    const later = forget(file(setExport(answer(answer(answer(empty, "hello", day), "x", 2 * day), "x", 2.5 * day, mixed), first)));
    expect(row(fix(later)).due).toBe(2.5 + soon / day);
  });
  describe("F7: two misses at the same moment, one in a mixed set that the file leaves out", () => {
    const whole = answer(answer(answer(empty, "hello", day), "x", 2 * day), "x", 2 * day, mixed), sentOn = file(setExport(whole, first));
    const corrected = { correct: 2, wrong: 1, streak: 0, interval: 0, due: 2 + soon / day }, retried = { correct: 3, wrong: 1, streak: 1, interval: 1, due: 3.5 };
    it.each([["the whole history", whole], ["a file from this version", sentOn], ["a file from an older version", file(forget(sentOn))]])("%s: the correction and a right retry give the same review in either order", (_, w) => {
      const fixed = fix(w, 1);
      expect(row(fixed)).toMatchObject(corrected);
      expect(row(answer(fixed, "hello", 2.5 * day))).toMatchObject(retried);
      expect(row(fix(answer(w, "hello", 2.5 * day), 1))).toMatchObject(retried);
      expect(row(unfix(fixed, 1))).toMatchObject({ correct: 1, wrong: 2, streak: 0, due: 2 + soon / day });
      expect(fix(unfix(fixed, 1), 1).reviews.map(({ due, correct, wrong }) => ({ due, correct, wrong }))).toEqual([{ due: 2 * day + soon, correct: 2, wrong: 1 }]);
    });
  });
  it("a memory taken from a review that an older version left behind its answers is ignored", () => {
    // d789c16 can leave the day-4 answer out of the review when an earlier session is put back.
    const w = answer(answer(empty, "x", 2 * day), "hello", 4 * day), missed = answer(empty, "x", 2 * day).reviews;
    const fixed = fix(answer({ ...w, reviews: forget({ ...w, reviews: missed }).reviews }, "x", 4.5 * day));
    expect(row(fixed).due).toBe(5);
  });
  it.each([{ due: 1e99 }, { due: -1 }, { interval: 9000, due: 9000 * day }, { last: 10 * day }, { due: "8" }, { streak: null }])("F5: a memory no Lumen could have written is ignored: %o", (bad) => {
    const w = answer(sent(), "x", 9 * day), hand = { ...w, reviews: w.reviews.map((r) => ({ ...r, beforeMiss: { ...r.beforeMiss!, ...bad } as Review["beforeMiss"] })) };
    // The file also leaves out a miss, so without a memory to trust the card keeps its ten minutes.
    expect(row(fix(file(hand))).due).toBe(9 + soon / day);
  });
  it("F7: whatever answers a file leaves out, a correction counts the same as with the whole history and never moves the date later", () => {
    let seed = 7; const pick = <T,>(from: T[]) => from[Math.floor((seed = (seed * 48271) % 2147483647) / 2147483647 * from.length)];
    let checked = 0;
    for (let i = 0; i < 1500; i++) {
      let w = empty, t = 1;
      for (let k = pick([2, 3, 4, 5, 6]); k > 0; k--) { t += pick([0, 0.003, 0.5, 1, 1.5, 3, 6]); w = answer(w, pick(["hello", "hello", "hello", "x", "x", "x", "known", "learning"]), t * day, pick([true, true, false]) ? [first.id] : mixed); }
      const misses = w.sessions.flatMap((s, n) => (s.setIds.length === 1 && s.attempts[0].correct === false ? [n] : []));
      if (!misses.length || w.sessions.every((s) => s.setIds.length === 1)) continue;
      const at = pick(misses), whole = fix(w, at), sentOn = setExport(w, first), here = sentOn.sessions.findIndex((s) => s.id === w.sessions[at].id);
      for (const part of [sentOn, forget(sentOn)]) {
        const { known, correct, wrong } = row(whole), now = row(fix(part, here));
        expect(now).toMatchObject({ known, correct, wrong });
        // Learning is never counted, so a file that leaves out only those shows no sign of them.
        const traceless = w.sessions.every((s) => s.setIds.length === 1 || s.attempts[0].response === "learning");
        if (!traceless) expect(now.due, w.sessions.map((s) => `${s.setIds.length > 1 ? "unseen " : ""}${s.attempts[0].response} ${s.attempts[0].time / day}`).join(", ")).toBeLessThanOrEqual(Math.max(row(whole).due, row(w).due) + 1e-6);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
  it("F6: a correction rewrites only its own session", () => {
    let w = empty; for (const t of [1, 1.5, 3, 4]) w = answer(w, "x", t * day);
    const fixed = fix(w, 0);
    expect(fixed.sessions.map((s, i) => s === w.sessions[i])).toEqual([false, true, true, true]);
  });
});

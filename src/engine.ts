import {
  id,
  type Card,
  type Options,
  type Question,
  type Session,
  type Workspace,
  type Mode,
  type Attempt,
  type Review,
  type Activity,
} from "./model";
import { plainMarks, sameUnits } from "./typed-text";
export const normalize = (
  value: string,
  o: Pick<Options, "strict" | "punctuation">,
) => {
  if (o.strict) return value;
  let text = plainMarks(value)
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, " ");
  // Only the trailing run of sentence-ending marks in prose. Digits or hyphens
  // elsewhere ("well-being.", "Chapter 3.") no longer disable it; decimal
  // points, signs and operators inside the answer stay meaningful.
  if (o.punctuation && /\p{L}{2}/u.test(text))
    text = text.replace(/[.!?。！？]+$/u, "");
  return text;
};
/** Whether a typed answer says what the card says. A strict session compares every character. */
const sameAnswer = (a: string, typed: string, o: Options) =>
  normalize(a, o) === normalize(typed, o) && (o.strict || sameUnits(a, typed));
// The side a card is asked from. A diagram label always shows the diagram with
// its marker and asks for the label, whichever direction the session uses.
export const sideOf = (c: Card, o: Options): Options["direction"] =>
  c.hotspot ? "definition" : o.direction;
export const answer = (c: Card, o: Options) =>
  sideOf(c, o) === "term" ? c.definition : c.term;
export const prompt = (c: Card, o: Options) =>
  sideOf(c, o) === "term" ? c.term : c.definition;
// Alternatives are other accepted definitions, so they count only when the definition is the answer.
const alternatives = (c: Card, o: Options) => (sideOf(c, o) === "term" ? c.alternatives : []);
export const promptImage = (c: Card, o: Options) =>
  sideOf(c, o) === "term" ? c.termImage : c.definitionImage;
export const answerImage = (c: Card, o: Options) =>
  sideOf(c, o) === "term" ? c.definitionImage : c.termImage;
// What a card asks: its words, its picture and, on a diagram, its marker. Cards that share only the words ask different things.
const promptKey = (c: Card, o: Options) =>
  JSON.stringify([prompt(c, o), promptImage(c, o) || "", c.hotspot ? [c.hotspot.x, c.hotspot.y] : ""]);
/** A question made before pictures counted can hold the answer to another picture. Those are dropped before it is marked. */
export function acceptedNow(q: Question, cards: Card[], o: Options): Question {
  if (!q.accepted || !promptImage(q.card, o)) return q;
  const right = new Set([answer(q.card, o), ...alternatives(q.card, o), ...cards.filter((x) => promptKey(x, o) === promptKey(q.card, o)).map((x) => answer(x, o))]);
  const accepted = q.accepted.filter((a) => right.has(a));
  return accepted.length === q.accepted.length ? q : { ...q, accepted };
}
export const accepted = (c: Card, input: string, o: Options) =>
  [answer(c, o), ...alternatives(c, o)].some(
    (a) => sameAnswer(a, input, o),
  );
// Fisher–Yates on a copy. `random` is injectable so tests can pin the order.
export function shuffled<T>(a: readonly T[], random = Math.random): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
// An unsubmitted set test hides definitions, so leaving it needs submit or an explicit abandon.
export const lockedSetTest = (s?: Session) =>
  !!s && s.mode === "Test" && !s.done && s.questions.length > 0;
// Space and 1–4 belong to a focused control, not to the study shortcut handler.
export const ownsShortcutKeys = (
  t: {
    tagName?: string;
    isContentEditable?: boolean;
  } | null,
) =>
  !!t &&
  (!!t.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "SUMMARY"].includes(
      t.tagName || "",
    ));
export const studyableCard = (c: Card) =>
  !!(c.term.trim() && (c.definition.trim() || (c.hotspot && c.definitionImage)));

/** A card nobody has put anything into: safe to replace when cards are imported. */
export const untouchedCard = (c: Card) =>
  ![c.term, c.definition, c.explanation, c.notes, c.tags, ...c.alternatives].some((x) => x.trim()) &&
  !c.termImage && !c.definitionImage && !c.hotspot && !c.starred && !c.sourceId && !c.noteId;

export const cardRevisionKey = (cardId: string, revision: number) =>
  cardId + ":" + revision;

// Review rows belong to the current studyable revisions of active cards.
export function activeReviewRows(w: Workspace) {
  const keys = new Set(w.sets.filter((s) => !s.archived)
    .flatMap((s) => s.cards.filter(studyableCard))
    .map((c) => cardRevisionKey(c.id, c.revision)));
  return w.reviews.filter((r) => keys.has(cardRevisionKey(r.cardId, r.revision)));
}

export function filtered(w: Workspace, setIds: string[], o: Options, now = Date.now()) {
  const reviewMap = new Map(
    w.reviews.map((r) => [r.cardId + ":" + r.revision, r]),
  );
  return w.sets
    .filter((s) => setIds.includes(s.id))
    .flatMap((s) => s.cards)
    .filter((c) => {
      if (!studyableCard(c)) return false;
      const r = reviewMap.get(c.id + ":" + c.revision);
      return (
        o.filter === "all" ||
        (o.filter === "starred" && c.starred) ||
        (o.filter === "missed" && !!r?.wrong) ||
        (o.filter === "unmastered" && (!r || r.streak < 3)) ||
        (o.filter === "due" && !!r && r.due <= now)
      );
    });
}
export function makeQuestion(
  c: Card,
  cards: Card[],
  o: Options,
  kind: Question["kind"],
): Question {
  const expected = answer(c, o);
  if (kind === "flash")
    return {
      id: id(),
      card: structuredClone(c),
      kind,
      expected,
      prompt: prompt(c, o),
      choices: [],
    };
  const same = cards.filter((x) => promptKey(x, o) === promptKey(c, o));
  const valid = [
    expected,
    ...same.map((x) => answer(x, o)),
    ...alternatives(c, o),
  ];
  const seen = new Set<string>();
  // Distractors come from cards of the same kind: labels for a label, answers for a card.
  const other = cards
    .filter((x) => !!x.hotspot === !!c.hotspot)
    .map((c) => answer(c, o))
    .filter((a) => {
      const n = normalize(a, o);
      if (valid.some((v) => normalize(v, o) === n) || seen.has(n)) return false;
      seen.add(n);
      return true;
    });
  if ((kind === "choice" || kind === "matching") && !other.length)
    kind = "typed";
  // Ambiguous duplicate prompts get a production question rather than an arbitrary distractor mapping.
  if (
    (kind === "boolean" || kind === "choice") &&
    cards.some(
      (x) =>
        x.id !== c.id &&
        promptKey(x, o) === promptKey(c, o) &&
        answer(x, o) !== expected,
    )
  )
    kind = "typed";
  const truth =
    kind === "boolean" ? !other.length || Math.random() > 0.5 : undefined;
  return {
    id: id(),
    card: structuredClone(c),
    accepted: [...new Set(valid)],
    kind,
    expected,
    prompt: prompt(c, o),
    choices: shuffled([
      expected,
      ...shuffled(other).slice(0, kind === "matching" ? cards.length : 3),
    ]),
    truth,
    statement:
      kind === "boolean" ? (truth ? expected : shuffled(other)[0]) : undefined,
  };
}
/** The source or note a card came from, when it names one. */
const sourceKey = (c: Card) => (c.sourceId ? "s:" + c.sourceId : c.noteId ? "n:" + c.noteId : undefined);
/** Reorders cards so two from the same source are not back to back when another card can go
 *  between them. Greedy and stable: each place takes the earliest remaining card whose source
 *  differs from the previous one, so due order holds wherever spacing allows. */
export function spreadBySource(cards: Card[]): Card[] {
  const rest = [...cards];
  const out: Card[] = [];
  while (rest.length) {
    const prev = out.length ? sourceKey(out[out.length - 1]) : undefined;
    let i = prev === undefined ? 0 : rest.findIndex((c) => sourceKey(c) !== prev);
    if (i < 0) i = 0;
    out.push(rest.splice(i, 1)[0]);
  }
  return out;
}
export function createSession(
  w: Workspace,
  setIds: string[],
  mode: Mode,
  o: Options,
  now = Date.now(),
): Session {
  let cards = filtered(w, setIds, o, now);
  if (o.shuffle || mode === "Test" || mode === "Match") cards = shuffled(cards);
  const reviewMap = new Map(
    w.reviews.map((r) => [r.cardId + ":" + r.revision, r]),
  );
  if (mode === "Learn")
    cards.sort(
      (a, b) =>
        (reviewMap.get(a.id + ":" + a.revision)?.due || 0) -
        (reviewMap.get(b.id + ":" + b.revision)?.due || 0),
    );
  const count =
    mode === "Match"
      ? Math.min(cards.length, 8)
      : mode === "Flashcards"
        ? cards.length
        : Math.min(cards.length, o.count);
  // Learn (and due review) spaces cards from one source apart; the chosen cards are unchanged.
  const picked = mode === "Learn" ? spreadBySource(cards.slice(0, count)) : cards.slice(0, count);
  const questions = picked
    .map((c, i) =>
      makeQuestion(
        c,
        cards,
        o,
        mode === "Flashcards"
          ? "flash"
          : mode === "Write" || mode === "Spell"
            ? "typed"
            : mode === "Learn"
              ? (["flash", "choice", "typed"] as const)[i % 3]
              : o.types[i % o.types.length] || "typed",
      ),
    );
  return {
    id: id(),
    setIds,
    title: w.sets
      .filter((s) => setIds.includes(s.id))
      .map((s) => s.title)
      .join(" + "),
    mode,
    questions,
    index: 0,
    flipped: false,
    responses: {},
    attempts: [],
    done: false,
    started: Date.now(),
    options: { ...o },
    matched: [],
    matchOrder:
      mode === "Match"
        ? shuffled(questions.flatMap((q) => [q.id + ":p", q.id + ":a"]))
        : [],
    retryIds: [],
    hint: 0,
  };
}
export function grade(q: Question, response: string, o: Options) {
  return q.kind === "boolean"
    ? response === String(q.truth)
    : (
        q.accepted || [
          answer(q.card, o),
          ...alternatives(q.card, o),
        ]
      ).some((a) => sameAnswer(a, response, o));
}
export function attempt(
  q: Question,
  response: string,
  o: Options,
  kind = q.kind,
  latency = 0,
): Attempt {
  return {
    id: id(),
    cardId: q.card.id,
    revision: q.card.revision,
    prompt:
      q.kind === "boolean"
        ? q.prompt + "\n\nProposed answer: " + q.statement
        : q.prompt,
    expected:
      q.kind === "boolean"
        ? String(q.truth) + " · Correct answer: " + q.expected
        : q.accepted?.join(" / ") || q.expected,
    response,
    correct: kind === "flash" ? null : grade(q, response, o),
    kind,
    time: Date.now(),
    latency,
    sourceId: q.card.sourceId,
  };
}
function reviewCount(a: Attempt) {
  if (a.correct === null) return a.response === "known" ? "known" : undefined;
  return a.override || a.correct ? "correct" : "wrong";
}
export function schedule(previous: Review | undefined, a: Attempt): Review {
  const r: Review = previous
    ? { ...previous }
    : {
        cardId: a.cardId,
        revision: a.revision,
        correct: 0,
        wrong: 0,
        known: 0,
        streak: 0,
        due: a.time,
        last: a.time,
        interval: 0,
      };
  r.last = a.time;
  const count = reviewCount(a);
  if (count) r[count]++;
  if (a.correct === null) {
    r.due = Math.max(r.due, a.time + 86400000);
    return r;
  }
  const correct = count === "correct";
  // A correct answer before the card is due is practice, not spaced retrieval:
  // count it, but keep the interval and due date (F10).
  if (correct && previous && a.time < previous.due) return r;
  if (correct) {
    r.streak++;
    r.interval =
      r.streak === 1 ? 1 : r.streak === 2 ? 3 : Math.min(180, r.interval * 2);
  } else {
    r.streak = 0;
    r.interval = 0;
  }
  r.due = a.time + (correct ? r.interval * 86400000 : 10 * 60000);
  return r;
}
export function applyAttempts(w: Workspace, as: Attempt[]) {
  // Only the rows of the cards that were answered change. A library that repeats one keeps both.
  const reviews = w.reviews.slice(), at = new Map(reviews.map((r, i) => [r.cardId + ":" + r.revision, i]));
  for (const a of as) {
    const key = a.cardId + ":" + a.revision, i = at.get(key);
    if (i === undefined) at.set(key, reviews.push(schedule(undefined, a)) - 1);
    else {
      // Only the latest answer can leave a memory. Any other answer drops the one that was there.
      const { beforeMiss: _, ...prior } = reviews[i];
      reviews[i] = schedule(prior, a);
      if (a.correct === false) reviews[i].beforeMiss = { id: a.id, ...earned(prior) };
    }
  }
  return { ...w, reviews };
}
const earned = ({ known, correct, wrong, streak, interval, due, last }: Omit<Review, "cardId" | "revision">) =>
  ({ known, correct, wrong, streak, interval, due, last });
const outcome = (a: Attempt) => (a.correct === null ? a.response === "known" ? "known" : "learning" : a.override || a.correct ? "right" : "wrong");
/**
 * Whether the saved review counts or dates an answer that isn't here, because a set's file leaves out sessions shared
 * with other sets. `rest` is what the counts keep once the answers that are here have been taken out.
 */
function hasUnseen(saved: Review, rest: Review, seen: Review | undefined) {
  return !!(rest.known || rest.correct || rest.wrong) || !seen ||
    seen.streak !== saved.streak || seen.interval !== saved.interval || seen.due !== saved.due || seen.last !== saved.last;
}
/**
 * The card's review when a correction changed only its latest answer, a miss: what grading it that way the first time
 * would have left. Undefined when anything else happened to the card since, so its earlier gap can't be trusted.
 */
function regraded(saved: Review, before: Attempt[], after: Attempt[]): Review | undefined {
  const { beforeMiss: memory, ...now } = saved;
  if (!memory || before.length !== after.length) return undefined;
  const { id: missed, ...had } = memory, was = before.filter((a) => a.id === missed), is = after.filter((a) => a.id === missed);
  if (was.length !== 1 || is.length !== 1 || was[0].correct !== false || is[0].correct !== false || was[0].time !== is[0].time) return undefined;
  if (before.some((a, i) => a.id !== after[i].id || a.time !== after[i].time || (a.id !== missed && outcome(a) !== outcome(after[i])))) return undefined;
  // An older version can leave a review behind its own answers. A memory taken from one is out of date.
  if (before.some((a) => a.id !== missed && a.time > had.last)) return undefined;
  // A file can hold anything. No schedule Lumen makes is due later than its interval, or a day, after its last answer.
  if (!Object.values(had).every((n) => Number.isFinite(n) && n >= 0) || had.interval > 180 || had.last > was[0].time || had.due > had.last + Math.max(1, had.interval) * 86400000) return undefined;
  const prior = { cardId: saved.cardId, revision: saved.revision, ...had };
  // The saved review has to be exactly what that answer made of it. Another answer or correction shows up here.
  const made = earned(schedule(prior, was[0])), found = earned(now);
  if ((Object.keys(made) as (keyof typeof made)[]).some((k) => made[k] !== found[k])) return undefined;
  return { ...schedule(prior, is[0]), beforeMiss: memory };
}
const reviewKey = (a: { cardId: string; revision: number }) =>
  a.cardId + ":" + a.revision;
// Replace one session and keep reviews consistent with its attempts.
// Appended attempts are applied on top of existing reviews; edited or removed
// attempts rebuild only the card revisions they touch, so reviews without a
// backing session (e.g. imported progress) survive.
export function withSession(w: Workspace, s: Session): Workspace {
  const previous = w.sessions.find((x) => x.id === s.id);
  const sessions = previous
    ? w.sessions.map((x) => (x.id === s.id ? s : x))
    : [...w.sessions, s];
  const before = previous?.attempts || [];
  if (before === s.attempts) return { ...w, sessions };
  if (before.every((a, i) => s.attempts[i] === a)) {
    const added = s.attempts.slice(before.length);
    // An answer put back by undo belongs before the answers given after it, not on top of them.
    const last = new Map(w.reviews.map((r) => [reviewKey(r), r.last]));
    const late = added.filter((a) => a.time < (last.get(reviewKey(a)) ?? a.time));
    if (!late.some((a) => w.sessions.some((x) => x.attempts.some((o) => o.time > a.time && reviewKey(o) === reviewKey(a)))))
      return applyAttempts({ ...w, sessions }, added);
  }
  const touched = new Set([...before, ...s.attempts].map(reviewKey));
  // A set export includes totals from mixed sessions but omits those sessions.
  // Subtract the old history once so replay only adds back the edited history.
  const carried = new Map<string, Review>();
  const reviews = w.reviews.filter((r) => {
    const key = reviewKey(r);
    if (!touched.has(key)) return true;
    carried.set(key, { ...r });
    return false;
  });
  for (const session of w.sessions) {
    for (const a of session.attempts) {
      const r = carried.get(reviewKey(a)), count = reviewCount(a);
      if (r && count) r[count] = Math.max(0, r[count] - 1);
    }
  }
  const attempts = sessions
    .flatMap((x) => x.attempts)
    .filter((a) => touched.has(reviewKey(a)))
    .sort((a, b) => a.time - b.time);
  // Known and Learning count differently but move the schedule the same way. When a correction
  // changes no answer's effect on time, the saved schedule already is the right one.
  const effects = (list: Attempt[]) => {
    const rows = new Map<string, string>();
    for (const a of list) {
      const key = reviewKey(a), effect = a.correct === null ? "card" : !!(a.override || a.correct);
      if (touched.has(key)) rows.set(key, `${rows.get(key) ?? ""}${a.time}:${effect};`);
    }
    return rows;
  };
  const byCard = (list: Attempt[]) => {
    const rows = new Map<string, Attempt[]>();
    for (const a of list) { const row = rows.get(reviewKey(a)); if (row) row.push(a); else rows.set(reviewKey(a), [a]); }
    return rows;
  };
  const old = w.sessions.flatMap((x) => x.attempts).filter((a) => touched.has(reviewKey(a))).sort((a, b) => a.time - b.time);
  const saved = new Map(w.reviews.map((r) => [reviewKey(r), r]));
  const answersBefore = byCard(old), answersAfter = byCard(attempts);
  const timedBefore = effects(old);
  const timedAfter = effects(attempts);
  const replayed = applyAttempts({ ...w, sessions, reviews: [] }, attempts);
  const seen = new Map(applyAttempts({ ...w, reviews: [] }, old).reviews.map((r) => [reviewKey(r), r]));
  for (const r of replayed.reviews) {
    const key = reviewKey(r), prior = carried.get(key), was = answersBefore.get(key) ?? [], is = answersAfter.get(key) ?? [];
    // Another card's correction in the same session leaves this one as it is.
    const same = prior && was.length === is.length && was.every((a, i) => a.id === is[i].id && a.time === is[i].time && outcome(a) === outcome(is[i]));
    const kept = prior && (same ? saved.get(key) : regraded(saved.get(key)!, was, is));
    if (kept) {
      carried.delete(key);
      reviews.push(kept);
      continue;
    }
    if (prior) {
      if (timedBefore.get(key) === timedAfter.get(key))
        Object.assign(r, { streak: prior.streak, interval: prior.interval, due: prior.due, last: prior.last });
      // Another miss that isn't here is still counted, and the card is waiting out a miss. That wait may be the other
      // miss's own. Shortening it would let an early retry count for a full day.
      else if (prior.wrong && !prior.streak && !prior.interval)
        Object.assign(r, { streak: 0, interval: 0, due: prior.due, last: prior.last });
      // An unseen answer can have come at any time, even after the corrected one. The correction still counts, but it can
      // only bring the card back sooner than the saved date, never later.
      else if (hasUnseen(saved.get(key)!, prior, seen.get(key)))
        Object.assign(r, { streak: Math.min(r.streak, prior.streak), interval: Math.min(r.interval, prior.interval), due: Math.min(r.due, prior.due), last: Math.max(r.last, prior.last) });
      r.known += prior.known;
      r.correct += prior.correct;
      r.wrong += prior.wrong;
      carried.delete(reviewKey(r));
    }
    reviews.push(r);
  }
  // Removing the last local attempt can still leave imported credit.
  // So can an answer this file leaves out, even one that counts for nothing, such as Learning.
  for (const [key, r] of carried)
    if (r.known || r.correct || r.wrong || r.last > (answersBefore.get(key)?.at(-1)?.time ?? -Infinity)) reviews.push(r);
  return { ...w, sessions, reviews };
}
export function numeric(input: string, expected: string, tolerance = 0) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(input.trim()))
    return false;
  const a = Number(input),
    b = Number(expected);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  // Allow floating-point boundary rounding, while zero tolerance stays exact.
  const epsilon =
    tolerance > 0
      ? 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))
      : 0;
  return Math.abs(a - b) <= tolerance + epsilon;
}
// Value-equivalent pairs are allowed only when every remaining tile still has a possible pairing.
const tileOf = (s: Session, tile: string) => s.questions.find((q) => q.id === tile.slice(0, -2));
/** One try at a pair. What is recorded is the answer tile that was picked. */
export function matchAttempt(s: Session, first: string, second: string, latency: number): Attempt {
  const [p, a] = first.endsWith(":p") ? [first, second] : [second, first];
  return { ...attempt(tileOf(s, p)!, tileOf(s, a)!.expected, s.options, "matching", latency), correct: matchAllowed(s, p, a) };
}
// A pair fits when some card asks just this and is answered by just that, pictures included.
const asks = (s: Session, tile: string) => promptKey(tileOf(s, tile)!.card, s.options);
const says = (s: Session, tile: string) => JSON.stringify([tileOf(s, tile)!.expected, answerImage(tileOf(s, tile)!.card, s.options) || ""]);
const pairsOf = (s: Session) => new Set(s.questions.map((q) => asks(s, q.id + ":p") + says(s, q.id + ":a")));
/** A game begun before pictures counted can hold a pair that doesn't fit. It comes apart, so the rest can still be finished. */
export function matchedNow(s: Session): Session {
  if (s.done || !s.matched.length) return s;
  const pairs = pairsOf(s), kept: string[] = [];
  for (let i = 0; i + 1 < s.matched.length; i += 2) {
    const two = s.matched.slice(i, i + 2), p = two.find((x) => x.endsWith(":p")), a = two.find((x) => x.endsWith(":a"));
    if (!p || !a || !tileOf(s, p) || !tileOf(s, a) || pairs.has(asks(s, p) + says(s, a))) kept.push(...two);
  }
  return kept.length === s.matched.length ? s : { ...s, matched: kept };
}
export function matchAllowed(s: Session, left: string, right: string) {
  if (left.endsWith(":p") === right.endsWith(":p")) return false;
  const p = left.endsWith(":p") ? left : right,
    a = left.endsWith(":a") ? left : right;
  if (p === a) return false;
  const ps = s.questions.find((q) => q.id === p.slice(0, -2)),
    as = s.questions.find((q) => q.id === a.slice(0, -2));
  const pairs = pairsOf(s);
  if (!ps || !as || !pairs.has(asks(s, p) + says(s, a))) return false;
  const remains = s.matchOrder.filter(
    (x) => !s.matched.includes(x) && x !== p && x !== a,
  );
  const pts = remains.filter((x) => x.endsWith(":p")),
    ats = remains.filter((x) => x.endsWith(":a"));
  const used = new Set<string>();
  const valid = (p: string, a: string) => pairs.has(asks(s, p) + says(s, a));
  function solve(i: number): boolean {
    if (i === pts.length) return true;
    for (const a of ats)
      if (!used.has(a) && valid(pts[i], a)) {
        used.add(a);
        if (solve(i + 1)) return true;
        used.delete(a);
      }
    return false;
  }
  return solve(0);
}

// Program output compares line by line: CRLF and trailing whitespace on
// each line or at the end are ignored, indentation inside the output is kept.
export const codeOutput = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
export function gradeActivity(activity: Activity, response: string) {
  const correct =
    activity.kind === "argument"
      ? null
      : activity.kind === "number"
        ? numeric(response, activity.answer, activity.tolerance)
        : codeOutput(response) === codeOutput(activity.answer);
  const feedback =
    correct === null
      ? "Pending learner review. " + (activity.rubric || activity.explanation)
      : correct
        ? "Correct. " + activity.explanation
        : "Reconsider your process. " + activity.hint;
  return { correct, feedback };
}

export function scheduleObjective(
  history: import("./model").Evidence[],
  objectiveId: string,
  correct: boolean | null,
  time = Date.now(),
) {
  if (correct === null) return {};
  const previous = [...history]
    .reverse()
    .find((e) => e.objectiveId === objectiveId && e.reviewDue !== undefined);
  const review = schedule(
    previous
      ? {
          cardId: objectiveId,
          revision: 1,
          correct: 0,
          wrong: 0,
          known: 0,
          streak: previous.reviewStreak || 0,
          interval: previous.reviewInterval || 0,
          due: previous.reviewDue!,
          last: previous.time,
        }
      : undefined,
    {
      id: id(),
      cardId: objectiveId,
      revision: 1,
      prompt: "",
      expected: "",
      response: "",
      correct,
      kind: "activity",
      time,
      latency: 0,
    },
  );
  return {
    reviewDue: review.due,
    reviewInterval: review.interval,
    reviewStreak: review.streak,
  };
}
export function objectiveReview(
  history: import("./model").Evidence[],
  objectiveId: string,
) {
  return [...history]
    .reverse()
    .find((e) => e.objectiveId === objectiveId && e.reviewDue !== undefined);
}

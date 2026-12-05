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
export const normalize = (
  value: string,
  o: Pick<Options, "strict" | "punctuation">,
) => {
  if (o.strict) return value;
  let text = value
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
// Two diagram labels on one image share their (often empty) prompt text but not their marker.
const promptKey = (c: Card, o: Options) =>
  prompt(c, o) + (c.hotspot ? `@${c.definitionImage}:${c.hotspot.x}:${c.hotspot.y}` : "");
export const accepted = (c: Card, input: string, o: Options) =>
  [answer(c, o), ...alternatives(c, o)].some(
    (a) => normalize(a, o) === normalize(input, o),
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
      ).some((a) => normalize(a, o) === normalize(response, o));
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
  if (a.correct === null) {
    r.known += a.response === "known" ? 1 : 0;
    r.due = Math.max(r.due, a.time + 86400000);
    return r;
  }
  const correct = a.override || a.correct;
  // A correct answer before the card is due is practice, not spaced retrieval:
  // count it, but keep the interval and due date (F10).
  if (correct && previous && a.time < previous.due) {
    r.correct++;
    return r;
  }
  if (correct) {
    r.correct++;
    r.streak++;
    r.interval =
      r.streak === 1 ? 1 : r.streak === 2 ? 3 : Math.min(180, r.interval * 2);
  } else {
    r.wrong++;
    r.streak = 0;
    r.interval = 0;
  }
  r.due = a.time + (correct ? r.interval * 86400000 : 10 * 60000);
  return r;
}
export function applyAttempts(w: Workspace, as: Attempt[]) {
  const map = new Map(w.reviews.map((r) => [r.cardId + ":" + r.revision, r]));
  for (const a of as) {
    const key = a.cardId + ":" + a.revision;
    map.set(key, schedule(map.get(key), a));
  }
  return { ...w, reviews: [...map.values()] };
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
  if (before.every((a, i) => s.attempts[i] === a))
    return applyAttempts({ ...w, sessions }, s.attempts.slice(before.length));
  const touched = new Set([...before, ...s.attempts].map(reviewKey));
  const attempts = sessions
    .flatMap((x) => x.attempts)
    .filter((a) => touched.has(reviewKey(a)))
    .sort((a, b) => a.time - b.time);
  return applyAttempts(
    {
      ...w,
      sessions,
      reviews: w.reviews.filter((r) => !touched.has(reviewKey(r))),
    },
    attempts,
  );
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
      ? 4 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b))
      : 0;
  return Math.abs(a - b) <= tolerance + epsilon;
}
// Value-equivalent pairs are allowed only when every remaining tile still has a possible pairing.
const promptKeyOf = (q: Question) =>
  q.prompt + (q.card.hotspot ? `@${q.card.definitionImage}:${q.card.hotspot.x}:${q.card.hotspot.y}` : "");
export function matchAllowed(s: Session, left: string, right: string) {
  if (left.endsWith(":p") === right.endsWith(":p")) return false;
  const p = left.endsWith(":p") ? left : right,
    a = left.endsWith(":a") ? left : right;
  if (p === a) return false;
  const ps = s.questions.find((q) => q.id === p.slice(0, -2)),
    as = s.questions.find((q) => q.id === a.slice(0, -2));
  if (
    !ps ||
    !as ||
    !s.questions.some(
      // Diagram labels share prompt text, so their marker is part of the prompt.
      (q) => promptKeyOf(q) === promptKeyOf(ps) && q.expected === as.expected,
    )
  )
    return false;
  const remains = s.matchOrder.filter(
    (x) => !s.matched.includes(x) && x !== p && x !== a,
  );
  const pts = remains.filter((x) => x.endsWith(":p")),
    ats = remains.filter((x) => x.endsWith(":a"));
  const used = new Set<string>();
  const valid = (p: string, a: string) =>
    s.questions.some(
      (q) =>
        q.prompt === s.questions.find((q) => q.id === p.slice(0, -2))!.prompt &&
        q.expected ===
          s.questions.find((q) => q.id === a.slice(0, -2))!.expected,
    );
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

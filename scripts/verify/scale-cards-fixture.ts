// SP1 synthetic card-heavy fixture. Unlike scale-fixture.ts (questions only), this builds a
// workspace with card sets, review history, courses, exam profiles and study guides, so Today's
// planner and Progress have real work at scale. Synthetic data only; nothing here is learner data.
//
// Per tier N cards: 4 courses, 20 sets (N/20 cards each, 5 per course), one Review per card, 3 to 6
// checked card attempts per card spread over the last 120 days (grouped into one saved session per
// set and day), N/5 questions in 8 collections (filed under the courses; 60% tried, 1 to 3 attempts
// each), 5 exam profiles dated 3, 7, 14, 30 and 45 days ahead, and 10 study guides with attempts.
// Dates are relative to the moment this runs, so build the fixture the same day you measure.
//
// Needs the EMT synthetic backup that `npm run proof` writes (question templates only; pass its
// path) and studio/examples/number-theory-review.sheet.json. Run:
//   npx esbuild scripts/verify/scale-cards-fixture.ts --bundle --platform=node --format=esm --outfile=work/scale-cards.mjs
//   node work/scale-cards.mjs 5000 <emt-synthetic.lumen.zip> [outdir]
// Writes <outdir or work>/cards-<N>.lumen.zip and prints a one-line summary.
import { readFileSync, writeFileSync } from "node:fs";
import { readBackup, exportBackup } from "../../src/backup";
import { blank, defaults, type Attempt, type Card, type Review, type Session, type SetData, type Workspace } from "../../src/model";
import { importGuide, itemView, policyFor, progressFor, recordAttempt, currentRevision } from "../../src/guide";
import { newExamProfile, UNKNOWN, type ExamProfile } from "../../src/exam-profile";
import { gradeChoice, type AssessmentRun, type ChoiceAttempt, type ChoiceItem, type QuestionCollection } from "../../src/assessment";

const N = Number(process.argv[2] || 5000);
const emtPath = process.argv[3] || "work/emt-proof/emt-synthetic.lumen.zip";
const outDir = process.argv[4] || "work";
const DAY = 86_400_000;
const HISTORY_DAYS = 120;
const now = Date.now();

let seed = 20261205;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T,>(xs: T[]) => xs[int(0, xs.length - 1)];
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const ymd = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const COURSES = 4, SETS = 20;
const w: Workspace = blank();
w.courses = Array.from({ length: COURSES }, (_, i) => ({
  id: `sc-course-${i + 1}`, title: `SYN ${1000 + i * 100} · Synthetic course ${i + 1}`, subject: "synthetic", description: "",
  objectives: [], studySetIds: [], questionCollectionIds: [],
}));

// ---- sets, cards, reviews, attempts ----
const perSet = Math.floor(N / SETS);
const sets: SetData[] = [], reviews: Review[] = [];
const attemptsBySetDay = new Map<string, Attempt[]>(); // `${setIdx}:${dayIdx}`
let attemptTotal = 0;
for (let s = 0; s < SETS; s++) {
  const course = w.courses[s % COURSES];
  const cards: Card[] = [];
  for (let c = 0; c < perSet; c++) {
    const cid = `sc-s${s}-c${c}`;
    cards.push({
      id: cid, revision: 1, term: `Synthetic term ${s}-${c}`, definition: `Synthetic definition ${s}-${c}`,
      alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "original demo",
    });
    // Review history: 3 to 6 checked attempts on distinct days, oldest first.
    const n = int(3, 6);
    const days = new Set<number>();
    while (days.size < n) days.add(int(0, HISTORY_DAYS - 1));
    const ordered = [...days].sort((a, b) => b - a); // days ago, oldest first
    const leech = rnd() < 0.03;
    let wrong = 0, streak = 0, last = 0;
    ordered.forEach((ago, i) => {
      const time = midnight(now) - ago * DAY + int(8, 21) * 3_600_000 + int(0, 59) * 60_000;
      const correct = leech ? rnd() < 0.2 : rnd() < 0.78;
      wrong += correct ? 0 : 1; streak = correct ? streak + 1 : 0; last = Math.min(time, now - 60_000);
      const a: Attempt = {
        id: `sc-a${attemptTotal++}`, cardId: cid, revision: 1, prompt: `Synthetic term ${s}-${c}`,
        expected: `Synthetic definition ${s}-${c}`, response: correct ? `Synthetic definition ${s}-${c}` : "synthetic wrong",
        correct, kind: i ? "typed" : "choice", time, latency: 0,
      };
      const key = `${s}:${ago}`;
      (attemptsBySetDay.get(key) ?? attemptsBySetDay.set(key, []).get(key)!).push(a);
    });
    if (leech) { wrong = Math.max(wrong, 4); streak = Math.min(streak, 2); }
    // Due: 12% due now or overdue, 25% inside the next 7 days, the rest 8 to 60 days out.
    const r = rnd();
    const due = r < 0.12 ? now - int(0, 5) * DAY - int(1, 600) * 60_000
      : r < 0.37 ? now + int(1, 7 * 24 - 1) * 3_600_000
      : now + int(8, 60) * DAY;
    reviews.push({ cardId: cid, revision: 1, correct: n - wrong, wrong, known: 0, streak, due, last, interval: pick([1, 2, 4, 7, 14, 30, 60]) });
  }
  const set: SetData = { id: `sc-set-${s}`, title: `Synthetic set ${s + 1}`, description: "", cards, favorite: false, archived: false, updated: now - s * 1000 };
  sets.push(set);
  course.studySetIds!.push(set.id);
}
w.sets = sets;
w.reviews = reviews;
const sessions: Session[] = [];
for (const [key, attempts] of attemptsBySetDay) {
  const [s, ago] = key.split(":").map(Number);
  attempts.sort((a, b) => a.time - b.time);
  sessions.push({
    id: `sc-session-${key.replace(":", "-")}`, setIds: [`sc-set-${s}`], title: `Synthetic set ${s + 1}`, mode: "Learn", questions: [],
    index: 0, flipped: false, responses: {}, attempts, done: true, started: attempts[0].time, ended: attempts[attempts.length - 1].time,
    options: { ...defaults }, matched: [], matchOrder: [], retryIds: [], hint: 0,
  });
}
sessions.sort((a, b) => a.started - b.started);
w.sessions = sessions;

// ---- questions: EMT bank as templates, N/5 items in 8 collections, filed under the courses ----
const bank = await readBackup(new Blob([readFileSync(emtPath)]));
const templates: ChoiceItem[] = (bank.workspace.questionCollections || []).flatMap((c) => c.items).filter((q) => q.format === "single-choice");
const QN = Math.floor(N / 5), COLS = 8;
const cols: QuestionCollection[] = Array.from({ length: COLS }, (_, i) => ({ id: `sc-col-${i}`, title: `Synthetic questions ${i + 1}`, items: [], updated: now }));
const qAttempts: ChoiceAttempt[] = [];
// Saved attempts must belong to a saved run (validateAssessmentWorkspace), so group them into
// submitted practice runs of up to 25 questions per collection and day.
const runBuckets = new Map<string, { col: QuestionCollection; ago: number; entries: { item: ChoiceItem; response: string[] }[] }>();
for (let q = 0; q < QN; q++) {
  const t = templates[q % templates.length];
  const col = cols[q % COLS];
  const item: ChoiceItem = { ...structuredClone(t), id: `sc-q${q}` };
  col.items.push(item);
  if (rnd() < 0.6) {
    const k = int(1, 3);
    const days = new Set<number>();
    while (days.size < k) days.add(int(0, HISTORY_DAYS - 1));
    [...days].sort((a, b) => b - a).forEach((d, i) => {
      const want = i === k - 1 ? rnd() < 0.65 : rnd() < 0.5; // about a third of tried questions end on a miss
      const wrong = item.options.find((o) => !item.key.includes(o.id));
      const response = want || !wrong ? item.key : [wrong.id];
      const key = `${col.id}:${d}`;
      const bucket = runBuckets.get(key) ?? runBuckets.set(key, { col, ago: d, entries: [] }).get(key)!;
      bucket.entries.push({ item, response });
    });
  }
}
const runs: AssessmentRun[] = [];
for (const { col, ago, entries } of runBuckets.values()) {
  for (let i = 0; i < entries.length; i += 25) {
    const chunk = entries.slice(i, i + 25);
    const started = midnight(now) - ago * DAY + 9 * 3_600_000 + (i / 25) * 1_800_000;
    const run: AssessmentRun = {
      id: `sc-run-${runs.length}`, collectionId: col.id, title: `${col.title} practice`, mode: "practice", items: chunk.map((e) => e.item),
      responses: {}, events: [], started, submitted: started + 600_000, attemptIds: [],
    };
    let score = 0;
    chunk.forEach((e, j) => {
      const correct = gradeChoice(e.item, e.response);
      const aid = `sc-qa${qAttempts.length}`;
      run.responses[e.item.id] = e.response; run.attemptIds.push(aid); if (correct) score++;
      qAttempts.push({ id: aid, runId: run.id, collectionId: col.id, snapshot: e.item, response: e.response, correct, time: started + (j + 1) * 20_000, assistance: "none", eventIds: [] });
    });
    run.score = score; run.denominator = chunk.length;
    runs.push(run);
  }
}
w.assessmentRuns = runs;
w.questionCollections = cols;
w.questionAttempts = qAttempts;
cols.forEach((c, i) => w.courses[i % COURSES].questionCollectionIds!.push(c.id));

// ---- exam profiles: 5, dated ahead; four tied to a course, one to none ----
const profiles: ExamProfile[] = [];
[3, 7, 14, 30, 45].forEach((ahead, i) => {
  const p = newExamProfile(`Synthetic exam ${i + 1}`, i < COURSES ? w.courses[i].id : undefined, now, `sc-exam-${i + 1}`);
  p.window = { value: { start: ymd(midnight(now) + ahead * DAY) }, from: "synthetic fixture" };
  p.durationMinutes = { value: 90, from: "synthetic fixture" };
  p.aids = UNKNOWN;
  p.parts = [
    { id: "part-1", label: "Part 1", format: { value: "single-choice", from: "synthetic fixture" }, count: { value: 40, from: "synthetic fixture" }, points: { value: 40, from: "synthetic fixture" } },
    { id: "part-2", label: "Part 2", format: UNKNOWN, count: UNKNOWN, points: { value: 20, from: "synthetic fixture" } },
  ];
  profiles.push(p);
});
w.examProfiles = profiles;

// ---- 10 study guides (the example sheet under new ids), 3 to 4 checked attempts per item ----
const sheet0 = JSON.parse(readFileSync("studio/examples/number-theory-review.sheet.json", "utf8"));
let wg: Workspace = w;
for (let g = 0; g < 10; g++) {
  const sheet = { ...structuredClone(sheet0), id: `sc-guide-${g}`, title: `Synthetic guide ${g + 1}` };
  wg = importGuide(wg, sheet, { now: now - 130 * DAY, courseId: wg.courses[g % COURSES].id }).workspace;
  const guide = wg.guides![g];
  const rev = currentRevision(guide);
  const lastDay = g < 7 ? int(2, 20) : 0; // seven guides last practiced days ago (Today retry rows), three today
  for (const q of rev.sheet.questions) {
    const k = int(3, 4);
    for (let i = 0; i < k; i++) {
      const view = itemView(guide, rev.id, q, policyFor(wg, guide), progressFor(wg, guide));
      if (view.collected) break; // the example sheet marks some items as collected work
      const ago = i === k - 1 ? lastDay : lastDay + (k - 1 - i) * int(3, 15);
      wg = recordAttempt(wg, guide, rev.id, view, {
        part: "check", response: ["0"], correct: i === k - 1 ? rnd() < 0.55 : rnd() < 0.5, mark: "computed-key",
        now: midnight(now) - ago * DAY + (lastDay === 0 ? 3_600_000 : 10 * 3_600_000),
      });
    }
  }
}
const out = await exportBackup(wg, async () => undefined);
const path = `${outDir}/cards-${N}.lumen.zip`;
writeFileSync(path, Buffer.from(await out.blob.arrayBuffer()));
console.log(path, "cards", N, "sets", wg.sets.length, "courses", wg.courses.length, "reviews", wg.reviews.length, "sessions", wg.sessions.length,
  "attempts", attemptTotal, "runs", runs.length, "questions", QN, "questionAttempts", qAttempts.length, "profiles", profiles.length, "guides", wg.guides!.length,
  "guideAttempts", wg.guideAttempts!.length, "bytes", out.blob.size);

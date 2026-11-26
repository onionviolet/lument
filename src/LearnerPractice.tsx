import ReviewedTopics from "./ReviewedTopics";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Workspace } from "./model";
import { CHOICE_FORMATS, type ChoiceFormat } from "./assessment";
import { FORMAT_LABEL, type Built, type Placed } from "./emt";
import { alphabeticalCourses } from "./course-workspace";
import {
  buildLearnerPractice,
  matchingPractice,
  practiceProgress,
  type PracticeSelection,
} from "./quiz-practice";
const setupKey = "lumen.question-builder.v1";
type PracticeSetup = { selection: PracticeSelection; count: number; mode: "practice" | "test"; minutes: number };
function readSetup(): PracticeSetup {
  const fallback: PracticeSetup = { selection: { history: "any" }, count: 10, mode: "practice", minutes: 0 };
  try {
    const prior = JSON.parse(sessionStorage.getItem(setupKey) || "null") as PracticeSetup | null;
    if (!prior?.selection) return fallback;
    const { courseId, collectionId, history, query, format, starred, shuffle } = prior.selection;
    return {
      selection: { courseId: typeof courseId === "string" ? courseId : undefined,
        collectionId: typeof collectionId === "string" && collectionId ? collectionId : undefined,
        history: history && ["any", "new", "seen", "missed", "correct"].includes(history) ? history : "any",
        query: typeof query === "string" ? query : undefined, format: format && CHOICE_FORMATS.includes(format) ? format : undefined, starred: starred === true,
        shuffle: shuffle !== false },
      count: Number.isInteger(prior.count) && prior.count >= 1 && prior.count <= 100 ? prior.count : fallback.count,
      mode: prior.mode === "test" ? "test" : "practice",
      minutes: Number.isFinite(prior.minutes) && prior.minutes >= 0 && prior.minutes <= 180 ? prior.minutes : 0,
    };
  } catch { return fallback; }
}

export default function LearnerPractice({
  w,
  blocked,
  launch,
}: {
  w: Workspace;
  blocked: boolean;
  launch: (
    title: string,
    built: Built,
    mode: "practice" | "test",
    minutes: number,
    courseId?: string,
  ) => void;
}) {
  const [initial] = useState(readSetup);
  const preview = useRef<HTMLParagraphElement>(null);
  const questionQuery = useRef<HTMLInputElement>(null);
  const recoveryHelpId = useId();
  const [selection, setSelection] = useState(initial.selection);
  const [count, setCount] = useState(initial.count);
  const [mode, setMode] = useState(initial.mode);
  const [minutes, setMinutes] = useState(initial.minutes);
  useEffect(() => {
    try { sessionStorage.setItem(setupKey, JSON.stringify({ selection, count, mode, minutes })); }
    catch { /* The builder still works when tab storage is unavailable. */ }
  }, [selection, count, mode, minutes]);
  const library = useMemo(() => {
    const available = matchingPractice(w, { courseId: selection.courseId });
    const collections = new Map<string, Placed[]>();
    for (const item of available) {
      let group = collections.get(item.collectionId);
      if (!group) { group = []; collections.set(item.collectionId, group); }
      group.push(item);
    }
    const rows = [...collections.entries()].map(([key, items]) => ({
      key, label: items[0].collection, ...practiceProgress(w, items),
    })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    return { available, rows, total: practiceProgress(w, available) };
  }, [w, selection.courseId]);
  const { rows } = library;
  const validCount = Number.isInteger(count) && count >= 1 && count <= 100;
  const validMinutes = mode !== "test" || (Number.isFinite(minutes) && minutes >= 0 && minutes <= 180);
  const { matches, formatCounts, formatTotal } = useMemo(() => {
    const candidates = matchingPractice(w, { ...selection, courseId: undefined, format: undefined }, library.available);
    const formatCounts = new Map<ChoiceFormat, number>();
    for (const { q } of candidates) formatCounts.set(q.format, (formatCounts.get(q.format) ?? 0) + 1);
    return { matches: selection.format ? candidates.filter(p => p.q.format === selection.format) : candidates,
      formatCounts, formatTotal: candidates.length };
  }, [w, selection, library]);
  const progress = selection.collectionId
    ? rows.find(row => row.key === selection.collectionId) ?? practiceProgress(w, [])
    : library.total;
  const course = w.courses.find(c => c.id === selection.courseId);
  const update = (patch: Partial<PracticeSelection>) =>
    setSelection((old) => ({ ...old, ...patch }));
  const narrowing = !!(selection.collectionId || selection.query?.trim() || selection.format || selection.starred || (selection.history && selection.history !== "any"));
  const emptyCourse = !!selection.courseId && (!course || !library.available.length);
  function resetQuestionFilters(allCourses = false) {
    setSelection(old => ({ courseId: allCourses ? undefined : old.courseId, history: "any", shuffle: old.shuffle }));
    requestAnimationFrame(() => preview.current?.focus());
  }
  return (
    <section className="panel" aria-label="Build a practice session">
      <h2>Choose questions and start</h2>
      <p>
        Practice any subject here. Explanations follow each checked answer in
        practice; tests keep them until submission.
      </p>
      <div className="quiz-form">
        {(w.courses.length > 0 || selection.courseId) && <label>Course
          <select aria-label="Practice course" value={selection.courseId || ""}
            onChange={e => update({ courseId: e.target.value || undefined, collectionId: undefined })}>
            <option value="">All courses and unlinked material</option>
            {selection.courseId && !course && <option value={selection.courseId} disabled>Saved course unavailable</option>}
            {alphabeticalCourses(w.courses).map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>}
        <label>
          Topic or collection
          <select
            aria-label="Practice collection"
            value={selection.collectionId || ""}
            onChange={(e) =>
              update({ collectionId: e.target.value || undefined })
            }
          >
            <option value="">All reviewed material</option>
            {selection.collectionId && !rows.some(r => r.key === selection.collectionId) &&
              <option value={selection.collectionId} disabled>No available questions in the saved collection</option>}
            {rows.map((row) => (
              <option key={row.key} value={row.key}>
                {row.label} · {row.tried}/{row.items} tried · {row.latestAccuracy === null ? "No current answers" : `Latest: ${row.latestCorrect}/${row.tried} correct (${Math.round(row.latestAccuracy)}%)`}
              </option>
            ))}
          </select>
        </label>
        <ReviewedTopics key={selection.courseId || "all"} rows={rows} selected={selection.collectionId} choose={collectionId => {
          update({ collectionId });
          requestAnimationFrame(() => preview.current?.focus());
        }} />
        <label>
          Find questions
          <input
            type="search"
            ref={questionQuery}
            value={selection.query || ""}
            placeholder="Search questions, topics or sources"
            onChange={(e) => update({ query: e.target.value })}
          />
        </label>
        <label>
          Question format
          <select
            value={selection.format || ""}
            onChange={(e) =>
              update({
                format: (e.target.value || undefined) as
                  ChoiceFormat | undefined,
              })
            }
          >
            <option value="">All formats ({formatTotal})</option>
            {CHOICE_FORMATS.map((format) => (
              <option key={format} value={format} disabled={!formatCounts.has(format) && selection.format !== format}>
                {FORMAT_LABEL[format]} ({formatCounts.get(format) ?? 0})
              </option>
            ))}
          </select>
        </label>
        <label>
          Practice history
          <select
            aria-label="Practice history"
            value={selection.history}
            onChange={(e) =>
              update({
                history: e.target.value as PracticeSelection["history"],
              })
            }
          >
            <option value="any">All questions ({progress.items})</option>
            <option value="new">Not tried yet ({progress.items - progress.tried})</option>
            <option value="seen">Tried before ({progress.tried})</option>
            <option value="missed">Missed last time ({progress.missed})</option>
            <option value="correct">Correct last time ({progress.latestCorrect})</option>
          </select>
        </label>
        <label>
          Questions in session
          <input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <label>
          Feedback
          <select
            aria-label="Session feedback"
            value={mode}
            onChange={(e) => setMode(e.target.value as "practice" | "test")}
          >
            <option value="practice">After each answer (practice)</option>
            <option value="test">After submission (test)</option>
          </select>
        </label>
        {mode === "test" && (
          <label>
            Time limit (minutes, 0 for untimed)
            <input
              type="number"
              min={0}
              max={180}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            />
          </label>
        )}
      </div>
      <section aria-label="Selected topic progress">
        <h3>
          {rows.find((row) => row.key === selection.collectionId)?.label ||
            course?.title || "All reviewed material"}
        </h3>
        <p>
          {progress.tried}/{progress.items} questions tried · {progress.correct}
          /{progress.attempts} attempts correct · {progress.missed} missed last
          time.
        </p>
        <p role="status" aria-label="Latest-answer accuracy">
          {progress.latestAccuracy === null ? "No current questions tried yet." : `${progress.latestCorrect}/${progress.tried} tried questions correct on the latest answer (${Math.round(progress.latestAccuracy)}%).`}
        </p>
        <p className="muted small">
          Counts cover current reviewed questions in this topic, before search
          and format filters. A correct retry removes a question from missed
          last time. Latest-answer accuracy counts each tried current question once. These counts are practice history, not mastery.
        </p>
        <div className="row wrap">
          <button
            aria-pressed={selection.history === "new"}
            disabled={progress.tried === progress.items}
            onClick={() =>
              update({
                history: "new",
                query: undefined,
                format: undefined,
                starred: false,
              })
            }
          >
            Choose untried ({progress.items - progress.tried})
          </button>
          <button
            aria-pressed={selection.history === "missed"}
            disabled={!progress.missed}
            onClick={() =>
              update({
                history: "missed",
                query: undefined,
                format: undefined,
                starred: false,
              })
            }
          >
            Choose missed ({progress.missed})
          </button>
          {narrowing && matches.length > 0 && <button onClick={() => resetQuestionFilters()}>Clear question filters</button>}
        </div>
      </section>
      <label className="check">
        <input
          type="checkbox"
          checked={!!selection.starred}
          onChange={(e) => update({ starred: e.target.checked })}
        />
        Starred questions only
      </label>
      <label className="check">
        <input type="checkbox" checked={selection.shuffle !== false} onChange={e => update({ shuffle: e.target.checked })} />
        Shuffle questions before selecting the session
      </label>
      {selection.shuffle === false && <p className="muted small">Questions follow their saved collection order. Selected questions from a shared case stay together.</p>}
      <p role="status" aria-label="Session question preview" tabIndex={-1} ref={preview}>
        {matches.length} matching reviewed question
        {matches.length === 1 ? "" : "s"}
        {!matches.length ? "" :
          validCount && ` · ${Math.min(count, matches.length)} in this session`}
        .
      </p>
      {!matches.length && (narrowing || emptyCourse) && <section aria-label="Recover question selection" className="quiz-filter-recovery">
        {narrowing && !emptyCourse && <>
          <p id={recoveryHelpId} className="muted small">{course ? `Show all reviewed questions in ${course.title}.` : "Show all reviewed questions in your library."}</p>
          <button type="button" aria-describedby={recoveryHelpId} onClick={() => resetQuestionFilters()}>Reset question filters</button>
        </>}
        {emptyCourse && <>
          <p className="muted small">{course ? "No reviewed questions are available in this course." : "This saved course is unavailable."}</p>
          <button type="button" onClick={() => resetQuestionFilters(true)}>Use all courses</button>
        </>}
      </section>}
      {!matches.length && !narrowing && !emptyCourse && <p className="muted small">No reviewed questions are available yet. Create or review questions from your material.</p>}
      {!validCount && (
        <p role="alert">Choose a whole number from 1 to 100 questions.</p>
      )}
      {!validMinutes && <p role="alert">Choose a time limit from 0 to 180 minutes.</p>}
      {blocked && <p>Finish the open test before starting another session.</p>}
      {selection.collectionId && <button type="button" onClick={() => questionQuery.current?.focus()}>Refine this topic</button>}{" "}
      <button
        className="primary"
        disabled={
          !validCount ||
          blocked ||
          !matches.length ||
          !validMinutes
        }
        onClick={() => {
          const title =
            w.questionCollections?.find((c) => c.id === selection.collectionId)
              ?.title || course?.title || "Mixed topic practice";
          launch(
            title,
            buildLearnerPractice(w, selection, count),
            mode,
            mode === "test" ? minutes : 0,
            course?.id,
          );
        }}
      >
        {mode === "practice" ? "Start practice" : "Start test"}
      </button>
    </section>
  );
}

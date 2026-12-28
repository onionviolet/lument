import { ArrowRight, GraduationCap, Layers, LayoutGrid, ListChecks, NotebookPen, NotebookText } from "lucide-react";
import { useMemo, useState } from "react";
import type { Workspace, Attempt, Review, Card, Page, Session } from "./model";
import type { StudyGuide } from "./guide";
import { Rich, date } from "./ui";
import { useClock } from "./useCountdown";
import { questionActivity } from "./question-activity";
import { dueForecast } from "./due-forecast";
import { leechCards, LEECH_MISSES } from "./leech-cards";
import { guideRows } from "./guide-progress";
import { MATURE_DAYS, retentionTable, type RetentionCell } from "./retention";
import type { OpenSource } from "./reading-intake";
import { DONE_DAYS, weekLine, workDone, type DoneTarget } from "./work-done";
import "./ActivityPage.css";

type QuizPeriod = 7 | 30 | "all";
const periodKey = "lumen.quiz-activity.period.v1";
function savedPeriod(): QuizPeriod {
  try {
    const value = sessionStorage.getItem(periodKey);
    return value === "30" ? 30 : value === "all" ? "all" : 7;
  } catch { return 7; }
}
const doneIcon = { cards: Layers, quiz: ListChecks, guide: NotebookText, notes: NotebookPen, board: LayoutGrid, course: GraduationCap };
const DAYS_SHOWN = 4;
export default function ActivityPage({
  w,
  allAttempts,
  checked,
  correct,
  known,
  due,
  reviews,
  activeCards,
  resumeStudy,
  go,
  review,
  openQuizResult,
  openCard,
  openSource,
  openGuide,
  openDone,
}: {
  w: Workspace;
  allAttempts: Attempt[];
  checked: Attempt[];
  correct: number;
  known: number;
  due: Review[];
  reviews: Review[];
  activeCards: Card[];
  resumeStudy: (s: Session) => void;
  go: (p: Page) => void;
  review?: () => void;
  openQuizResult?: (runId: string) => void;
  openCard?: (setId: string) => void;
  openSource?: OpenSource;
  /** Opens a study guide, at one item when given. */
  openGuide?: (guide: StudyGuide, block?: string) => void;
  /** Goes back to something in the list of work done. */
  openDone?: (at: DoneTarget) => void;
}) {
  const [period, setPeriod] = useState<QuizPeriod>(savedPeriod);
  const now = useClock(60_000);
  const quizzes = useMemo(() => questionActivity(w, period, now), [w, period, now]);
  const hasQuizHistory = !!(w.questionAttempts?.length || w.assessmentRuns?.length);
  const maxInterval = Math.max(1, ...quizzes.intervals.map(bucket => bucket.scored));
  function choosePeriod(next: QuizPeriod) {
    setPeriod(next);
    try { sessionStorage.setItem(periodKey, String(next)); } catch { /* The selected range still works in this view. */ }
  }
  const leeches = useMemo(() => leechCards(w), [w]);
  const guides = useMemo(() => guideRows(w), [w]);
  const retention = useMemo(() => retentionTable(allAttempts, now), [allAttempts, now]);
  const forecast = useMemo(() => dueForecast(w, now), [w, now]);
  const hasCardActivity = !!(allAttempts.length || reviews.length || due.length || w.sessions.length);
  const done = useMemo(() => workDone(w, now), [w, now]);
  const [allDays, setAllDays] = useState(false), [allSessions, setAllSessions] = useState(false);
  const sessions = useMemo(() => [...w.sessions].reverse(), [w.sessions]);
  const fresh = !allAttempts.length && !hasQuizHistory && !w.sessions.length && !guides.length && !done.days.length;
  const localDay = (n: number) => new Date(n).toLocaleDateString();
  return (
    <>
      <div className="page-top">
        <h1>Progress</h1>
        <p className="muted">
          {weekLine(done) || "What you've done, and what is due for review on this device."}
        </p>
      </div>
      {fresh && <section className="panel">
        <h2>Your first session starts here</h2>
        <p>Answer a quiz question or study a card to begin your activity history.</p>
        <div className="row wrap">
          <button className="primary" onClick={() => go("quiz")}>Choose quiz questions</button>
          <button onClick={() => go("sets")}>Find a study set</button>
        </div>
      </section>}
      {done.days.length > 0 && <section className="work-done" aria-labelledby="work-done">
        <h2 id="work-done">What you've done</h2>
        {(allDays ? done.days : done.days.slice(0, DAYS_SHOWN)).map((day) => (
          <div key={day.start} className="work-day">
            <h3>{dayName(day.start, now)}</h3>
            <ul role="list">{day.items.map((item) => {
              const Icon = doneIcon[item.at.kind];
              return <li key={item.key}>
                <Icon size={16} aria-hidden="true" />
                <div>{openDone ? <button className="quiet" onClick={() => openDone(item.at)} aria-describedby={"done-" + item.key}>{item.title}</button> : <strong>{item.title}</strong>}
                  <small id={"done-" + item.key}>{item.detail}</small></div>
                <time dateTime={new Date(item.time).toISOString()}>{new Date(item.time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
              </li>;
            })}</ul>
          </div>
        ))}
        {done.days.length > DAYS_SHOWN && <button className="quiet small" aria-expanded={allDays} onClick={() => setAllDays((x) => !x)}>
          {allDays ? "Show fewer days" : `Show the last ${DONE_DAYS} days`}
        </button>}
      </section>}
      {hasCardActivity && <>
      <h2>Card review queue</h2>
      <p className="muted">
        {due.length} due now · {reviews.filter((r) => r.streak >= 3).length}{" "}
        answered right three or more times in a row.
      </p>
      {review && due.length > 0 && (
        <button className="primary" onClick={review}>
          Review due cards
        </button>
      )}
      {due.length > 0 && <details className="due-cards"><summary>Which cards</summary>{due.slice(0, 50).map((r) => {
        const card = activeCards.find((c) => c.id === r.cardId)!;
        return (
          <div className="panel row between" key={r.cardId}>
            <Rich text={card.term} />
            <span>
              {r.wrong && r.streak === 0
                ? "Missed: repeat after 10 minutes"
                : "Scheduled after " + r.interval + " day(s)"}{" "}
              · due {new Date(r.due).toLocaleString()}
            </span>
          </div>
        );
      })}</details>}
      {forecast.total > 0 && (
        <section aria-label="Coming up">
          <h2>Coming up</h2>
          <p className="muted">
            {`${forecast.total} card ${forecast.total === 1 ? "review" : "reviews"} scheduled in the next 7 days.`} Today includes anything overdue.
          </p>
          <table className="forecast-table">
            <caption className="sr-only">Card reviews due each day</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">Reviews due</th></tr></thead>
            <tbody>
              {forecast.days.map((d, i) => (
                <tr key={d.start}>
                  <th scope="row">{i === 0 ? "Today" : i === 1 ? "Tomorrow" : new Date(d.start).toLocaleDateString(undefined, { weekday: "short", month: "numeric", day: "numeric" })}</th>
                  <td>
                    <span className="forecast-count">{d.count}</span>
                    <span className="forecast-bar" aria-hidden="true" style={{ width: Math.max(d.count ? 4 : 0, d.count / Math.max(1, ...forecast.days.map((x) => x.count)) * 100) + "%" }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {leeches.length > 0 && (
        <section aria-label="Cards that keep slipping">
          <h2>Cards that keep slipping</h2>
          <p className="muted">
            Missed {LEECH_MISSES} or more times and not yet answered right three times in a row. Rewrite the card or re-read its source instead of drilling it again.
          </p>
          {leeches.slice(0, 20).map((l) => (
            <div className="panel row between leech-row" key={l.card.id}>
              <div>
                <Rich text={l.card.term} />
                <small className="muted">{l.setTitle} · missed {l.misses} times</small>
              </div>
              <div className="row">
                {openCard && <button aria-label={`Edit set ${l.setTitle}`} onClick={() => openCard(l.setId)}>Edit set</button>}
                {openSource && l.card.sourceId && (
                  <button onClick={() => openSource(l.card.sourceId, l.card.sourceRevision, l.card.sourcePage)}>Open source</button>
                )}
              </div>
            </div>
          ))}
          {leeches.length > 20 && <p className="muted">{leeches.length - 20} more not shown.</p>}
        </section>
      )}
      </>}
      {hasQuizHistory && <section className="panel quiz-activity" aria-label="Quiz activity">
        <h2>Quiz activity</h2>
        <fieldset className="quiz-activity-controls">
          <legend>Quiz activity period</legend>
          {([7, 30, "all"] as const).map((value) => <button type="button" key={value} aria-pressed={period === value} onClick={() => choosePeriod(value)}>
            {value === "all" ? "All time" : `${value} days`}
          </button>)}
        </fieldset>
        <p className="muted small">{quizzes.start === null ? "All saved quiz history." : `Since ${new Date(quizzes.start).toLocaleDateString()}.`} Totals and recent scores use this period. Assisted means recorded help or an answer reveal. Unknown independence is shown separately. Practice totals count every check, including retries; saved quiz summaries use the first check per question. Written answers awaiting rubric marking are not scored.</p>
        <dl className="quiz-activity-stats" aria-label="Quiz activity totals">
          <div><dt>Scored responses</dt><dd>{quizzes.correct}/{quizzes.scored} correct{quizzes.scored > 0 && <span> ({Math.round(quizzes.correct / quizzes.scored * 100)}%)</span>}</dd></div>
          <div><dt>Distinct scored questions</dt><dd>{quizzes.distinctQuestions}</dd></div>
          <div><dt>Quiz sessions</dt><dd>{quizzes.sessions}</dd></div>
          <div><dt>Awaiting rubric marking</dt><dd>{quizzes.pendingRubric}</dd></div>
          <div><dt>Assisted responses</dt><dd>{quizzes.assisted}</dd></div>
          {quizzes.unknownIndependence > 0 && <div><dt>Independence unknown</dt><dd>{quizzes.unknownIndependence}</dd></div>}
        </dl>
        {!quizzes.scored && <p role="status">No scored quiz responses in this period.</p>}
        {quizzes.scored > 0 && quizzes.intervals.length > 0 && <figure className="quiz-activity-trend">
          <figcaption>{period === 7 ? "Daily quiz responses" : "Quiz responses by five-day period"}</figcaption>
          <p className="small muted">Correct / scored</p>
          <ol>{quizzes.intervals.map(interval => {
            const label = new Date(interval.start).toLocaleDateString(undefined, { month: "numeric", day: "numeric" });
            const end = new Date(interval.end - 1).toLocaleDateString(undefined, { month: "numeric", day: "numeric" });
            return <li key={interval.start} aria-label={`${label}${period === 30 ? ` to ${end}` : ""}, ${interval.correct} of ${interval.scored} correct`}>
              <b aria-hidden="true">{interval.correct}/{interval.scored}</b>
              <span className="trend-column" aria-hidden="true"><i style={{height: `${interval.scored / maxInterval * 100}%`}}>
                <i style={{height: `${interval.scored ? interval.correct / interval.scored * 100 : 0}%`}} /></i></span>
              <small aria-hidden="true">{label}{period === 30 && <>–<br />{end}</>}</small>
            </li>;
          })}</ol>
        </figure>}
        <h3>Recent quiz sessions</h3>
        {!quizzes.recentRuns.length ? <p className="muted">No saved quiz sessions in this period.</p> : <>
          <ul className="quiz-activity-recent" aria-label="Recent quiz sessions">
            {quizzes.recentRuns.slice(0, 10).map((run) => {
              const description = <>
                <span className="quiz-activity-run-content"><strong>{run.title}</strong>
                  <span>{run.mode === "practice" ? "Practice" : "Test"} · {run.inProgress ? "In progress" : "Completed"} · {new Date(run.time).toLocaleString()}</span>
                  <span>{run.correct}/{run.scored} scored responses correct · {run.distinctQuestions} distinct scored {run.distinctQuestions === 1 ? "question" : "questions"}{run.pendingRubric > 0 ? ` · ${run.pendingRubric} awaiting rubric marking` : ""}{run.assisted > 0 ? ` · ${run.assisted} assisted` : ""}{run.unknownIndependence > 0 ? ` \u00b7 ${run.unknownIndependence} independence unknown` : ""}</span>
                </span>
                {openQuizResult && <ArrowRight size={18} aria-hidden="true" />}
              </>;
              return <li key={run.id}>{openQuizResult
                ? <button type="button" className="quiz-activity-run" aria-label={`${run.inProgress ? "Resume" : "Review"} quiz: ${run.title}`} onClick={() => openQuizResult(run.id)}>{description}</button>
                : <div className="quiz-activity-run">{description}</div>}</li>;
            })}
          </ul>
          {quizzes.sessions > 10 && <p className="muted small">Showing the 10 most recent of {quizzes.sessions} quiz sessions in this period.</p>}
        </>}
      </section>}
      {guides.length > 0 && (
        <section aria-label="Study guides">
          <h2>Study guides</h2>
          <p className="muted">Where each guide stands on its current revision, from your latest checked answer to each item.</p>
          <table className="guide-progress">
            <thead>
              <tr><th scope="col">Guide</th><th scope="col">Right</th><th scope="col">Missed</th><th scope="col">Not yet tried</th><th scope="col">Last practiced</th><th scope="col"><span className="sr-only">Open</span></th></tr>
            </thead>
            <tbody>
              {guides.map((g) => (
                <tr key={g.guide.id}>
                  <th scope="row">{g.title}{g.courseTitle && <small className="muted"> · {g.courseTitle}</small>}</th>
                  <td>{g.correct}</td>
                  <td>{g.missed}</td>
                  <td>{g.open}</td>
                  <td>{localDay(g.last)}</td>
                  <td>
                    {openGuide && (g.firstMissed
                      ? <button aria-label={`Open first miss in ${g.title}`} onClick={() => openGuide(g.guide, g.firstMissed)}>First miss</button>
                      : <button aria-label={`Open ${g.title}`} onClick={() => openGuide(g.guide)}>Open</button>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {!fresh && <h2>Card activity</h2>}
      {fresh ? null : !hasCardActivity ? <p className="muted">No card practice recorded yet.</p> : <>
      <p className="muted small">All recorded card history. The quiz period above does not filter these card totals.</p>
      <div className="dashboard-stats">
        <div className="stat">
          <div>
            <b>{checked.length}</b>
            <span>Checked card responses</span>
          </div>
        </div>
        <div className="stat">
          <div>
            <b>
              {checked.length
                ? Math.round((correct / checked.length) * 100) + "%"
                : "—"}
            </b>
            <span>Checked card accuracy</span>
          </div>
        </div>
        <div className="stat">
          <div>
            <b>{known}</b>
            <span>Known self-checks</span>
          </div>
        </div>
      </div>
      <div className="panel">
        <h2>Card responses in the last seven days</h2>
        <div className="activity-bars">
          {Array.from({ length: 7 }, (_, i) => {
            const day = new Date(now);
            day.setDate(day.getDate() - 6 + i);
            const n = checked.filter(
              (a) => localDay(a.time) === localDay(day.getTime()),
            ).length;
            return (
              <div key={i}>
                <strong>{n}</strong>
                <span style={{ height: Math.max(4, Math.min(140, n * 8)) }} />
                <small>
                  {day.toLocaleDateString(undefined, {
                    weekday: "short",
                  })}
                </small>
              </div>
            );
          })}
        </div>
        <p className="muted">
          {Math.round(allAttempts.reduce((n, a) => n + a.latency, 0) / 60000)}{" "}
          minutes of recorded card response time. Card tests do not currently record
          per-question latency.
        </p>
      </div>
      {retention[2].all.total > 0 && (
        <section aria-label="Card retention">
          <h2>Card retention</h2>
          <p className="muted">
            Share of cards answered right when they came back on a later day. First answers and same-day repeats are left out. Mature means {MATURE_DAYS} or more days since the last answer.
          </p>
          <table className="retention-table">
            <thead>
              <tr><th scope="col">Period</th><th scope="col">Young</th><th scope="col">Mature</th><th scope="col">All</th></tr>
            </thead>
            <tbody>
              {retention.map((r) => (
                <tr key={r.period}>
                  <th scope="row">{r.period === "all" ? "All time" : `Last ${r.period} days`}</th>
                  <td>{pct(r.young)}</td>
                  <td>{pct(r.mature)}</td>
                  <td>{pct(r.all)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <h2>Saved card sessions</h2>
      {!w.sessions.length && <p className="muted">No saved card sessions.</p>}
      {(allSessions ? sessions : sessions.slice(0, 10)).map((s) => (
        <button
          className="resume-bar"
          key={s.id}
          onClick={() => resumeStudy(s)}
        >
          <span className="badge">{s.mode}</span>
          <div>
            <b>{s.title}</b>
            <p>
              {date(s.started)} · {s.done ? "Completed" : "In progress"} ·{" "}
              {s.attempts.length} responses
            </p>
          </div>
          <ArrowRight size={18} />
        </button>
      ))}
      {sessions.length > 10 && <button className="quiet small" aria-expanded={allSessions} onClick={() => setAllSessions((x) => !x)}>{allSessions ? "Show fewer" : `Show all ${sessions.length}`}</button>}
      </>}
    </>
  );
}

/** "86% (19 of 22)", or a dash when nothing came back in that period. */
function pct(c: RetentionCell) {
  return c.total ? `${Math.round((c.right / c.total) * 100)}% (${c.right} of ${c.total})` : "–";
}

function dayName(start: number, now: number) {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - start) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : new Date(start).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

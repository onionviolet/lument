import { ArrowRight } from "lucide-react";
import type { Workspace, Attempt, Review, Card, Page, Session } from "./model";
import { dueReviewSession } from "./study-mode";
import { Rich, date } from "./ui";
export default function ActivityPage({
  w,
  allAttempts,
  checked,
  correct,
  known,
  due,
  reviews,
  activeCards,
  sSession,
  go,
  start,
}: {
  w: Workspace;
  allAttempts: Attempt[];
  checked: Attempt[];
  correct: number;
  known: number;
  due: Review[];
  reviews: Review[];
  activeCards: Card[];
  sSession: (v: string) => void;
  go: (p: Page) => void;
  start?: (s: Session) => void;
}) {
  const localDay = (n: number) => new Date(n).toLocaleDateString();
  return (
    <>
      <div className="page-top">
        <h1>Study activity</h1>
        <p className="muted">
          These numbers describe saved attempts, not a claim about learning
          efficacy.
        </p>
      </div>
      {!allAttempts.length && <section className="panel">
        <h2>Your first session starts here</h2>
        <p>Complete a practice response to begin your activity history. Self-checks and checked answers are tracked separately.</p>
        <button className="primary" onClick={() => go("sets")}>Find a study set</button>
      </section>}
      <div className="dashboard-stats">
        <div className="stat">
          <div>
            <b>{checked.length}</b>
            <span>Checked responses</span>
          </div>
        </div>
        <div className="stat">
          <div>
            <b>
              {checked.length
                ? Math.round((correct / checked.length) * 100) + "%"
                : "—"}
            </b>
            <span>Checked accuracy</span>
          </div>
        </div>
        <div className="stat">
          <div>
            <b>{known}</b>
            <span>Self-reported known</span>
          </div>
        </div>
      </div>
      <div className="panel">
        <h2>The last seven days</h2>
        <div className="activity-bars">
          {Array.from({ length: 7 }, (_, i) => {
            const day = new Date();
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
          minutes of recorded response time. Timed tests do not currently record
          per-question latency.
        </p>
      </div>
      <h2>Review queue</h2>
      <p className="muted">
        {due.length} due now · {reviews.filter((r) => r.streak >= 3).length}{" "}
        cards with at least 3 checked successes in a row. Mastery can weaken
        after a miss.
      </p>
      {start && due.length > 0 && (
        <button
          className="primary"
          onClick={() => {
            const next = dueReviewSession(w);
            if (next) start(next);
          }}
        >
          Review due cards
        </button>
      )}
      {due.slice(0, 50).map((r) => {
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
      })}
      <h2>Saved sessions</h2>
      {[...w.sessions].reverse().map((s) => (
        <button
          className="resume-bar"
          key={s.id}
          onClick={() => {
            sSession(s.id);
            go("study");
          }}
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
    </>
  );
}

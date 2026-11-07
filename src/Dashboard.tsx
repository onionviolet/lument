import {
  ArrowRight,
  ChevronRight,
  RefreshCw,
  Check,
  BookOpen,
} from "lucide-react";
import type { ReactNode } from "react";
import { createSession, objectiveReview } from "./engine";
import {
  defaults,
  type Workspace,
  type Session,
  type Review,
  type Attempt,
  type Page,
  type SetData,
} from "./model";
import { Empty } from "./ui";
export default function Dashboard({
  w,
  unfinished,
  due,
  today,
  checked,
  correct,
  go,
  create,
  start,
  sScope,
  sSession,
  notify,
  setCard,
  openCourse,
}: {
  w: Workspace;
  unfinished: Session[];
  due: Review[];
  today: Attempt[];
  checked: Attempt[];
  correct: number;
  go: (p: Page) => void;
  create: () => void;
  start: (s: Session) => void;
  sScope: (v: string) => void;
  sSession: (v: string) => void;
  notify: (s: string) => void;
  setCard: (s: SetData) => ReactNode;
  openCourse: (id?: string) => void;
}) {
  const firstSet = w.sets.find((s) => !s.archived && s.cards.length);
  const samplesOnly = w.sets.length > 0 && w.sets.every((s) => s.demo);
  return (
    <>
      <div className="page-top home-heading">
        <div>
          <span className="eyebrow">YOUR LEARNING WORKSPACE</span>
          <h1>A little progress, every day.</h1>
          <p className="muted">
            Pick up where you left off, or follow a new thread.
          </p>
        </div>
        <span className="date-pill">
          {new Date().toLocaleDateString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
          })}
        </span>
      </div>
      <div className="dashboard-hero">
        <div>
          <span className="eyebrow">KEEP THE IDEAS THAT MATTER</span>
          <h2>
            {unfinished.length
              ? "Your next step is already here."
              : "What will you learn today?"}
          </h2>
          <p>
            {unfinished.length
              ? `Continue ${unfinished.at(-1)!.title}. Your card, answers and session settings are saved.`
              : "Bring in course material, try a short practice session, or create your own cards. You can organize later."}
          </p>
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => {
                if (unfinished.length) {
                  sSession(unfinished.at(-1)!.id);
                  go("study");
                } else if (firstSet) {
                  start(createSession(w, [firstSet.id], "Learn", { ...defaults, count: 5 }));
                } else go("sources");
              }}
            >
              {unfinished.length ? "Resume studying" : firstSet ? (samplesOnly ? "Try sample practice" : "Practice a study set") : "Add learning material"}
              <ArrowRight size={18} />
            </button>
            <button
              className="quiet"
              onClick={() => {
                sScope("all");
                go("sets");
              }}
            >
              Browse sets
            </button>
            <button className="quiet" onClick={() => go("sources")}>Bring course material</button>
            <button className="quiet" onClick={create}>Create cards</button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-card back">a new connection</div>
          <div className="art-card front">
            <span>✦</span>
            <b>
              Understand.
              <br />
              Practice.
              <br />
              Remember.
            </b>
            <div className="art-line" />
          </div>
          <span className="art-circle" />
        </div>
      </div>
      <div className="dashboard-stats">
        <button
          className="stat"
          onClick={() => {
            const s = createSession(
              w,
              w.sets.filter((s) => !s.archived).map((s) => s.id),
              "Learn",
              { ...defaults, filter: "due" },
            );
            if (s.questions.length) start(s);
            else
              notify(
                "Nothing is due yet. New cards enter the review schedule after a first study response.",
              );
          }}
        >
          <span className="stat-icon lavender">
            <RefreshCw size={20} />
          </span>
          <div>
            <b>{due.length}</b>
            <span>Due for review</span>
          </div>
          <ChevronRight size={17} />
        </button>
        <button className="stat" onClick={() => go("stats")}>
          <span className="stat-icon peach">
            <Check size={20} />
          </span>
          <div>
            <b>
              {today.filter((a) => a.correct !== null).length}{" "}
              <small>/ {w.preferences.goal}</small>
            </b>
            <span>Checked responses today</span>
          </div>
          <ChevronRight size={17} />
        </button>
        <button className="stat" onClick={() => go("stats")}>
          <span className="stat-icon mint">
            <BookOpen size={20} />
          </span>
          <div>
            <b>
              {checked.length
                ? Math.round((correct / checked.length) * 100) + "%"
                : "—"}
            </b>
            <span>Checked answer accuracy</span>
          </div>
          <ChevronRight size={17} />
        </button>
      </div>
      <section>
        <div className="row between section-heading">
          <h2>{samplesOnly ? "Sample study sets" : "Recent study sets"}</h2>
          <button
            className="quiet link-text"
            onClick={() => {
              sScope("all");
              go("sets");
            }}
          >
            View all sets <ArrowRight size={16} />
          </button>
        </div>
        <div className="set-grid">
          {w.sets
            .filter((s) => !s.archived)
            .sort((a, b) => b.updated - a.updated)
            .slice(0, 6)
            .map(setCard)}
        </div>
        {!w.sets.length && (
          <Empty title="A clean slate">
            <button className="primary" onClick={create}>
              Create a set
            </button>
          </Empty>
        )}
      </section>
      <section>
        <div className="row between section-heading">
          <h2>Go beyond the cards</h2>
          <button className="quiet link-text" onClick={() => openCourse()}>
            Explore courses <ArrowRight size={16} />
          </button>
        </div>
        <div className="course-strip">
          {w.courses.slice(0, 3).map((c, i) => (
            <button
              className="course-teaser"
              key={c.id}
              onClick={() => openCourse(c.id)}
            >
              <span className={"course-number tone-" + i}>
                {["ƒ", "⌘", "¶"][i]}
              </span>
              <div>
                <span className="eyebrow">{c.subject}</span>
                <h3>{c.title}</h3>
                <p>
                  {c.objectives.some(
                    (o) =>
                      (objectiveReview(w.evidence, o.id)?.reviewDue ||
                        Infinity) <= Date.now(),
                  )
                    ? "Objective review due · return to practice"
                    : "Read → produce → review"}
                </p>
              </div>
              <ArrowRight size={18} />
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

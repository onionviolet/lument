import { useRef, useState } from "react";
import { Plus, ArrowLeft, BookOpen, FileText, Save } from "lucide-react";
import {
  type Workspace,
  type Source,
  type Note,
  type Course,
  type Activity,
  id,
  newSet,
} from "./model";
import { Rich, Modal, Empty, date } from "./ui";
import { gradeActivity, scheduleObjective, objectiveReview } from "./engine";
import { download } from "./storage";
import { alphabeticalCourses } from "./course-workspace";
export function Courses({
  w,
  embedded = false,
  assist,
  selected,
  change,
  open,
  read,
  study,
}: {
  w: Workspace;
  embedded?: boolean;
  assist: (c: import("./model").ContextItem[]) => void;
  selected?: string;
  change: (w: Workspace) => void;
  open: (id?: string) => void;
  read: (id: string, revision?: string) => void;
  study: (id: string) => void;
}) {
  const [adding, sa] = useState(false),
    [title, st] = useState(""),
    [objective, so] = useState(""),
    [sourceId, ss] = useState(""),
    [setId, sd] = useState(""),
    [kind, sk] = useState<Activity["kind"]>("number"),
    [prompt, sp] = useState(""),
    [answer, se] = useState(""),
    [explanation, sx] = useState("");
  const [homeSubject, setHomeSubject] = useState("");
  const [homeDescription, setHomeDescription] = useState("");
  const c = w.courses.find((c) => c.id === selected);
  function add() {
    const course: Course = {
      id: id(),
      title,
      subject:
        kind === "number"
          ? "Mathematics"
          : kind === "code"
            ? "Programming"
            : "Humanities",
      description: objective,
      objectives: [
        {
          id: id(),
          title: objective,
          sourceId,
          setId,
          introduced: false,
          studied: false,
          activity: {
            id: id(),
            title: "Practice this objective",
            kind,
            prompt,
            answer,
            explanation,
            hint: "Return to the source for a relevant example.",
            sourceId,
            tolerance: 0,
            rubric: kind === "argument" ? explanation : undefined,
          },
        },
      ],
    };
    change({ ...w, courses: [...w.courses, course] });
    sa(false);
    open(course.id);
  }
  return (
    <>
      {!embedded && (
        <div className="row between page-top">
          <div>
            <h1>{c ? c.title : "Courses"}</h1>
          </div>
          <button className="primary" onClick={() => sa(true)}>
            <Plus size={18} />
            Create course
          </button>
        </div>
      )}
      {c ? (
        <>
          {!embedded && (
            <button className="quiet" onClick={() => open()}>
              <ArrowLeft size={18} />
              All courses
            </button>
          )}
          <div className="course-intro">
            <span className="badge">{c.demo ? "Sample · " : ""}{c.subject}</span>
            <p>{c.description}</p>
            <p className="muted">
              Self-paced. No instructor dates or exam emphasis have been
              supplied.
            </p>
          </div>
          {c.objectives.map((o) => {
            const history = w.evidence.filter(
              (e) => e.objectiveId === o.id && e.feedback !== "Draft",
            );
            const draft = w.evidence.find(
              (e) => e.objectiveId === o.id && e.feedback === "Draft",
            );
            const last = history.at(-1);
            const review = objectiveReview(history, o.id);
            const known = history.some((e) => e.correct === true);
            const set = w.sets.find((s) => s.id === o.setId);
            const reviews = w.reviews.filter((r) =>
              set?.cards.some(
                (c) => c.id === r.cardId && c.revision === r.revision,
              ),
            );
            const noteTitle = "Working · " + o.id;
            const scratch = w.notes.find((n) => n.title === noteTitle);
            const upd = (patch: any) =>
              change({
                ...w,
                courses: w.courses.map((x) =>
                  x.id === c.id
                    ? {
                        ...x,
                        objectives: x.objectives.map((x) =>
                          x.id === o.id ? { ...x, ...patch } : x,
                        ),
                      }
                    : x,
                ),
              });
            return (
              <section className={"objective " + o.activity.kind} key={o.id}>
                <div className="row between">
                  <h2>{o.title}</h2>
                  <span className="badge">
                    {known
                      ? "Demonstrated by checked response"
                      : history.some((e) => e.settled)
                        ? "Learner-reviewed response"
                        : history.length
                          ? "Practiced"
                          : o.studied
                            ? "Reported studied"
                            : o.introduced
                              ? "Introduced"
                              : "Not started"}
                  </span>
                </div>
                <button
                  onClick={() => {
                    const source = w.sources.find((s) => s.id === o.sourceId),
                      revision = source?.revisions.find(
                        (r) => r.id === source.current,
                      );
                    assist([
                      {
                        kind: "objective",
                        id: o.id,
                        title: o.title,
                        text: JSON.stringify({
                          title: o.title,
                          activity: o.activity,
                        }),
                        sourceId: o.sourceId,
                      },
                      ...(revision
                        ? [
                            {
                              kind: "source" as const,
                              id: source!.id,
                              title: source!.title,
                              text:
                                revision.text
                                  .split(/\n\s*\n/)
                                  .filter(Boolean)
                                  .slice(0, 2)
                                  .join("\n\n")
                                  .slice(0, 6000) || "",
                              revision: revision.id,
                            },
                          ]
                        : []),
                      ...(set
                        ? [
                            {
                              kind: "card" as const,
                              id: set.id,
                              title: set.title,
                              text: set.cards
                                .map((c) => c.term + ": " + c.definition)
                                .join("\n")
                                .slice(0, 6000),
                            },
                          ]
                        : []),
                    ]);
                  }}
                >
                  Explore this objective with AI
                </button>
                <div className="course-loop">
                  <div className="panel">
                    <span className="eyebrow">1 · UNDERSTAND</span>
                    <h3>Read the original</h3>
                    <p>
                      {w.sources.find((s) => s.id === o.sourceId)?.title ||
                        "Source unavailable"}
                    </p>
                    <button
                      disabled={!w.sources.some((s) => s.id === o.sourceId)}
                      onClick={() => {
                        upd({ introduced: true });
                        read(o.sourceId, o.activity.sourceRevision);
                      }}
                    >
                      Open source
                    </button>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={o.studied}
                        onChange={(e) =>
                          upd({ studied: e.target.checked, introduced: true })
                        }
                      />
                      I studied this material
                    </label>
                    <p className="muted small">
                      Reading and self-report do not prove mastery.
                    </p>
                    <h3>Recall key ideas</h3>
                    <button disabled={!set} onClick={() => study(o.setId)}>
                      Practice the linked set
                    </button>
                    <p className="muted small">
                      {reviews.filter((r) => r.due <= Date.now()).length} due
                      items. Misses return in 10 minutes; checked correct
                      answers schedule 1, 3, then increasing days.
                    </p>
                  </div>
                  <div className="panel activity">
                    <span className="eyebrow">2 · PRODUCE</span>
                    <h3>{o.activity.title}</h3>
                    {review && (
                      <p className="badge objective-review">
                        {review.reviewDue! <= Date.now()
                          ? "This objective is due for review. Try the activity again."
                          : "Next objective review: " +
                            new Date(review.reviewDue!).toLocaleString()}{" "}
                        ·{" "}
                        {review.correct === null
                          ? "Scheduled from your self-review"
                          : review.reviewInterval
                            ? "Checked retrieval, " +
                              review.reviewInterval +
                              " day interval"
                            : "Missed response returns after 10 minutes"}
                      </p>
                    )}
                    {o.activity.kind === "code" ? (
                      <pre>{o.activity.prompt}</pre>
                    ) : (
                      <Rich text={o.activity.prompt} />
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const response = draft?.response || "";
                        const { correct, feedback } = gradeActivity(
                          o.activity,
                          response,
                        );
                        const ev = {
                          ...scheduleObjective(w.evidence, o.id, correct),
                          prompt: o.activity.prompt,
                          expected: o.activity.answer,
                          sourceRevision:
                            o.activity.sourceRevision ||
                            w.sources.find((s) => s.id === o.sourceId)?.current,
                          id: draft?.id || id(),
                          courseId: c.id,
                          objectiveId: o.id,
                          response,
                          time: Date.now(),
                          correct,
                          feedback,
                        };
                        change({
                          ...w,
                          evidence: [
                            ...w.evidence.filter((x) => x.id !== ev.id),
                            ev,
                          ],
                        });
                      }}
                    >
                      <label>
                        {o.activity.kind === "argument"
                          ? "Your written response"
                          : "Your response"}
                        <textarea
                          value={draft?.response || ""}
                          onChange={(e) => {
                            const ev = {
                              id: draft?.id || id(),
                              courseId: c.id,
                              objectiveId: o.id,
                              response: e.target.value,
                              time: Date.now(),
                              correct: null,
                              feedback: "Draft",
                            };
                            change({
                              ...w,
                              evidence: draft
                                ? w.evidence.map((x) =>
                                    x.id === draft.id ? ev : x,
                                  )
                                : [...w.evidence, ev],
                            });
                          }}
                        />
                      </label>
                      <button
                        className="primary"
                        disabled={!draft?.response.trim()}
                      >
                        {o.activity.kind === "argument"
                          ? "Save for review"
                          : "Check response"}
                      </button>
                    </form>
                    <details>
                      <summary>A hint before answering</summary>
                      <p>{o.activity.hint}</p>
                    </details>
                    {o.activity.kind === "code" && (
                      <>
                        <h4>Trace your working</h4>
                        <p className="muted small">
                          Record each step. This is a saved trace notebook, not
                          an executable runtime.
                        </p>
                      </>
                    )}
                    {o.activity.kind === "number" && (
                      <>
                        <h4>Derivation / working</h4>
                        <p className="muted small">
                          Show your steps. The numeric result is checked; your
                          derivation remains yours to review.
                        </p>
                      </>
                    )}
                    {o.activity.kind !== "argument" && (
                      <textarea
                        aria-label="Saved working"
                        value={scratch?.body || ""}
                        onChange={(e) => {
                          const note: Note = scratch
                            ? {
                                ...scratch,
                                body: e.target.value,
                                updated: Date.now(),
                              }
                            : {
                                id: id(),
                                title: noteTitle,
                                body: e.target.value,
                                sourceId: o.sourceId,
                                created: Date.now(),
                                updated: Date.now(),
                                authorship: "learner",
                                reviewed: true,
                              };
                          change({
                            ...w,
                            notes: scratch
                              ? w.notes.map((x) =>
                                  x.id === scratch.id ? note : x,
                                )
                              : [...w.notes, note],
                          });
                        }}
                      />
                    )}
                    {last && (
                      <div
                        className={"feedback " + (last.correct ? "good" : "")}
                        role="status"
                      >
                        <p>{last.feedback}</p>
                        {last.correct === false && (
                          <details>
                            <summary>Compare the worked explanation</summary>
                            <p>{o.activity.explanation}</p>
                          </details>
                        )}
                        {last.correct === null && (
                          <>
                            <Rich text={last.response} />
                            <button
                              disabled={last.settled}
                              onClick={() =>
                                change({
                                  ...w,
                                  evidence: w.evidence.map((e) =>
                                    e.id === last.id
                                      ? {
                                          ...e,
                                          settled: true,
                                          reviewDue: Date.now() + 86400000,
                                          reviewInterval: 1,
                                          reviewStreak: 0,
                                        }
                                      : e,
                                  ),
                                })
                              }
                            >
                              {last.settled
                                ? "Marked reviewed by you"
                                : "Mark my response reviewed"}
                            </button>
                            <p className="muted small">
                              A self-reviewed written response stays separate from a
                              deterministically checked response.
                            </p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <details className="panel">
                  <summary>Saved response history ({history.length})</summary>
                  {history.map((e) => (
                    <article key={e.id}>
                      <p>
                        {new Date(e.time).toLocaleString()} ·{" "}
                        {e.correct === null
                          ? "Pending / learner review"
                          : e.correct
                            ? "Correct"
                            : "Needs another attempt"}
                      </p>
                      <Rich text={e.prompt || o.activity.prompt} />
                      <pre>{e.response}</pre>
                      {e.sourceRevision && (
                        <p className="muted small">
                          Source revision: {e.sourceRevision.slice(0, 8)}
                        </p>
                      )}
                      <p>{e.feedback}</p>
                    </article>
                  ))}
                </details>
              </section>
            );
          })}
        </>
      ) : (
        <div className="source-grid">
          {alphabeticalCourses(w.courses).map((c) => (
            <button
              className="panel course-card"
              key={c.id}
              onClick={() => open(c.id)}
            >
              <BookOpen size={24} />
              <span className="badge">{c.demo ? "Sample · " : ""}{c.subject}</span>
              <h2>{c.title}</h2>
              <p>{c.description}</p>
              <span className="badge">
                {
                  c.objectives.filter(
                    (o) =>
                      (objectiveReview(w.evidence, o.id)?.reviewDue ||
                        Infinity) <= Date.now(),
                  ).length
                }{" "}
                objectives due for review
              </span>
              <span className="link-text">{w.evidence.some((e) => e.courseId === c.id) ? "Continue learning" : "Start learning"} →</span>
            </button>
          ))}
        </div>
      )}
      {adding && (
        <Modal title="Create a course" close={() => sa(false)}>
          <p>
            Start a course home now, or connect a source and practice loop
            below.
          </p>
          <label>
            Course title
            <input
              autoFocus
              value={title}
              onChange={(e) => st(e.target.value)}
            />
          </label>
          <label>
            Subject (optional)
            <input
              value={homeSubject}
              onChange={(e) => setHomeSubject(e.target.value)}
            />
          </label>
          <label>
            Course description (optional)
            <textarea
              value={homeDescription}
              onChange={(e) => setHomeDescription(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={!title.trim()}
            onClick={() => {
              const course: Course = {
                id: id(),
                title: title.trim(),
                subject: homeSubject.trim() || "General",
                description: homeDescription.trim(),
                objectives: [],
              };
              change({ ...w, courses: [...w.courses, course] });
              sa(false);
              open(course.id);
            }}
          >
            Create course home
          </button>
          <details className="panel">
            <summary>Add an objective and practice loop (optional)</summary>
            <label>
              Objective
              <input value={objective} onChange={(e) => so(e.target.value)} />
            </label>
            <label>
              Source
              <select value={sourceId} onChange={(e) => ss(e.target.value)}>
                <option value="">Choose source</option>
                {w.sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Study set
              <select value={setId} onChange={(e) => sd(e.target.value)}>
                <option value="">Choose set</option>
                {w.sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Activity type
              <select
                value={kind}
                onChange={(e) => sk(e.target.value as Activity["kind"])}
              >
                <option value="number">Numeric production</option>
                <option value="code">Exact code-output prediction</option>
                <option value="argument">
                  Written response / source comparison (pending review)
                </option>
              </select>
            </label>
            <label>
              Activity prompt
              <textarea value={prompt} onChange={(e) => sp(e.target.value)} />
            </label>
            {kind !== "argument" && (
              <label>
                Expected answer
                <input value={answer} onChange={(e) => se(e.target.value)} />
              </label>
            )}
            <label>
              {kind === "argument" ? "Review rubric" : "Worked explanation"}
              <textarea
                value={explanation}
                onChange={(e) => sx(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={
                !title.trim() ||
                !objective.trim() ||
                !sourceId ||
                !setId ||
                !prompt.trim() ||
                (!answer && kind !== "argument")
              }
              onClick={add}
            >
              <Save size={16} />
              Create course
            </button>
          </details>
        </Modal>
      )}
    </>
  );
}

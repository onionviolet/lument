import { useEffect, useRef, useState } from "react";
import { useCountdown, useClock } from "./useCountdown";
import { id, type Workspace, type ContextItem } from "./model";
import {
  answerRun,
  activeTest,
  checkPractice,
  disclose,
  missedItems,
  newItem,
  questionReview,
  saveCollection,
  startRun,
  submitRun,
  type QuestionSource,
  type QuestionCollection,
  type ChoiceItem,
  type ChoiceFormat,
  type AssessmentRun,
} from "./assessment";
import QuestionFields from "./QuestionFields";
import { Rich, date } from "./ui";
import { shuffled } from "./engine";
import { download } from "./storage";

export default function Assessments({
  w,
  change,
  openSource,
  assist,
  seed,
}: {
  w: Workspace;
  change: (w: Workspace) => void;
  openSource: (id: string, revision?: string, page?: number) => void;
  assist: (context: ContextItem[]) => void;
  seed?: QuestionSource;
}) {
  const [selected, setSelected] = useState(""),
    [draftId, setDraftId] = useState(""),
    [runId, setRunId] = useState(activeTest(w)?.id || ""),
    [error, setError] = useState(""),
    [sourceId, setSourceId] = useState(seed?.id || w.sources[0]?.id || ""),
    [revision, setRevision] = useState(seed?.revision || ""),
    [excerpt, setExcerpt] = useState(seed?.excerpt || ""),
    [page, setPage] = useState(seed?.page?.toString() || ""),
    [count, setCount] = useState(10),
    [timer, setTimer] = useState(0),
    [shuffle, setShuffle] = useState(false),
    [formats, setFormats] = useState<ChoiceFormat[]>([
      "single-choice",
      "multiple-response",
    ]),
    [subset, setSubset] = useState<string[]>([]),
    [sourceFilter, setSourceFilter] = useState(""),
    [objectiveFilter, setObjectiveFilter] = useState("");
  const c = w.questionCollections?.find((c) => c.id === selected),
    draft = w.questionDrafts?.find((d) => d.id === draftId),
    run = activeTest(w) || w.assessmentRuns?.find((r) => r.id === runId);
  const source = w.sources.find((s) => s.id === sourceId),
    rev = source?.revisions.find((r) => r.id === (revision || source.current));
  // Per-second ticks only while a timed run is open; due labels refresh each minute.
  const latest = useRef({ w, change });
  latest.current = { w, change };
  const remaining = useCountdown(
    run?.submitted === undefined ? run?.deadline : undefined,
    () => {
      const { w, change } = latest.current;
      const open = w.assessmentRuns?.find(
        (r) => r.id === run?.id && r.submitted === undefined,
      );
      if (open) change(submitRun(w, open.id));
    },
  );
  const now = useClock(60000);
  function act(fn: () => void) {
    try {
      setError("");
      fn();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function binding(): QuestionSource {
    if (!source || !rev) throw new Error("Import or select a source first.");
    return {
      id: source.id,
      revision: rev.id,
      title: source.title,
      excerpt,
      ...(page ? { page: Number(page) } : {}),
    };
  }
  function putDraft(collection: QuestionCollection, existingId = draftId) {
    const d = {
      id: existingId || id(),
      collectionId: collection.id,
      body: JSON.stringify(collection),
      updated: Date.now(),
    };
    change({
      ...w,
      questionDrafts: [
        ...(w.questionDrafts || []).filter((x) => x.id !== d.id),
        d,
      ],
    });
    setDraftId(d.id);
  }
  function openDraft(collection: QuestionCollection) {
    putDraft(structuredClone(collection), "");
    setSelected(collection.id);
  }
  function launch(
    collection: QuestionCollection,
    mode: AssessmentRun["mode"],
    items: ChoiceItem[],
  ) {
    const chosen = shuffle ? shuffled(items) : items;
    const next = startRun(w, collection, mode, chosen, timer);
    change(next);
    setRunId(next.assessmentRuns!.at(-1)!.id);
    setDraftId("");
  }
  function SourceControls({
    q,
    edit,
  }: {
    q?: ChoiceItem;
    edit?: (q: ChoiceItem) => void;
  }) {
    const s = q ? w.sources.find((s) => s.id === q.source.id) : source;
    const r = q ? s?.revisions.find((r) => r.id === q.source.revision) : rev;
    return (
      <div className="panel">
        <label>
          Source
          <select
            aria-label="Source"
            value={q?.source.id || sourceId}
            onChange={(e) => {
              const s = w.sources.find((s) => s.id === e.target.value)!;
              if (q && edit)
                edit({
                  ...q,
                  source: {
                    id: s.id,
                    revision: s.current,
                    title: s.title,
                    excerpt: "",
                  },
                });
              else {
                setSourceId(s.id);
                setRevision(s.current);
                setExcerpt("");
                setPage("");
              }
            }}
          >
            <option value="">Choose a source</option>
            {w.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Source revision
          <select
            aria-label="Source revision"
            value={q?.source.revision || rev?.id || ""}
            onChange={(e) =>
              q && edit
                ? edit({
                    ...q,
                    source: {
                      ...q.source,
                      revision: e.target.value,
                      excerpt: "",
                      page: undefined,
                    },
                  })
                : (setRevision(e.target.value), setExcerpt(""), setPage(""))
            }
          >
            {s?.revisions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.id}
              </option>
            ))}
          </select>
        </label>
        {r && (
          <details>
            <summary>Read preserved source text</summary>
            <pre className="context-preview">{r.text}</pre>
          </details>
        )}
        <label>
          Exact source passage
          <textarea
            value={q?.source.excerpt ?? excerpt}
            onChange={(e) =>
              q && edit
                ? edit({
                    ...q,
                    source: { ...q.source, excerpt: e.target.value },
                  })
                : setExcerpt(e.target.value)
            }
          />
        </label>
        {r?.extraction?.pages && (
          <label>
            Source page (optional)
            <select
              aria-label="Source page (optional)"
              value={q?.source.page?.toString() ?? page}
              onChange={(e) =>
                q && edit
                  ? edit({
                      ...q,
                      source: {
                        ...q.source,
                        page: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      },
                    })
                  : setPage(e.target.value)
              }
            >
              <option value="">No page selected</option>
              {r.extraction.pages.map((p) => (
                <option key={p.number} value={p.number}>
                  {p.number}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  }
  function draftTitle(body: string, fallback: string) {
    try {
      return JSON.parse(body).title || fallback;
    } catch {
      return fallback;
    }
  }
  let editing: QuestionCollection | undefined;
  try {
    if (draft) editing = JSON.parse(draft.body);
  } catch {}
  const selection =
    c?.items
      .filter(
        (q) =>
          (!subset.length || subset.includes(q.id)) &&
          formats.includes(q.format) &&
          (!sourceFilter || q.source.id === sourceFilter) &&
          (!objectiveFilter || q.objectiveId === objectiveFilter),
      )
      .slice(0, count) || [];
  return (
    <>
      <div className="page-top">
        <span className="eyebrow">AUTHOR · PRACTICE · RETURN</span>
        <h1>Question collections</h1>
        <p>
          Deliberate choices, editable keys and source-linked feedback. AI is
          optional.
        </p>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {run ? (
        <section className="assessment-run">
          <div className="row between wrap">
            <h2>
              {run.title} · {run.mode}
            </h2>
            {run.submitted === undefined ? (
              <button
                onClick={() =>
                  act(() => {
                    change(submitRun(w, run.id));
                  })
                }
              >
                {run.mode === "test" ? "Submit test" : "Finish practice"}
              </button>
            ) : (
              <button
                onClick={() => {
                  setSelected(run.collectionId);
                  setRunId("");
                }}
              >
                Back to collections
              </button>
            )}
          </div>
          {run.submitted === undefined && run.mode === "test" && (
            <p className="panel">
              Responses save automatically. Keys, explanations, source reading
              and tutoring stay closed until submission.
            </p>
          )}
          {run.deadline !== undefined && run.submitted === undefined && (
            <p role="timer">
              Time remaining: {remaining ?? 0} seconds. Expiration submits
              unanswered items as misses.
            </p>
          )}
          {run.submitted !== undefined && run.mode === "test" && (
            <div className="panel">
              <h3>
                Raw score: {run.score} / {run.denominator}
              </h3>
              <button
                disabled={!missedItems(w, run).length}
                onClick={() =>
                  act(() =>
                    launch(
                      {
                        id: run.collectionId,
                        title: run.title,
                        items: run.items,
                        updated: Date.now(),
                      },
                      "practice",
                      missedItems(w, run),
                    ),
                  )
                }
              >
                Practice Missed
              </button>
            </div>
          )}
          {run.items.map((q, index) => {
            const attempts = (w.questionAttempts || []).filter(
                (a) => a.runId === run.id && a.snapshot.id === q.id,
              ),
              last = attempts.at(-1),
              events = run.events.filter((e) => e.itemId === q.id),
              reveal = events.some((e) => e.kind === "reveal"),
              settled = run.submitted !== undefined;
            return (
              <article className="panel assessment-question" key={q.id}>
                <span className="badge">
                  {q.format === "single-choice"
                    ? "Choose one"
                    : "Select all that apply"}
                </span>
                <h3>Question {index + 1}</h3>
                <Rich text={q.prompt} />
                <fieldset disabled={settled}>
                  <legend>Your response</legend>
                  {q.options.map((o) => (
                    <label className="choice-option" key={o.id}>
                      <input
                        type={
                          q.format === "single-choice" ? "radio" : "checkbox"
                        }
                        name={run.id + q.id}
                        checked={(run.responses[q.id] || []).includes(o.id)}
                        onChange={(e) =>
                          act(() =>
                            change(
                              answerRun(
                                w,
                                run.id,
                                q.id,
                                q.format === "single-choice"
                                  ? [o.id]
                                  : e.target.checked
                                    ? [...(run.responses[q.id] || []), o.id]
                                    : (run.responses[q.id] || []).filter(
                                        (k) => k !== o.id,
                                      ),
                              ),
                            ),
                          )
                        }
                      />
                      <span>{o.text}</span>
                    </label>
                  ))}
                </fieldset>
                {run.mode === "practice" && !settled && (
                  <div className="row wrap">
                    <button
                      className="primary"
                      onClick={() =>
                        act(() => change(checkPractice(w, run.id, q.id)))
                      }
                    >
                      Check response
                    </button>
                    <button
                      disabled={
                        events.filter((e) => e.kind === "hint").length >=
                        q.hints.length
                      }
                      onClick={() =>
                        act(() => change(disclose(w, run.id, q.id, "hint")))
                      }
                    >
                      Show hint
                    </button>
                    <button
                      disabled={!last}
                      onClick={() =>
                        act(() => change(disclose(w, run.id, q.id, "feedback")))
                      }
                    >
                      Discuss selected options
                    </button>
                    <button
                      onClick={() =>
                        act(() => change(disclose(w, run.id, q.id, "reveal")))
                      }
                    >
                      Reveal answer
                    </button>
                  </div>
                )}
                {run.mode === "practice" && last && (
                  <p role="status">
                    {last.correct ? "Correct" : "Not yet"} ·{" "}
                    {last.assistance === "none"
                      ? "Independent response"
                      : last.assistance + " response"}{" "}
                    · {attempts.length} raw attempts
                  </p>
                )}
                {run.mode === "practice" &&
                  events.map((e) => (
                    <p className="feedback" key={e.id}>
                      {
                        {
                          hint: "Hint",
                          feedback: "Feedback",
                          reveal: "Answer reveal",
                          "prior-exposure": "Recent feedback",
                        }[e.kind]
                      }
                      : {e.text}
                    </p>
                  ))}
                {(settled || reveal) && (
                  <div className="feedback">
                    <h4>Correct key</h4>
                    <p>
                      {q.options
                        .filter((o) => q.key.includes(o.id))
                        .map((o) => o.text)
                        .join(" · ")}
                    </p>
                    <Rich text={q.explanation} />
                    {q.options.map((o) => (
                      <p key={o.id}>
                        <strong>{o.text}:</strong>{" "}
                        {o.rationale || "No authored rationale."}
                      </p>
                    ))}
                    {settled && last && (
                      <p>
                        Submitted:{" "}
                        {q.options
                          .filter((o) => last.response.includes(o.id))
                          .map((o) => o.text)
                          .join(" · ") || "Unanswered"}{" "}
                        · {last.correct ? "Correct" : "Missed"} ·{" "}
                        {last.assistance}
                      </p>
                    )}
                  </div>
                )}
                {(run.mode === "practice" || settled) && (
                  <button
                    onClick={() =>
                      openSource(q.source.id, q.source.revision, q.source.page)
                    }
                  >
                    Read source · {q.source.title}
                  </button>
                )}
              </article>
            );
          })}
        </section>
      ) : editing ? (
        <section>
          <h2>{c ? "Edit collection" : "Author a collection"}</h2>
          <p className="muted">
            Authoring draft autosaves separately. Save reviewed collection
            validates every item before changing accepted content.
          </p>
          <label>
            Collection title
            <input
              value={editing.title}
              onChange={(e) => putDraft({ ...editing!, title: e.target.value })}
            />
          </label>
          {editing.items.map((q, i) => (
            <article className="panel" key={q.id}>
              <h3>
                Item {i + 1} · revision {q.revision}
              </h3>
              <QuestionFields
                q={q}
                edit={(changes) =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.map((x) =>
                      x.id === q.id ? { ...q, ...changes } : x,
                    ),
                  })
                }
              />
              {SourceControls({
                q,
                edit: (q) =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.map((x) => (x.id === q.id ? q : x)),
                  }),
              })}
              <label>
                Linked objective (optional)
                <select
                  aria-label="Linked objective (optional)"
                  value={q.objectiveId || ""}
                  onChange={(e) =>
                    putDraft({
                      ...editing!,
                      items: editing!.items.map((x) =>
                        x.id === q.id
                          ? { ...q, objectiveId: e.target.value || undefined }
                          : x,
                      ),
                    })
                  }
                >
                  <option value="">Standalone question</option>
                  {w.courses.flatMap((c) =>
                    c.objectives.map((o) => (
                      <option value={o.id} key={o.id}>
                        {c.title} · {o.title}
                      </option>
                    )),
                  )}
                </select>
              </label>
              <button
                disabled={editing!.items.length === 1}
                onClick={() =>
                  putDraft({
                    ...editing!,
                    items: editing!.items.filter((x) => x.id !== q.id),
                  })
                }
              >
                Remove item {i + 1} from draft
              </button>
            </article>
          ))}
          <div className="row wrap">
            <button
              onClick={() =>
                putDraft({
                  ...editing!,
                  items: [
                    ...editing!.items,
                    newItem(structuredClone(editing!.items.at(-1)!.source)),
                  ],
                })
              }
            >
              Add question
            </button>
            <button
              className="primary"
              onClick={() =>
                act(() => {
                  const next = saveCollection(w, editing!);
                  change(next);
                  setSelected(editing!.id);
                  setDraftId("");
                })
              }
            >
              Save reviewed collection
            </button>
            <button onClick={() => setDraftId("")}>Leave draft</button>
            <button
              onClick={() => download("question-draft.json", draft!.body)}
            >
              Export authoring draft
            </button>
          </div>
        </section>
      ) : (
        <>
          <details open={!w.questionCollections?.length}>
            <summary>Create from a source passage</summary>
            {SourceControls({})}
            <div className="row wrap">
              <button
                className="primary"
                onClick={() =>
                  act(() => {
                    const source = binding();
                    if (!excerpt.trim())
                      throw new Error("Select an exact passage first.");
                    putDraft(
                      {
                        id: id(),
                        title: "Untitled question collection",
                        items: [newItem(source)],
                        updated: Date.now(),
                      },
                      "",
                    );
                    setSelected("");
                  })
                }
              >
                Author questions from passage
              </button>
              <button
                onClick={() =>
                  act(() => {
                    const s = binding();
                    assist([
                      {
                        kind: "source",
                        id: s.id,
                        revision: s.revision,
                        title: s.title,
                        text: s.excerpt,
                        ...(s.page === undefined ? {} : { sourcePage: s.page }),
                      },
                    ]);
                  })
                }
              >
                Generate in Learning studio
              </button>
            </div>
          </details>
          {!!w.questionDrafts?.length && (
            <section className="panel">
              <h2>Unfinished authoring drafts</h2>
              {w.questionDrafts.map((d) => (
                <button
                  key={d.id}
                  onClick={() => {
                    setDraftId(d.id);
                    setSelected(d.collectionId);
                  }}
                >
                  Resume authoring draft · {draftTitle(d.body, d.collectionId)}
                </button>
              ))}
            </section>
          )}
          {!!w.assessmentRuns?.length && (
            <section className="panel">
              <h2>Saved runs</h2>
              {[...w.assessmentRuns].reverse().map((r) => (
                <button key={r.id} onClick={() => setRunId(r.id)}>
                  {r.title} · {r.mode} ·{" "}
                  {r.submitted === undefined
                    ? "Resume unfinished"
                    : r.mode === "test"
                      ? `${r.score}/${r.denominator}`
                      : "Finished"}
                </button>
              ))}
            </section>
          )}
          <div className="source-grid">
            {(w.questionCollections || []).map((c) => (
              <button
                className="panel"
                key={c.id}
                onClick={() => {
                  setSelected(c.id);
                  setSubset([]);
                }}
              >
                <h3>{c.title}</h3>
                <p>
                  {c.items.length} questions ·{" "}
                  {
                    c.items.filter((q) => questionReview(w, q, now).isDue)
                      .length
                  }{" "}
                  due
                </p>
              </button>
            ))}
          </div>
          {c && (
            <section className="panel">
              <div className="row between wrap">
                <h2>{c.title}</h2>
                <button onClick={() => openDraft(c)}>
                  Edit questions and keys
                </button>
              </div>
              <p>
                Review follows the current learning demand.
                Prompt/options/key/format changes reset incompatible evidence;
                citation-only corrections retain it. Repeated feedback-assisted
                responses are not independent demonstrations.
              </p>
              <label>
                Question count
                <input
                  type="number"
                  min="1"
                  max={c.items.length}
                  value={count}
                  onChange={(e) =>
                    setCount(Math.max(1, Number(e.target.value)))
                  }
                />
              </label>
              <label>
                Timer minutes (0 = none)
                <input
                  type="number"
                  min="0"
                  max="1440"
                  value={timer}
                  onChange={(e) =>
                    setTimer(Math.max(0, Number(e.target.value)))
                  }
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={shuffle}
                  onChange={(e) => setShuffle(e.target.checked)}
                />
                Shuffle questions
              </label>
              {(["single-choice", "multiple-response"] as const).map((f) => (
                <label className="check" key={f}>
                  <input
                    type="checkbox"
                    checked={formats.includes(f)}
                    onChange={(e) =>
                      setFormats(
                        e.target.checked
                          ? [...formats, f]
                          : formats.filter((x) => x !== f),
                      )
                    }
                  />
                  {f}
                </label>
              ))}
              <label>
                Source filter
                <select
                  aria-label="Source filter"
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                >
                  <option value="">All sources</option>
                  {[
                    ...new Map(
                      c.items.map((q) => [q.source.id, q.source]),
                    ).values(),
                  ].map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              {c.items.some((q) => q.objectiveId) && (
                <label>
                  Objective filter
                  <select
                    aria-label="Objective filter"
                    value={objectiveFilter}
                    onChange={(e) => setObjectiveFilter(e.target.value)}
                  >
                    <option value="">All objectives</option>
                    {[
                      ...new Set(
                        c.items.map((q) => q.objectiveId).filter(Boolean),
                      ),
                    ].map((o) => (
                      <option key={o} value={o}>
                        {w.courses
                          .flatMap((c) => c.objectives)
                          .find((x) => x.id === o)?.title || o}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <details>
                <summary>Choose a subset (empty = all)</summary>
                {c.items.map((q) => (
                  <label className="check" key={q.id}>
                    <input
                      type="checkbox"
                      checked={subset.includes(q.id)}
                      onChange={(e) =>
                        setSubset(
                          e.target.checked
                            ? [...subset, q.id]
                            : subset.filter((x) => x !== q.id),
                        )
                      }
                    />
                    {q.prompt}
                  </label>
                ))}
              </details>
              <div className="row wrap">
                <button
                  className="primary"
                  disabled={!selection.length}
                  onClick={() => act(() => launch(c, "practice", selection))}
                >
                  Start practice ({selection.length})
                </button>
                <button
                  disabled={!selection.length}
                  onClick={() => act(() => launch(c, "test", selection))}
                >
                  Start test ({selection.length})
                </button>
                <button
                  disabled={
                    !c.items.some((q) => questionReview(w, q, now).isDue)
                  }
                  onClick={() =>
                    act(() =>
                      launch(
                        c,
                        "practice",
                        c.items.filter((q) => questionReview(w, q, now).isDue),
                      ),
                    )
                  }
                >
                  Practice Due
                </button>
              </div>
              {c.items.map((q) => {
                const review = questionReview(w, q, now),
                  history = (w.questionAttempts || []).filter(
                    (a) => a.snapshot.id === q.id,
                  );
                return (
                  <article className="panel" key={q.id}>
                    <h3>{q.prompt}</h3>
                    <p>
                      {review.isDue ? "Due now" : "Due " + date(review.due)} ·
                      streak {review.streak} · {review.independent} independent
                      correct
                    </p>
                    <p>{review.reason}</p>
                    <button
                      onClick={() =>
                        openSource(
                          q.source.id,
                          q.source.revision,
                          q.source.page,
                        )
                      }
                    >
                      Source: {q.source.title}
                    </button>
                    <details>
                      <summary>Item history ({history.length})</summary>
                      {history.map((a) => (
                        <div className="panel" key={a.id}>
                          <p>
                            {date(a.time)} · r{a.snapshot.revision} ·{" "}
                            {a.correct ? "Correct" : "Missed"} · {a.assistance}
                          </p>
                          <p>
                            Raw selection:{" "}
                            {a.snapshot.options
                              .filter((o) => a.response.includes(o.id))
                              .map((o) => o.text)
                              .join(" · ") || "Unanswered"}
                          </p>
                          <pre className="context-preview">
                            {JSON.stringify(a, null, 2)}
                          </pre>
                          <button
                            onClick={() =>
                              change({
                                ...w,
                                questionMarks: [
                                  ...(w.questionMarks || []),
                                  {
                                    id: id(),
                                    attemptId: a.id,
                                    correct: !a.correct,
                                    note: "Learner later mark; original raw score and schedule unchanged.",
                                    time: Date.now(),
                                  },
                                ],
                              })
                            }
                          >
                            Record separate later{" "}
                            {a.correct ? "incorrect" : "correct"} mark
                          </button>
                          {w.questionMarks
                            ?.filter((m) => m.attemptId === a.id)
                            .map((m) => (
                              <p key={m.id}>
                                Later mark: {String(m.correct)}. {m.note}
                              </p>
                            ))}
                        </div>
                      ))}
                    </details>
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}
    </>
  );
}

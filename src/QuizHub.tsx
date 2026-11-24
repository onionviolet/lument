import { useMemo, useState } from "react";
import { buildMissed, missedQuestions } from "./weak-spots";
import ProgressTable from "./ProgressTables";
import { progressRows } from "./progress-report";
import type { Workspace } from "./model";
import {
  NREMT_DOMAINS,
  activeTest,
  questionReview,
  setItemMeta,
  startRun,
  statusOf,
  type ChoiceFormat,
  type DomainId,
  type ItemStatus,
  type RunExtras,
  type ChoiceItem,
} from "./assessment";
import {
  DOMAIN_LABEL,
  DOMAIN_WEIGHT,
  FORMAT_LABEL,
  MOCK_MAX,
  MOCK_MIN,
  MOCK_MINUTES,
  buildAdaptive,
  buildMock,
  buildPractice,
  keepCases,
  coverage,
  distractorUsage,
  domainEvidence,
  lintItems,
  originsOf,
  placedItems,
  pool,
  type Built,
  type Placed,
} from "./emt";
import ItemMetaEditor from "./ItemMetaEditor";
import { practiceRunGlossary } from "./course-practice";
import { chapterObjectives, objectiveCandidates, objectiveLinkState, reviewedObjectiveLink } from "./emt-objectives";
import QuizRunner from "./QuizRunner";
import LearnerPractice from "./LearnerPractice";
import { runLines } from "./emt";
import { Rich } from "./ui";

type Tab = "start" | "coverage" | "items" | "evidence";
export default function QuizHub({
  w,
  change,
  openSource,
  readCitation,
  runId: routedRunId,
  reviewItemId,
  onRunChange,
  openQuestions,
  generateChapter,
  openCourse,
  browseSets,
  notify,
}: {
  w: Workspace;
  change: (w: Workspace) => void;
  openSource: (id: string, revision?: string, page?: number) => void;
  readCitation?: import("react").ComponentProps<typeof QuizRunner>["readCitation"];
  runId?: string;
  reviewItemId?: string;
  onRunChange?: (id: string) => void;
  openQuestions: () => void;
  openCourse: (id: string) => void;
  browseSets: () => void;
  notify: (message: string) => void;
  generateChapter: (chapter: number, source: import("./model").ContextItem, objective?: string) => void;
}) {
  const [resultSearch, setResultSearch] = useState("");
  const [resultLimit, setResultLimit] = useState(10);
  const [target, setTarget] = useState<"course" | "emt">("course");
  const missedCount = useMemo(() => missedQuestions(w).length, [w]);
  const [tab, setTab] = useState<Tab>("start");
  const [localRunId, setLocalRunId] = useState(activeTest(w)?.id || "");
  const runId = routedRunId ?? localRunId;
  const setRunId = onRunChange ?? setLocalRunId;
  const [error, setError] = useState("");
  const [domain, setDomain] = useState<string>("all");
  const [count, setCount] = useState(10);
  const [mode, setMode] = useState<"practice" | "test">("practice");
  const [weighting, setWeighting] = useState<
    "blueprint" | "format-mix" | "even"
  >("blueprint");
  const [minutes, setMinutes] = useState(0);
  const [forward, setForward] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [history, setHistory] = useState<"any" | "new" | "seen">("any");
  const [mockCount, setMockCount] = useState(MOCK_MAX);
  const [query, setQuery] = useState("");
  const [chapter, setChapter] = useState(1);
  const [chapterSource, setChapterSource] = useState("");
  const [objectiveId, setObjectiveId] = useState("");
  const [statusFilter, setStatusFilter] = useState<ItemStatus | "any">("any");
  const [openItem, setOpenItem] = useState("");
  const test = activeTest(w);
  const unfinished = (w.assessmentRuns || []).filter(
    (r) => r.submitted === undefined,
  );
  const mockPreview = useMemo(() => buildMock(w, mockCount), [w, mockCount]);
  const act = (fn: () => void) => {
    try {
      setError("");
      fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  function launch(
    title: string,
    kind: string,
    built: Built,
    runMode: "practice" | "test",
    timer: number,
    extras: RunExtras = {},
  ) {
    if (!built.items.length)
      throw new Error("No reviewed or verified questions match yet.");
    const items = built.items.map((p) => p.q);
    const next = startRun(
      w,
      { id: "quiz:" + kind, title, items, updated: Date.now() },
      runMode,
      items,
      timer,
      Date.now(),
      { origins: originsOf(built.items), profile: built.profile, ...extras },
    );
    change(next);
    setRunId(next.assessmentRuns!.at(-1)!.id);
  }
  if (runId && w.assessmentRuns?.some((r) => r.id === runId))
    return (
      <QuizRunner
        key={runId}
        w={w}
        runId={runId}
        glossary={practiceRunGlossary(w, w.assessmentRuns!.find((r) => r.id === runId)!.collectionId)}
        change={change}
        openSource={openSource}
        readCitation={readCitation}
        reviewItemId={reviewItemId}
        openRun={setRunId}
        exit={() => setRunId("")}
      />
    );
  const completed = (w.assessmentRuns || []).filter(r => r.submitted !== undefined && r.title.toLocaleLowerCase().includes(resultSearch.trim().toLocaleLowerCase())).sort((a,b) => b.submitted! - a.submitted!);
  const cov = coverage(w);
  const evidence = domainEvidence(w);
  const placed = placedItems(w);
  const eligible = pool(w).length;
  const shown = placed
    .filter(
      (p) =>
        (statusFilter === "any" || p.status === statusFilter) &&
        (!query || p.q.prompt.toLowerCase().includes(query.toLowerCase())),
    )
    .slice(0, 40);
  const tabs: [Tab, string][] = [
    ["start", "Start"],
    ["coverage", "Coverage"],
    ["items", "Items"],
    ["evidence", "Evidence"],
  ];
  return (
    <>
      <div className="page-top">
        <h1>Practice quizzes</h1>
        <p>
          {eligible} reviewed or verified question{eligible === 1 ? "" : "s"}{" "}
          ready. Drafts, disputed and retired items never run.
        </p>
      </div>
      <section className="panel" aria-label="Practice options">
        <label>Practice target
          <select aria-label="Practice target" value={target} onChange={(e) => { setTarget(e.target.value as "course" | "emt"); setError(""); }}>
            <option value="course">My courses and study material</option>
            <option value="emt">EMT · AAOS chapters and NREMT exam tools</option>
          </select>
        </label>
      </section>
      {error && <p role="alert" className="error">{error}</p>}
      {!!w.assessmentRuns?.some(r => r.submitted !== undefined) && <details className="panel quiz-past">
        <summary>Past quizzes and results</summary>
        <label>Find past quizzes<input type="search" value={resultSearch} onChange={e => { setResultSearch(e.target.value); setResultLimit(10); }} /></label>
        {!completed.length && <p>No completed quizzes match this search.</p>}
        <ul className="quiz-history-list">{completed.slice(0, resultLimit).map(r => {
          const lines = runLines(w,r);
          const pending = lines.filter((line) => line.pending).length;
          const graded = lines.length - pending;
          return <li key={r.id}><button onClick={() => setRunId(r.id)}>Review results: {r.title}</button><span>{r.mode === "test" ? "Test" : "Practice"}{graded > 0 && ` · ${lines.filter(l => l.correct).length} of ${graded} correct`}{pending > 0 && ` · ${pending} awaiting marks`} · {new Date(r.submitted!).toLocaleString()}</span></li>;
        })}</ul>
        {completed.length > resultLimit && <button onClick={() => setResultLimit(n => n + 10)}>Show more results</button>}
      </details>}
      {!!unfinished.length && <section className="panel" aria-label="Resume">
        <h2>Pick up where you left off</h2>
        {unfinished.map((r) => <button key={r.id} onClick={() => setRunId(r.id)}>Resume {r.title} · question {(r.position ?? 0) + 1} of {r.items.length}</button>)}
      </section>}
      {target === "course" ? <>
        <LearnerPractice w={w} blocked={!!test} launch={(title, built, kind, timer) => act(() => launch(title, "learner", built, kind, timer))} />
        <section className="panel">
          <h2>Practice your material</h2>
          <p>Use study sets for card practice. Open a course for source-linked questions and practice by objective.</p>
          <div className="row wrap">
            <button className="primary" onClick={browseSets}>Practice study sets</button>
            <button onClick={openQuestions}>{eligible ? "Open question collections" : "Create questions from material"}</button>
          </div>
          {!eligible && <p>No reviewed questions yet. You can practice a sample study set now, or create and review questions from a saved source.</p>}
        </section>
        <section className="panel" aria-label="Missed questions">
          <h2>Practice what you missed</h2>
          <p className="muted">
            {missedCount
              ? `${missedCount} question${missedCount === 1 ? "" : "s"} you missed last time, newest first. Chosen from your own attempts, not an ability estimate.`
              : "Nothing to review yet. Questions you miss in a practice run or test will appear here."}
          </p>
          <button disabled={!missedCount || !!test} onClick={() => act(() => launch("Missed questions", "missed", buildMissed(w, count), "practice", 0))}>
            Practice missed questions ({Math.min(count, missedCount)})
          </button>
        </section>
        <details className="panel">
          <summary>Your progress by collection</summary>
          <ProgressTable rows={progressRows(w, "collection")} group="collection" caption="By question collection" notify={notify} />
        </details>
        <div className="source-grid">{w.courses.map((c) => <button className="panel" key={c.id} onClick={() => openCourse(c.id)}>
          <span className="badge">{c.demo ? "Sample course" : c.subject}</span><h2>{c.title}</h2><p>Open course practice</p>
        </button>)}</div>
      </> : <>
      {!eligible && <section className="panel">
        <h2>Add reviewed EMT questions to begin</h2>
        <p>Save your course sources, create questions and review their keys before starting a quiz. Chapter and exam tools below show what will be available.</p>
        <button className="primary" onClick={openQuestions}>Create or review questions</button>
      </section>}
      <div role="tablist" aria-label="Quiz sections" className="quiz-tabs">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "nav-active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "start" && (
        <>
          <section className="panel" aria-label="Chapter practice">
            <h2>Practice by chapter</h2>
            <p>Open an AAOS chapter source, practice its reviewed questions, or draft from a saved passage. Counts do not establish objective coverage.</p>
            <label>Chapter
              <select aria-label="Practice chapter" value={chapter} onChange={(e) => { setChapter(Number(e.target.value)); setChapterSource(""); setObjectiveId(""); }}>
                {Array.from({ length: 41 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Chapter {n}</option>)}
              </select>
            </label>
            {(() => {
              const matches = pool(w, { chapters: [chapter] });
              const chapterPattern = new RegExp(`\\b(?:ch(?:apter)?[ .-]*0*${chapter})(?!\\d)`, "i");
              const savedSources = w.sources.flatMap((s) => {
                const revision = s.revisions.find((r) => r.id === s.current);
                return chapterPattern.test(s.title) && revision?.text
                  ? [{ id: s.id, revision: revision.id, title: s.title, excerpt: revision.text, page: undefined as number | undefined }]
                  : [];
              });
              const sources = [...matches.map((p) => p.q.source), ...savedSources].filter((source, i, all) => all.findIndex((v) => v.id === source.id && v.revision === source.revision && v.excerpt === source.excerpt) === i && w.sources.some((s) => s.id === source.id && s.revisions.some((r) => r.id === source.revision && r.text.includes(source.excerpt))));
              const source = sources[Number(chapterSource)] || sources[0];
              return <>
                <p>{matches.length} chapter questions ready · {new Set(matches.map((p) => p.collectionId)).size} collections. Drafts and held items are excluded.</p>
                <label>Questions per practice <input type="number" min="1" max="200" value={count} onChange={(e) => setCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /></label>
                {sources.length > 0 && <label>Chapter source <select value={chapterSource || "0"} onChange={(e) => setChapterSource(e.target.value)}>{sources.map((s, i) => <option key={i} value={String(i)}>{s.title}{s.page ? ` · page ${s.page}` : ""}</option>)}</select></label>}
                {source && <button onClick={() => openSource(source.id, source.revision, source.page)}>Read selected source</button>}{" "}
                <button disabled={!matches.length} onClick={() => act(() => launch(`Chapter ${chapter} practice`, `chapter-${chapter}`, buildPractice(w, { chapters: [chapter] }, count, "even"), "practice", 0))}>Start chapter practice (up to {count})</button>{" "}
                <button disabled={!source} onClick={() => source && generateChapter(chapter, { kind: "source", id: source.id, title: source.title, text: source.excerpt, revision: source.revision, ...(source.page ? { sourcePage: source.page } : {}) })}>Draft more from this chapter</button>
                {!source && <p className="muted">No saved source with this chapter tag or title was found. Open Learning studio to select one.</p>}
                {(() => {
                  const map = chapterObjectives(w, chapter);
                  if (!map) return <p>No extractable knowledge objectives found in a saved chapter outline. Add the course outline to the library.</p>;
                  const objective = map.objectives.find((o) => o.id === objectiveId);
                  const candidates = objective ? objectiveCandidates(objective, map.items) : [];
                  const linked = objective ? map.items.filter((p) => objectiveLinkState(p, objective, map.source.id, map.revision.id) !== "none") : [];
                  const shownItems = [...linked, ...candidates.filter((p) => !linked.some((x) => x.q.id === p.q.id))];
                  const currentLinks = objective ? linked.filter((p) => objectiveLinkState(p, objective, map.source.id, map.revision.id) === "current") : [];
                  return <section aria-label="Chapter objectives">
                    <button onClick={() => openSource(map.source.id, map.revision.id)}>Read chapter outline</button>
                    <h3>Course objectives</h3>
                    <p>From {map.source.title}, current saved revision. Text matches below are suggestions to review, not proof of coverage. Skills require observed performance. Once you save links, use this Lumen version or newer; older versions may not open the updated workspace. Backups containing links use version 4.</p>
                    <details><summary>Show chapter objective map ({map.objectives.length})</summary>
                      <ul>{map.objectives.map((o) => {
                        const countLinked = map.items.filter((p) => objectiveLinkState(p, o, map.source.id, map.revision.id) === "current").length;
                        const countStale = map.items.filter((p) => objectiveLinkState(p, o, map.source.id, map.revision.id) === "stale").length;
                        return <li key={o.id}><button onClick={() => setObjectiveId(o.id)}>{o.kind === "skill" ? "Skill" : "Knowledge"} {o.id.split("-")[1]}: {o.text}</button>{" "}<span>{o.kind === "skill" ? "Hands-on assessment" : `${countLinked} reviewed links${countStale ? `; ${countStale} need review again` : ""}`}</span></li>;
                      })}</ul>
                    </details>
                    <label>Choose an objective <select aria-label="Chapter objective" value={objectiveId} onChange={(e) => setObjectiveId(e.target.value)}>
                      <option value="">Choose an objective</option>
                      {map.objectives.map((o) => <option key={o.id} value={o.id}>{o.kind === "skill" ? "Skill" : "Knowledge"} {o.id.split("-")[1]} · {o.text.slice(0, 115)}</option>)}
                    </select></label>
                    {objective && <>
                      <p>{objective.text}</p>
                      {objective.kind === "skill" ? <p>Physical skill: practice questions cannot establish hands-on competence.</p> : <>
                        <p>{currentLinks.length} learner-reviewed question links. {candidates.length ? `${candidates.length} possible text matches need inspection.` : "No text matches found; coverage is unknown."} A link is not proof of complete coverage or mastery.</p>
                        {shownItems.length > 0 && <details><summary>Review question matches</summary><ul>{shownItems.map((p) => {
                          const state = objectiveLinkState(p, objective, map.source.id, map.revision.id);
                          return <li key={p.q.id}><strong>{state === "current" ? "Linked" : state === "stale" ? "Changed: review again" : "Suggested"}</strong> · {p.q.prompt} <span className="muted">({p.collection})</span>{" "}
                            <details><summary>Inspect question, key and source</summary>
                              {p.q.case && <p>Case: {p.q.case.text}</p>}
                              <ul>{p.q.options.map((o) => <li key={o.id}>{o.id}: {o.text} · {o.rationale}</li>)}</ul>
                              {p.q.rows && <ul>{p.q.rows.map((r) => <li key={r.id}>{r.id}: {r.text} · {r.rationale}</li>)}</ul>}
                              <p>Key: {p.q.key.join(", ")}. Explanation: {p.q.explanation}</p>
                              <p>Question source: {p.q.source.title}, revision {p.q.source.revision}</p>
                              <details><summary>Read bound question source passage</summary><p>{p.q.source.excerpt}</p></details>
                            </details>
                            <button onClick={() => act(() => {
                              const old = p.q.meta?.objectiveLinks || [];
                              const rest = old.filter((x) => x.sourceId !== map.source.id || x.objectiveId !== objective.id);
                              const next = state === "current" ? rest : [...rest, reviewedObjectiveLink(p, objective, map.source.id, map.revision.id)];
                              change(setItemMeta(w, p.q.id, { objectiveLinks: next }));
                            })}>{state === "current" ? "Remove link" : "I reviewed this match"}</button>
                          </li>;
                        })}</ul></details>}
                        <button disabled={!currentLinks.length} onClick={() => act(() => {
                          const base = buildPractice(w, { chapters: [chapter] }, count, "even");
                          launch(`Chapter ${chapter} objective practice`, `chapter-${chapter}-objective`, { ...base, items: currentLinks.slice(0, count) }, "practice", 0);
                        })}>Practice reviewed links</button>{" "}
                        <button onClick={() => {
                          const sourceText = map.revision.text;
                          const position = sourceText.indexOf(objective.text.slice(0, 50));
                          const start = Math.max(0, position < 0 ? 0 : position - 2500);
                          generateChapter(chapter, { kind: "source", id: map.source.id, revision: map.revision.id, title: map.source.title, text: sourceText.slice(start, start + 12000) }, objective.text);
                        }}>Draft for this objective</button><p className="muted">Review and adjust the selected source passage in Learning studio before generating. The default is a short excerpt, not proof it supports the whole objective.</p>
                      </>}
                    </>}
                  </section>;
                })()}
              </>;
            })()}
          </section>
          <section className="panel">
            <h2>Quick quiz</h2>
            <div className="quiz-form">
              <label>
                Domain
                <select
                  aria-label="Quiz domain"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value as any)}
                >
                  <option value="all">
                    All NREMT domains (blueprint weighted)
                  </option>
                  {NREMT_DOMAINS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.low}–{d.high}%)
                    </option>
                  ))}
                  <option value="virginia">
                    Virginia and course-final items
                  </option>
                  {!!w.questionCollections?.length && (
                    <optgroup label="One collection">
                      {w.questionCollections.map((c) => (
                        <option key={c.id} value={"collection:" + c.id}>
                          {c.title} ({c.items.length})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <label>
                Questions
                <input
                  type="number"
                  min="1"
                  max="200"
                  aria-label="Quiz length"
                  value={count}
                  onChange={(e) =>
                    setCount(Math.max(1, Number(e.target.value)))
                  }
                />
              </label>
              <label>
                Mix
                <select
                  aria-label="Quiz mix"
                  value={weighting}
                  onChange={(e) => setWeighting(e.target.value as any)}
                >
                  <option value="blueprint">NREMT domain weights</option>
                  <option value="format-mix">
                    Training format mix (45/25/15/8/7)
                  </option>
                  <option value="even">Even across what exists</option>
                </select>
              </label>
              <label>
                Which questions
                <select aria-label="Which questions" value={history} onChange={(e) => setHistory(e.target.value as "any" | "new" | "seen")}>
                  <option value="any">All questions</option>
                  <option value="new">Not tried yet</option>
                  <option value="seen">Tried before</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  aria-label="Starred only"
                  checked={starredOnly}
                  onChange={(e) => setStarredOnly(e.target.checked)}
                />
                Starred only ({pool(w, { starred: true }).length} ready)
              </label>
              <fieldset>
                <legend>Feedback</legend>
                <label className="check">
                  <input
                    type="radio"
                    name="quiz-mode"
                    checked={mode === "practice"}
                    onChange={() => setMode("practice")}
                  />
                  Instant: check each answer, see why
                </label>
                <label className="check">
                  <input
                    type="radio"
                    name="quiz-mode"
                    checked={mode === "test"}
                    disabled={!!test}
                    onChange={() => setMode("test")}
                  />
                  Exam: answers and rationales after submit
                </label>
              </fieldset>
              {mode === "test" && (
                <>
                  <label>
                    Time limit, minutes (0 = none)
                    <input
                      type="number"
                      min="0"
                      max="600"
                      aria-label="Time limit"
                      value={minutes}
                      onChange={(e) =>
                        setMinutes(Math.max(0, Number(e.target.value)))
                      }
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={forward}
                      onChange={(e) => setForward(e.target.checked)}
                    />
                    No going back after Next
                  </label>
                </>
              )}
            </div>
            <button disabled={!eligible || !!test}
              className="primary"
              onClick={() =>
                act(() => {
                  const va = domain === "virginia";
                  const col = domain.startsWith("collection:")
                    ? domain.slice(11)
                    : "";
                  const built: Built = va
                    ? {
                        short: 0,
                        notes: [],
                        profile: {
                          kind: "custom",
                          scored: false,
                          reviewedFallbacks: 0,
                          note: "Virginia and course-final",
                        },
                        items: keepCases(
                          w,
                          placedItems(w)
                            .filter(
                              (p) =>
                                (!starredOnly || !!p.q.meta?.starred) &&
                                (p.jurisdiction === "virginia" ||
                                  p.target === "course-final") &&
                                (p.status === "reviewed" ||
                                  p.status === "verified"),
                            )
                            .slice(0, count),
                        ),
                      }
                    : col
                      ? buildPractice(
                          w,
                          { collectionId: col, starred: starredOnly, history },
                          count,
                          "even",
                        )
                      : buildPractice(
                          w,
                          domain === "all"
                            ? { nremtOnly: true, starred: starredOnly, history }
                            : {
                                domains: [domain as DomainId],
                                nremtOnly: true,
                                starred: starredOnly,
                                history,
                              },
                          count,
                          weighting,
                        );
                  launch(
                    domain === "all"
                      ? "Mixed domains"
                      : domain === "virginia"
                        ? "Virginia and course final"
                        : col
                          ? w.questionCollections!.find((c) => c.id === col)!
                              .title
                          : DOMAIN_LABEL[domain as DomainId],
                    String(domain),
                    built,
                    mode,
                    mode === "test" ? minutes : 0,
                    mode === "test" && forward ? { nav: "forward" } : {},
                  );
                })
              }
            >
              Start quiz
            </button>
          </section>
          <section className="panel">
            <h2>Targeted practice</h2>
            <p className="muted">
              Picks questions you missed, reviews that are due and thin domains.
              It is a targeting rule from your own history, not an ability
              estimate.
            </p>
            <button disabled={!eligible || !!test}
              onClick={() =>
                act(() =>
                  launch(
                    "Targeted practice",
                    "weak",
                    buildAdaptive(w, { nremtOnly: true }, count),
                    "practice",
                    0,
                  ),
                )
              }
            >
              Start targeted practice ({count})
            </button>
            <button disabled={!eligible || !!test}
              onClick={() =>
                act(() => {
                  const due = pool(w).filter(
                    (p) =>
                      questionReview(w, p.q).isDue &&
                      (w.questionAttempts || []).some(
                        (a) => a.snapshot.id === p.q.id,
                      ),
                  );
                  launch(
                    "Due review",
                    "due",
                    {
                      items: keepCases(w, due.slice(0, count)),
                      short: 0,
                      notes: [],
                      profile: {
                        kind: "due",
                        scored: false,
                        reviewedFallbacks: 0,
                      },
                    },
                    "practice",
                    0,
                  );
                })
              }
            >
              Review what is due
            </button>
          </section>
          <section className="panel">
            <h2>Timed mock exam</h2>
            <p className="muted">
              {MOCK_MIN}–{MOCK_MAX} items in {MOCK_MINUTES} minutes, weighted by
              the NREMT test plan. Scored items are all or nothing. National,
              NREMT-targeted items only; drafts, disputed, retired and Virginia
              items are left out. No going back.
            </p>
            <label>
              Items
              <input
                type="number"
                min={MOCK_MIN}
                max={MOCK_MAX}
                aria-label="Mock exam length"
                value={mockCount}
                onChange={(e) => setMockCount(Number(e.target.value))}
              />
            </label>
            <ul
              className="quiz-facts"
              aria-label="Mock exam readiness of the bank"
            >
              <li>{mockPreview.items.length} questions can be drawn now</li>
              <li>
                {mockPreview.verified} verified,{" "}
                {mockPreview.profile.reviewedFallbacks} reviewed fallbacks
              </li>
              {mockPreview.excludedShape > 0 && (
                <li>
                  {mockPreview.excludedShape} multiple-response item(s) left
                  out: not 2 of 5 or 3 of 6
                </li>
              )}
              {mockPreview.thin.length > 0 && (
                <li>
                  Thin:{" "}
                  {mockPreview.thin.map((d) => DOMAIN_LABEL[d]).join(", ")}
                </li>
              )}
              {mockPreview.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <button
              className="primary"
              disabled={!!test || mockPreview.items.length < MOCK_MIN}
              onClick={() =>
                act(() =>
                  launch(
                    "Mock exam",
                    "mock",
                    mockPreview,
                    "test",
                    MOCK_MINUTES,
                    { nav: "forward" },
                  ),
                )
              }
            >
              Start mock exam ({mockPreview.items.length})
            </button>
            {test && (
              <p className="muted">
                An exam is already open. Resume and submit it first.
              </p>
            )}
          </section>
          <p>
            <button onClick={openQuestions}>
              Manage collections, drafts and imports
            </button>
          </p>
        </>
      )}
      {tab === "coverage" && (
        <section className="panel" aria-label="Coverage">
          <h2>Blueprint coverage</h2>
          <p className="muted">
            Counts of questions, not a readiness score. Virginia and
            course-final-only items are listed apart and never count toward
            NREMT coverage.
          </p>
          <table className="quiz-table">
            <caption>NREMT domains</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Exam weight</th>
                <th scope="col">Verified</th>
                <th scope="col">Reviewed</th>
                <th scope="col">Other</th>
              </tr>
            </thead>
            <tbody>
              {NREMT_DOMAINS.map((d) => (
                <tr key={d.id}>
                  <th scope="row">{d.label}</th>
                  <td>
                    {d.low}–{d.high}%
                  </td>
                  <td>{cov.byDomain[d.id].verified}</td>
                  <td>{cov.byDomain[d.id].reviewed}</td>
                  <td>{cov.byDomain[d.id].other}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">No domain set</th>
                <td>—</td>
                <td>{cov.untagged.verified}</td>
                <td>{cov.untagged.reviewed}</td>
                <td>{cov.untagged.other}</td>
              </tr>
              <tr>
                <th scope="row">Virginia (outside NREMT)</th>
                <td>—</td>
                <td>{cov.virginia.verified}</td>
                <td>{cov.virginia.reviewed}</td>
                <td>{cov.virginia.other}</td>
              </tr>
              <tr>
                <th scope="row">Course final only</th>
                <td>—</td>
                <td>{cov.courseFinalOnly.verified}</td>
                <td>{cov.courseFinalOnly.reviewed}</td>
                <td>{cov.courseFinalOnly.other}</td>
              </tr>
            </tbody>
          </table>
          <table className="quiz-table">
            <caption>Formats</caption>
            <thead>
              <tr>
                <th scope="col">Format</th>
                <th scope="col">Verified</th>
                <th scope="col">Reviewed</th>
                <th scope="col">Other</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(cov.byFormat) as ChoiceFormat[]).map((f) => (
                <tr key={f}>
                  <th scope="row">{FORMAT_LABEL[f]}</th>
                  <td>{cov.byFormat[f].verified}</td>
                  <td>{cov.byFormat[f].reviewed}</td>
                  <td>{cov.byFormat[f].other}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Domain by AAOS chapter</h3>
          {NREMT_DOMAINS.map((d) => {
            const cells = [...cov.grid]
              .filter(([k]) => k.startsWith(d.id + "|"))
              .map(([k, v]) => [Number(k.split("|")[1]), v] as const)
              .sort((a, b) => a[0] - b[0]);
            return (
              <p key={d.id}>
                <strong>{d.label}:</strong>{" "}
                {cells.length
                  ? cells
                      .map(([ch, v]) => `ch ${ch}: ${v.verified + v.reviewed}`)
                      .join(" · ")
                  : "no chapter-tagged questions"}
              </p>
            );
          })}
          {!!cov.unverifiable.length && (
            <div className="warning" role="note">
              <strong>Unverifiable.</strong> Missing facts are not counted as
              covered:
              <ul>
                {cov.unverifiable.map((u) => (
                  <li key={u.field}>
                    {u.count} NREMT item(s) have no {u.field}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="muted">
            {cov.drafts} draft question(s) wait in authoring drafts and are not
            counted.
          </p>
          <p className="muted">
            Blueprint midpoints used for sampling:{" "}
            {NREMT_DOMAINS.map((d) => `${DOMAIN_WEIGHT[d.id]}`).join(" / ")}{" "}
            (sum 99, normalized when drawing).
          </p>
        </section>
      )}
      {tab === "items" && (
        <section className="panel" aria-label="Items">
          <h2>Item status and audit</h2>
          <p className="muted">
            Promote, dispute or retire here. History and review schedules do not
            change when status changes.
          </p>
          <div className="row wrap">
            <label>
              Search
              <input
                aria-label="Search questions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label>
              Status
              <select
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
              >
                <option value="any">Any status</option>
                {(["reviewed", "verified", "disputed", "retired"] as const).map(
                  (s) => (
                    <option key={s}>{s}</option>
                  ),
                )}
              </select>
            </label>
          </div>
          {shown.map((p) =>
            itemRow(p, openItem === p.q.id, () =>
              setOpenItem(openItem === p.q.id ? "" : p.q.id),
            ),
          )}
          {!placed.length && <p>No accepted questions yet.</p>}
          {placed.length > shown.length && (
            <p className="muted">Showing {shown.length}. Search to narrow.</p>
          )}
          <h3>Advisory checks across accepted questions</h3>
          <ul>
            {lintItems(placed.map((p) => p.q))
              .slice(0, 25)
              .map((f, i) => (
                <li key={i}>{f.message}</li>
              ))}
          </ul>
        </section>
      )}
      {tab === "evidence" && (
        <section className="panel" aria-label="Evidence">
          <h2>What your history shows</h2>
          <p className="muted">
            Separate claims, each with its own denominator. No readiness number
            or pass prediction: one learner cannot calibrate item difficulty.
          </p>
          <table className="quiz-table">
            <caption>By NREMT domain</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Questions seen</th>
                <th scope="col">Correct of attempts</th>
                <th scope="col">Sittings</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {evidence.map((e) => (
                <tr key={e.domain}>
                  <th scope="row">{DOMAIN_LABEL[e.domain]}</th>
                  <td>
                    {e.seenItems} of {e.items}
                  </td>
                  <td>
                    {e.correct} of {e.attempts}
                  </td>
                  <td>{e.sittings}</td>
                  <td>{e.band}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ProgressTable rows={progressRows(w, "chapter")} group="chapter" caption="By AAOS chapter" notify={notify} />
          <ProgressTable rows={progressRows(w, "collection")} group="collection" caption="By question collection" notify={notify} />
          <h3>Options nobody has chosen (single learner)</h3>
          {(() => {
            const rows = placed
              .map((p) => ({ p, u: distractorUsage(w, p.q) }))
              .filter((x) => x.u.attempts > 0);
            if (!rows.length) return <p>No attempts yet.</p>;
            return rows.slice(0, 30).map(({ p, u }) => (
              <p key={p.q.id}>
                <strong>{p.q.prompt.slice(0, 80)}</strong> · {u.attempts}{" "}
                attempts ·{" "}
                {u.assessed
                  ? u.rows
                      .filter((r) => !r.key && r.chosen === 0)
                      .map((r) => r.text)
                      .join(", ") || "every distractor was chosen at least once"
                  : "unassessed under 5 attempts"}
              </p>
            ));
          })()}
        </section>
      )}
      </>}
    </>
  );
  function itemRow(p: Placed, open: boolean, toggle: () => void) {
    const q: ChoiceItem = p.q;
    return (
      <article className="quiz-item" key={p.q.id}>
        <div className="row between wrap">
          <div>
            <Rich
              text={
                q.prompt.length > 160 ? q.prompt.slice(0, 160) + "…" : q.prompt
              }
            />
            <p className="muted small">
              {statusOf(q)} · {FORMAT_LABEL[q.format]} ·{" "}
              {p.domain ? DOMAIN_LABEL[p.domain] : "no domain"} ·{" "}
              {p.jurisdiction}
              {q.meta?.audit?.accuracy === "conflicts"
                ? " · conflict noted"
                : ""}
            </p>
          </div>
          <button aria-expanded={open} onClick={toggle}>
            {open ? "Close" : "Review item"}
          </button>
        </div>
        {open && (
          <ItemMetaEditor
            q={q}
            edit={(meta) => act(() => change(setItemMeta(w, q.id, meta, true)))}
          />
        )}
      </article>
    );
  }
}

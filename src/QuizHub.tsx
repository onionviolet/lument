import type { Refusable } from "./useWorkspace";
import { isAgentChecked } from "./agent-checked";
import { QuestionTypeExplorer, typePracticeScope } from "./QuestionTypeExplorer";
import { completedQuizHistory } from "./quiz-unmarked-history";
import { ANNOTATION_PAGE_SIZE, findQuizAnnotations } from "./quiz-annotation-search";
import ResumeQuizzes from "./ResumeQuizzes";
import QuestionOptionAudit from "./QuestionOptionAudit";
import EMTReportLead from "./EMTReportLead";
import ExamProfiles from "./ExamProfiles";
import { EMT_CHOICE } from "./exam-profile";
import { profileForChoice } from "./exam-profile-emt";
import RehearsalPanel from "./RehearsalPanel";
import ProfileViews from "./ProfileViews";
import { useEffect, useMemo, useRef, useState } from "react";
import { readQuizHubSetup, writeQuizHubSetup } from "./quiz-hub-setup";
import type { PracticeHistory } from "./quiz-history";
import { QuestionPager, questionPageStart } from "./QuestionPager";
import { useClock } from "./useCountdown";
import { buildDueQuestions, scheduledQuestions } from "./weak-spots";
import ProgressTable from "./ProgressTables";
import { progressRows } from "./progress-report";
import type { Workspace } from "./model";
import {
  NREMT_DOMAINS,
  activeTest,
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
import { chapterPracticeMaterials, objectiveCandidates, objectiveLinkState, reviewedObjectiveLink } from "./emt-objectives";
import QuizRunner, { clearUnmarkedQuizReview, prepareUnmarkedQuizReview } from "./QuizRunner";
import LearnerPractice from "./LearnerPractice";
import QuizStarts from "./QuizStarts";

const customizeKey = "lumen.quiz-customize.v1";
const readCustomize = () => { try { return sessionStorage.getItem(customizeKey) === "1"; } catch { return false; } };
import { runLines } from "./emt";
import { Rich } from "./ui";

type Tab = "start" | "coverage" | "items" | "evidence";
const itemsPerPage = 40;
export default function QuizHub({
  w,
  change,
  openSource,
  readCitation,
  runId: routedRunId,
  reviewItemId,
  exitLabel,
  onRunChange,
  openQuestions,
  generateChapter,
  openCourse,
  browseSets,
  notify,
}: {
  w: Workspace;
  change: (w: Workspace) => Refusable;
  openSource: (id: string, revision?: string, page?: number) => void;
  readCitation?: import("react").ComponentProps<typeof QuizRunner>["readCitation"];
  runId?: string;
  reviewItemId?: string;
  exitLabel?: string;
  onRunChange?: (id: string, itemId?: string) => void;
  openQuestions: () => void;
  openCourse: (id: string) => void;
  browseSets: () => void;
  notify: (message: string) => void;
  generateChapter: (chapter: number, source: import("./model").ContextItem, objective?: string) => void;
}) {
  const [initialSetup] = useState(() => readQuizHubSetup(w));
  const [historyOpen, setHistoryOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(readCustomize);
  const [reportOpen, setReportOpen] = useState(false);
  const [coverageDetails, setCoverageDetails] = useState(false);
  const [evidenceDetails, setEvidenceDetails] = useState(false);
  const [optionAudit, setOptionAudit] = useState(false);
  const quickQuizHeading = useRef<HTMLHeadingElement>(null);
  const [resultSearch, setResultSearch] = useState("");
  const [resultLimit, setResultLimit] = useState(10);
  const [awaitingMarkOnly, setAwaitingMarkOnly] = useState(false);
  const [annotationsOpen, setAnnotationsOpen] = useState(false);
  const [annotationSearch, setAnnotationSearch] = useState("");
  const [annotationPage, setAnnotationPage] = useState(0);
  const [localReviewItemId, setLocalReviewItemId] = useState<string>();
  const effectiveReviewItemId = reviewItemId ?? localReviewItemId;
  const [choice, setChoice] = useState(initialSetup.target);
  // The EMT profile keeps the chapter, blueprint and mock exam tools it had as a
  // Practice target. Any other profile, or none, uses the general course view.
  const target: "course" | "emt" = choice === EMT_CHOICE ? "emt" : "course";
  const profile = useMemo(() => profileForChoice(w, choice), [w.examProfiles, choice]);
  const [tab, setTab] = useState<Tab>(initialSetup.tab);
  const [localRunId, setLocalRunId] = useState(activeTest(w)?.id || "");
  const runId = routedRunId ?? localRunId;
  const currentRun = runId ? w.assessmentRuns?.find(run => run.id === runId) : undefined;
  const inRunner = !!currentRun;
  const collectionId = currentRun?.collectionId;
  const glossary = useMemo(() => collectionId ? practiceRunGlossary(w, collectionId) : undefined,
    [collectionId, w.courses, w.sources, w.sets, w.notes]);
  const schedule = useMemo(() => inRunner ? [] : scheduledQuestions(w, target === "emt"), [w, target, inRunner]);
  const now = useClock(30_000, schedule.length > 0);
  const due = schedule.filter(row => row.due <= now);
  const nextDue = schedule[due.length]?.due;
  function setRunId(id: string, itemId?: string, unmarked = false) {
    if (unmarked && itemId) prepareUnmarkedQuizReview(id, itemId); else clearUnmarkedQuizReview();
    setLocalReviewItemId(itemId);
    if (onRunChange) onRunChange(id, itemId); else setLocalRunId(id);
  }
  const [error, setError] = useState("");
  const [domain, setDomain] = useState<string>(initialSetup.domain);
  const [count, setCount] = useState(initialSetup.count);
  const validLength = Number.isInteger(count) && count >= 1 && count <= 200;
  const dueBatchSize = Math.min(due.length, target === "emt" ? (validLength ? Math.min(100, count) : 0) : 10);
  const [mode, setMode] = useState<"practice" | "test">(initialSetup.mode);
  const [weighting, setWeighting] = useState<
    "blueprint" | "format-mix" | "even"
  >(initialSetup.weighting);
  const [minutes, setMinutes] = useState(initialSetup.minutes);
  const [forward, setForward] = useState(initialSetup.forward);
  const [starredOnly, setStarredOnly] = useState(initialSetup.starredOnly);
  const [history, setHistory] = useState<PracticeHistory>(initialSetup.history);
  const [mockCount, setMockCount] = useState(initialSetup.mockCount);
  const [query, setQuery] = useState("");
  const [itemPage, setItemPage] = useState(0);
  const itemsHeading = useRef<HTMLHeadingElement>(null);
  const [chapter, setChapter] = useState(initialSetup.chapter);
  const [mapOpen, setMapOpen] = useState(false);
  const [chapterSource, setChapterSource] = useState("");
  const [objectiveId, setObjectiveId] = useState("");
  const [statusFilter, setStatusFilter] = useState<ItemStatus | "any">("any");
  const [openItem, setOpenItem] = useState("");
  useEffect(() => {
    if (inRunner) return;
    writeQuizHubSetup({ target: choice, tab, chapter, domain, count, mode, minutes, weighting, history, starredOnly, forward, mockCount });
  }, [inRunner, choice, tab, chapter, domain, count, mode, minutes, weighting, history, starredOnly, forward, mockCount]);
  const needsInventory = !inRunner && target === "emt" && (tab === "items" || tab === "evidence");
  const placed = useMemo(() => needsInventory ? placedItems(w) : [], [w, needsInventory]);
  const eligible = useMemo(() => inRunner ? 0 : pool(w).length, [w, inRunner]);
  const audits = useMemo(() => tab === "items" ? lintItems(placed.map(p => p.q), 25) : [], [tab, placed]);
  const filteredItems = useMemo(() => {
    const search = query.trim().toLowerCase();
    return tab === "items" ? placed.filter(p =>
      (statusFilter === "any" || p.status === statusFilter) && (!search || p.q.prompt.toLowerCase().includes(search))
    ) : [];
  }, [tab, placed, query, statusFilter]);
  const firstItem = questionPageStart(itemPage, filteredItems.length, itemsPerPage);
  const shown = filteredItems.slice(firstItem, firstItem + itemsPerPage);
  function itemNavigation(atEnd = false) {
    return <QuestionPager label={atEnd ? "Question list pages, bottom" : "Question list pages"}
      first={firstItem} total={filteredItems.length} size={itemsPerPage} onPage={page => {
        setItemPage(page);
        setOpenItem("");
        if (atEnd) itemsHeading.current?.focus();
      }} />;
  }
  const test = activeTest(w);
  const unfinished = useMemo(() => inRunner ? [] : (w.assessmentRuns ?? [])
    .filter(run => run.submitted === undefined).sort((a, b) => b.started - a.started), [inRunner, w.assessmentRuns]);
  const unfinishedDue = unfinished.find(run => run.mode === "practice" && run.collectionId === "quiz:due");
  const needsMock = !inRunner && target === "emt" && tab === "start";
  const material = useMemo(() => needsMock ? chapterPracticeMaterials(w, chapter) : undefined, [needsMock, w.questionCollections, w.sources, chapter]);
  const nationalPoolSize = useMemo(() => needsMock ? pool(w, { nremtOnly: true, domains: NREMT_DOMAINS.map(d => d.id) }).length : 0, [w, needsMock]);
  const targetedCount = validLength ? Math.min(nationalPoolSize, count) : 0;
  const validMock = Number.isInteger(mockCount) && mockCount >= MOCK_MIN && mockCount <= MOCK_MAX;
  const validTimer = mode !== "test" || (Number.isFinite(minutes) && minutes >= 0 && minutes <= 600);
  const selectedCollection = domain.startsWith("collection:")
    ? w.questionCollections?.find(c => c.id === domain.slice("collection:".length)) : undefined;
  const customQuiz = useMemo((): Built | undefined => {
    if (!needsMock || !validLength) return;
    const filters = { starred: starredOnly, history };
    if (domain === "virginia") {
      const matches = pool(w, filters).filter(p => p.jurisdiction === "virginia" || p.target === "course-final");
      const items = keepCases(w, matches.slice(0, count));
      return { items, short: count - items.length, notes: [],
        profile: { kind: "custom", scored: false, reviewedFallbacks: items.filter(p => p.status === "reviewed").length, note: "Virginia and course-final" } };
    }
    if (selectedCollection) return buildPractice(w, { ...filters, collectionId: selectedCollection.id }, count, "even");
    if (domain.startsWith("collection:")) return;
    return buildPractice(w, { ...filters, nremtOnly: true, domains: domain === "all" ? NREMT_DOMAINS.map(d => d.id) : [domain as DomainId] }, count, weighting);
  }, [w, needsMock, validLength, domain, selectedCollection, starredOnly, history, count, weighting]);
  const mockPreview = useMemo(() => needsMock ? buildMock(w, mockCount) : undefined, [w, mockCount, needsMock]);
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
    if (change(next) === false) return;
    setRunId(next.assessmentRuns!.at(-1)!.id);
  }
  const completed = useMemo(() => {
    if (!historyOpen || inRunner) return [];
    return completedQuizHistory(w, resultSearch, awaitingMarkOnly);
  }, [w.assessmentRuns, w.questionAttempts, resultSearch, historyOpen, inRunner, awaitingMarkOnly]);
  const annotationResults = useMemo(() => historyOpen && annotationsOpen && !inRunner
    ? findQuizAnnotations(w, annotationSearch, annotationPage) : { total: 0, first: 0, matches: [] },
    [w.assessmentRuns, historyOpen, annotationsOpen, inRunner, annotationSearch, annotationPage]);
  const collectionReport = useMemo(() =>
    !inRunner && ((target === "course" && reportOpen) || (target === "emt" && tab === "evidence" && evidenceDetails))
      ? progressRows(w, "collection") : [], [w, inRunner, target, reportOpen, tab, evidenceDetails]);
  const explorerRun = typePracticeScope(currentRun?.collectionId);
  const [returnFormat, setReturnFormat] = useState<typeof explorerRun>();
  if (currentRun)
    return (
      <QuizRunner
        key={`${currentRun.id}/${effectiveReviewItemId ?? ""}`}
        w={w}
        runId={currentRun.id}
        glossary={glossary}
        change={change}
        openSource={openSource}
        readCitation={readCitation}
        reviewItemId={effectiveReviewItemId}
        exitLabel={explorerRun?.scope === "emt" ? "Back to examples" : exitLabel}
        leaveLabel={explorerRun?.scope === "emt" ? "Back to examples" : undefined}
        openRun={setRunId}
        exit={() => {
          if (explorerRun?.scope === "emt") {
            setChoice(EMT_CHOICE);
            setTab("start");
            setReturnFormat(explorerRun);
          }
          setRunId("");
        }}
      />
    );
  function chooseReviewedQuestions(nextDomain: "all" | DomainId, nextHistory: PracticeHistory) {
    setDomain(nextDomain); setHistory(nextHistory); setStarredOnly(false);
    setCount(10); setWeighting("even"); setMode("practice"); setMinutes(0); setForward(false);
    setError(""); setTab("start");
    requestAnimationFrame(() => quickQuizHeading.current?.focus());
  }
  const cov = tab === "coverage" ? coverage(w) : undefined;
  const tabs: [Tab, string][] = [
    ["start", "Start"],
    ["coverage", "Coverage"],
    ["items", "Items"],
    ["evidence", "Evidence"],
  ];
  return (
    <>
      <div className="page-top">
        <h1 className="workspace-title">Questions</h1>
        <p>
          {eligible} reviewed or verified question{eligible === 1 ? "" : "s"}{" "}
          ready. Drafts, disputed and retired items never run.
        </p>
      </div>
      <ExamProfiles w={w} change={change} choice={choice} blocked={!!test}
        choose={(next) => { setChoice(next); setError(""); }} />
      {profile && !profile.preset && <RehearsalPanel w={w} profile={profile} blocked={!!test}
        launch={(title, built, minutes) => act(() => launch(title, "rehearsal", built, "test", minutes))} />}
      {profile && !profile.preset && <ProfileViews key={profile.id} w={w} profile={profile} openQuestions={openQuestions} />}
      {error && <p role="alert" className="error">{error}</p>}
      <ResumeQuizzes runs={unfinished} resume={setRunId} />
      {!!w.assessmentRuns?.some(r => r.submitted !== undefined) && <details className="panel quiz-past" open={historyOpen} onToggle={e => setHistoryOpen(e.currentTarget.open)}>
        <summary>Past quizzes and results</summary>
        {historyOpen && <>
        <label>Find past quizzes<input type="search" value={resultSearch} onChange={e => { setResultSearch(e.target.value); setResultLimit(10); }} /></label>
        <label className="check"><input type="checkbox" checked={awaitingMarkOnly} onChange={event => { setAwaitingMarkOnly(event.target.checked); setResultLimit(10); }} />Awaiting my mark</label>
        {!completed.length && <p role="status">{awaitingMarkOnly ? "No completed quizzes awaiting your mark match this search." : "No completed quizzes match this search."}</p>}
        <ul className="quiz-history-list">{completed.slice(0, resultLimit).map(r => {
          const lines = runLines(w,r);
          const pending = lines.filter((line) => line.pending).length;
          const graded = lines.length - pending;
          return <li key={r.id}><button onClick={() => setRunId(r.id)}>Review results: {r.title}</button>{pending > 0 && <button onClick={() => setRunId(r.id, lines.find(line => line.pending)!.q.id, true)} aria-label={`Review unmarked answers: ${r.title}`}>Review unmarked answers ({pending})</button>}<span>{r.mode === "test" ? "Test" : "Practice"}{graded > 0 && ` · ${lines.filter(l => l.correct).length} of ${graded} correct`}{pending > 0 && ` · ${pending} awaiting marks`} · {new Date(r.submitted!).toLocaleString()}</span></li>;
        })}</ul>
        {completed.length > resultLimit && <button onClick={() => setResultLimit(n => n + 10)}>Show more results</button>}
        <details open={annotationsOpen} onToggle={event => setAnnotationsOpen(event.currentTarget.open)}>
          <summary>Find saved question notes and passages</summary>
          {annotationsOpen && <section aria-label="Saved question annotations">
            <p>Search your notes, highlights and underlines in completed quizzes. Question text and answer keys are not searched. Title search above stays separate.</p>
            <label>Find saved annotations<input type="search" maxLength={200} value={annotationSearch} onChange={event => { setAnnotationSearch(event.target.value); setAnnotationPage(0); }} /></label>
            <p role="status">{annotationResults.total ? `${annotationResults.first + 1} to ${annotationResults.first + annotationResults.matches.length} of ${annotationResults.total} annotated questions` : "No saved question annotations match this search."}</p>
            <ul className="quiz-history-list">{annotationResults.matches.map(match => <li key={JSON.stringify([match.runId, match.itemId])}>
              <button type="button" onClick={() => setRunId(match.runId, match.itemId)}>Open saved question {match.question}: {match.title}</button>
              <p>{match.prompt}</p>
              <ul>{match.annotations.map((annotation, index) => <li key={index}><strong>{annotation.kind}:</strong> {annotation.text}</li>)}</ul>
              {match.annotationCount > 3 && <p className="muted small">More matching annotations are available in the saved question.</p>}
            </li>)}</ul>
            <QuestionPager label="Saved annotation pages" first={annotationResults.first} total={annotationResults.total} size={ANNOTATION_PAGE_SIZE} onPage={setAnnotationPage} />
          </section>}
        </details>
        </>}
      </details>}
      {target === "emt" && (schedule.length > 0 || unfinishedDue) && <section className="panel" aria-label="Scheduled question review">
        <h2>Scheduled question review</h2>
        {unfinishedDue ? <button onClick={() => setRunId(unfinishedDue.id)}>Continue scheduled review</button> : due.length ? <>
          <p>{due.length} {due.length === 1 ? "question is" : "questions are"} due. Start with the oldest due question.</p>
          <button disabled={!dueBatchSize || !!test} onClick={() => act(() => {
            launch("Due review", "due", buildDueQuestions(w, dueBatchSize, now, target === "emt"), "practice", 0);
          })}>Review due questions ({dueBatchSize})</button>
        </> : <p>Next question review is due {new Date(nextDue!).toLocaleString()}.</p>}
      </section>}
      {target === "course" ? <>
        <QuizStarts w={w} now={now} blocked={!!test} unfinishedDue={unfinishedDue?.id} continueDue={id => setRunId(id)}
          openQuestions={openQuestions} browseSets={browseSets}
          launch={start => act(() => start.build && launch(start.title, start.kind, start.build(), "practice", 0))} />
        <details className="panel quiz-customize" open={customizeOpen} onToggle={e => {
          const open = e.currentTarget.open;
          setCustomizeOpen(open);
          try { sessionStorage.setItem(customizeKey, open ? "1" : ""); } catch { /* Open state is a convenience. */ }
        }}>
          <summary>Customize: choose course, topic, format and length</summary>
          <LearnerPractice w={w} blocked={!!test} launch={(title, built, kind, timer, courseId) =>
            act(() => launch(title, courseId ? `learner-course:${courseId}` : "learner", built, kind, timer))} />
        </details>
        <details className="panel" open={reportOpen} onToggle={e => setReportOpen(e.currentTarget.open)}>
          <summary>Your progress by collection</summary>
          <ProgressTable rows={collectionReport} group="collection" caption="By question collection" />
        </details>
        <div className="source-grid">{w.courses.map((c) => <button className="panel" key={c.id} onClick={() => openCourse(c.id)}>
          <span className="badge">{c.demo ? "Sample course" : c.subject}</span><h2>{c.title}</h2><p>Open course practice</p>
        </button>)}</div>
      </> : <>
      {!eligible && tab !== "coverage" && tab !== "evidence" && <section className="panel">
        <h2>Add reviewed EMT questions to begin</h2>
        <p>Save your course sources, create questions and review their keys before starting a quiz. Chapter and exam tools below show what will be available.</p>
        <button className="primary" onClick={openQuestions}>Create or review questions</button>
      </section>}
      <div role="tablist" aria-label="Quiz sections" className="quiz-tabs workspace-tabs">
        {tabs.map(([id, label], index) => (
          <button
            key={id}
            role="tab"
            id={`emt-tab-${id}`}
            aria-controls="emt-section-panel"
            tabIndex={tab === id ? 0 : -1}
            onKeyDown={event => {
              const nextIndex = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0, End: tabs.length - 1,
              }[event.key];
              if (nextIndex === undefined) return;
              event.preventDefault();
              const [nextId] = tabs[nextIndex];
              setTab(nextId);
              document.getElementById(`emt-tab-${nextId}`)?.focus();
            }}
            aria-selected={tab === id}
            className={tab === id ? "nav-active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="emt-section-panel" aria-labelledby={`emt-tab-${tab}`}>
      {mockPreview && (
        <>
          <QuestionTypeExplorer w={w} change={change} openRun={setRunId} returnFormat={returnFormat?.format} />
          <section className="panel" aria-label="Chapter practice">
            <h2>Practice by chapter</h2>
            <p>Open an AAOS chapter source, practice its reviewed questions, or draft from a saved passage. Counts do not establish objective coverage.</p>
            <label>Chapter
              <select aria-label="Practice chapter" value={chapter} onChange={(e) => { setChapter(Number(e.target.value)); setChapterSource(""); setObjectiveId(""); }}>
                {Array.from({ length: 41 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Chapter {n}</option>)}
              </select>
            </label>
            {(() => {
              if (!material) return null;
              const { matches, sources, collectionCount, map } = material;
              const source = sources[Number(chapterSource)] || sources[0];
              return <>
                <p>{matches.length} chapter questions ready · {collectionCount} collections. Drafts and held items are excluded.</p>
                <label>Questions per practice <input type="number" min="1" max="200" value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
                {sources.length > 0 && <label>Chapter source <select value={chapterSource || "0"} onChange={(e) => setChapterSource(e.target.value)}>{sources.map((s, i) => <option key={i} value={String(i)}>{s.title}{s.page ? ` · page ${s.page}` : ""}</option>)}</select></label>}
                {source && <button onClick={() => openSource(source.id, source.revision, source.page)}>Read selected source</button>}{" "}
                <button disabled={!matches.length || !validLength} onClick={() => act(() => launch(`Chapter ${chapter} practice`, `chapter-${chapter}`, buildPractice(w, { chapters: [chapter] }, count, "even"), "practice", 0))}>Start chapter practice{validLength && ` (${Math.min(matches.length, count)})`}</button>{" "}
                <button disabled={!source} onClick={() => source && generateChapter(chapter, { kind: "source", id: source.id, title: source.title, text: source.excerpt, revision: source.revision, ...(source.page ? { sourcePage: source.page } : {}) })}>Draft more from this chapter</button>
                {!source && <p className="muted">No saved source with this chapter tag or title was found. Add the chapter under Library › Sources & notes, then draft from it.</p>}
                {(() => {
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
                    <details open={mapOpen} onToggle={e => setMapOpen(e.currentTarget.open)}><summary>Show chapter objective map ({map.objectives.length})</summary>
                      {mapOpen && <ul>{map.objectives.map((o) => {
                        const countLinked = map.items.filter((p) => objectiveLinkState(p, o, map.source.id, map.revision.id) === "current").length;
                        const countStale = map.items.filter((p) => objectiveLinkState(p, o, map.source.id, map.revision.id) === "stale").length;
                        return <li key={o.id}><button onClick={() => setObjectiveId(o.id)}>{o.kind === "skill" ? "Skill" : "Knowledge"} {o.id.split("-")[1]}: {o.text}</button>{" "}<span>{o.kind === "skill" ? "Hands-on assessment" : `${countLinked} reviewed links${countStale ? `; ${countStale} need review again` : ""}`}</span></li>;
                      })}</ul>}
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
                        <button disabled={!currentLinks.length || !validLength} onClick={() => act(() => {
                          const items = keepCases(w, currentLinks.slice(0, count));
                          launch(`Chapter ${chapter} objective practice`, `chapter-${chapter}-objective`, { items, short: count - items.length, notes: [], profile: { kind: "custom", scored: false, reviewedFallbacks: items.filter(p => p.status === "reviewed").length } }, "practice", 0);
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
            <h2 tabIndex={-1} ref={quickQuizHeading}>Quick quiz</h2>
            <div className="quiz-form">
              <label>
                Domain
                <select
                  aria-label="Quiz domain"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value as any)}
                >
                  <option value="all">
                    All NREMT domains
                  </option>
                  {NREMT_DOMAINS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.low}–{d.high}%)
                    </option>
                  ))}
                  <option value="virginia">
                    Virginia and course-final items
                  </option>
                  {domain.startsWith("collection:") && !selectedCollection && <option value={domain} disabled>Saved collection unavailable</option>}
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
                    setCount(Number(e.target.value))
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
                <select aria-label="Which questions" value={history} onChange={(e) => setHistory(e.target.value as PracticeHistory)}>
                  <option value="any">All questions</option>
                  <option value="new">Not tried yet</option>
                  <option value="seen">Tried before</option>
                  <option value="missed">Missed last time</option>
                  <option value="correct">Correct last time</option>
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
            <p role="status" aria-label="Exam builder preview">
              {!validLength ? "Choose a whole number from 1 to 200 questions." :
                !customQuiz?.items.length ? "No reviewed or verified questions match. Change the domain or question filters." :
                  `${customQuiz.items.length} of ${count} requested questions ready.`}
            </p>
            {!validTimer && <p role="alert">Choose a time limit from 0 to 600 minutes.</p>}
            <button disabled={!customQuiz?.items.length || !validTimer || !!test}
              className="primary"
              onClick={() =>
                act(() => {
                  launch(
                    domain === "all"
                      ? "Mixed domains"
                      : domain === "virginia"
                        ? "Virginia and course final"
                        : selectedCollection
                          ? selectedCollection.title
                          : DOMAIN_LABEL[domain as DomainId],
                    String(domain),
                    customQuiz!,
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
            <button disabled={!targetedCount || !!test}
              onClick={() =>
                act(() =>
                  launch(
                    "Targeted practice",
                    "weak",
                    buildAdaptive(w, { nremtOnly: true, domains: NREMT_DOMAINS.map(d => d.id) }, count),
                    "practice",
                    0,
                  ),
                )
              }
            >
              Start targeted practice{validLength && ` (${targetedCount})`}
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
            {!validMock ? <p role="alert">Choose a whole number from {MOCK_MIN} to {MOCK_MAX} items.</p> : <ul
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
            </ul>}
            <button
              className="primary"
              disabled={!validMock || !!test || mockPreview.items.length < MOCK_MIN}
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
              Start mock exam{validMock && ` (${mockPreview.items.length})`}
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
      {cov && (
        <section className="panel" aria-label="Coverage">
          <EMTReportLead w={w} kind="coverage" choose={chooseReviewedQuestions} manage={openQuestions} />
          <details open={coverageDetails} onToggle={e => setCoverageDetails(e.currentTarget.open)}>
            <summary>Full blueprint and format counts</summary>
            {coverageDetails && <div className="quiz-table-wrap" role="region" aria-label="Full NREMT blueprint counts" tabIndex={0}>
          <h3>Blueprint coverage</h3>
          <p className="muted">Counts of questions, not a readiness score. Virginia and course-final-only items remain separate from NREMT coverage.</p>
          <p className="muted small">On narrow screens, scroll this report horizontally to see every column.</p>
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
            </div>}
          </details>
        </section>
      )}
      {tab === "items" && (
        <section className="panel" aria-label="Items">
          <h2 tabIndex={-1} ref={itemsHeading}>Item status and audit</h2>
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
                onChange={(e) => { setQuery(e.target.value); setItemPage(0); setOpenItem(""); }}
              />
            </label>
            <label>
              Status
              <select
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setItemPage(0); setOpenItem(""); }}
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
          <div className="row wrap">
            <p role="status">{shown.length
              ? `Questions ${firstItem + 1}–${firstItem + shown.length} of ${filteredItems.length}`
              : placed.length ? "No questions match these filters." : "No accepted questions yet."}</p>
            {itemNavigation()}
          </div>
          {shown.map((p) =>
            itemRow(p, openItem === p.q.id, () =>
              setOpenItem(openItem === p.q.id ? "" : p.q.id),
            ),
          )}
          {itemNavigation(true)}
          <h3>Advisory checks across accepted questions</h3>
          <ul>
            {audits.map((f, i) => (
                <li key={i}>{f.message}</li>
              ))}
          </ul>
        </section>
      )}
      {tab === "evidence" && (
        <section className="panel" aria-label="Evidence">
          <EMTReportLead w={w} kind="evidence" choose={chooseReviewedQuestions} manage={openQuestions} />
          <details open={evidenceDetails} onToggle={e => setEvidenceDetails(e.currentTarget.open)}>
            <summary>Detailed evidence and CSV reports</summary>
            {evidenceDetails && <div className="quiz-table-wrap" role="region" aria-label="Detailed EMT evidence reports" tabIndex={0}>
          <h3>What your history shows</h3>
          <p className="muted">Separate claims, each with its own denominator. No readiness number or pass prediction: one learner cannot calibrate item difficulty.</p>
          <p className="muted small">On narrow screens, scroll these reports horizontally to see every column.</p>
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
              {domainEvidence(w).map((e) => (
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
          <ProgressTable rows={progressRows(w, "chapter")} group="chapter" caption="By AAOS chapter" />
          <ProgressTable rows={collectionReport} group="collection" caption="By question collection" />
            </div>}
          </details>
          <details open={optionAudit} onToggle={e => setOptionAudit(e.currentTarget.open)}>
            <summary>Question option audit</summary>
            {optionAudit && <QuestionOptionAudit w={w} placed={placed} />}
          </details>
        </section>
      )}
      </div>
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
              {statusOf(q)}{isAgentChecked(q) && " (AI-checked)"} · {FORMAT_LABEL[q.format]} ·{" "}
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

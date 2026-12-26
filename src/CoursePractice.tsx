import type { Refusable } from "./useWorkspace";
import { QuestionTypeExplorer, typePracticeScope } from "./QuestionTypeExplorer";
import { useMemo, useState } from "react";
import type { Course, ContextItem, Workspace } from "./model";
import { activeTest, setItemMeta, startRun } from "./assessment";
import { courseSessionItems, readCoursePracticeSetup, saveCoursePracticeSetup, validCoursePracticeLength, type CoursePracticeSetup } from "./course-practice-setup";
import { originsOf } from "./emt";
import { objectiveLinkState, reviewedObjectiveLink } from "./emt-objectives";
import { courseGlossary, coursePractice } from "./course-practice";
import QuizRunner from "./QuizRunner";
import { matchesPracticeHistory, practiceProgress, type PracticeSelection } from "./quiz-practice";
import { objectivePracticePlan, startObjectivePracticePlan } from "./objective-practice-plan";

export function CoursePractice({ w, course, change, read, readCitation, generate, runId: routedRunId, reviewItemId, onRunChange }: {
  w: Workspace; course: Course; change: (w: Workspace) => Refusable;
  read: (id: string, revision?: string, page?: number) => void;
  readCitation?: import("react").ComponentProps<typeof QuizRunner>["readCitation"];
  generate: (source: ContextItem, objective: string) => void;
  runId?: string; reviewItemId?: string; onRunChange?: (id: string) => void;
}) {
  const restored = useMemo(() => readCoursePracticeSetup(course.id), [course.id]);
  const [setups, setSetups] = useState<Record<string, CoursePracticeSetup>>({});
  const setup = setups[course.id] ?? restored;
  const selected = setup.objective;
  const history = setup.history;
  function updateSetup(patch: Partial<CoursePracticeSetup>) {
    const next = { ...setup, ...patch };
    setSetups(previous => ({ ...previous, [course.id]: next }));
    saveCoursePracticeSetup(course.id, next);
  }
  const [localRunId, setLocalRunId] = useState("");
  const runId = onRunChange ? routedRunId : localRunId;
  const setRunId = onRunChange ?? setLocalRunId;
  const inRunner = !!runId && !!w.assessmentRuns?.some(run => run.id === runId);
  const glossary = useMemo(() => inRunner ? courseGlossary(w, course) : undefined,
    [inRunner, course, w.sources, w.sets, w.notes]);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const projection = useMemo(() => {
    // Typing an answer changes the workspace. The setup screen's bank and
    // recommendation are only needed when the learner returns to the picker.
    if (inRunner) return { units: [], recommendation: undefined, error: "" };
    try {
      const units = coursePractice(w, course);
      return { units, recommendation: objectivePracticePlan(w, course, Date.now(), units), error: "" };
    } catch (e) { return { units: [], recommendation: undefined, error: (e as Error).message }; }
  }, [w, course, inRunner]);
  const records = useMemo(() => new Map(projection.units.flatMap(unit => unit.objectives).map(objective => [objective.id, practiceProgress(w, objective.confirmed)])), [w, projection]);
  const objective = projection.units.flatMap(unit => unit.objectives).find(item => item.id === selected);
  const practiceItems = useMemo(() => (objective?.confirmed || []).filter(p => matchesPracticeHistory(w, p.q, history)), [w, objective, history]);
  const preview = useMemo(() => practiceItems.length ? courseSessionItems(w, practiceItems, setup.length) : [], [w, practiceItems, setup.length]);
  const act = (fn: () => void) => { try { setError(""); fn(); } catch (e) { setError((e as Error).message); } };
  const explorerRun = typePracticeScope(w.assessmentRuns?.find(run => run.id === runId)?.collectionId);
  const [returnFormat, setReturnFormat] = useState<typeof explorerRun>();
  if (inRunner) return <QuizRunner key={`${runId}/${reviewItemId ?? ""}`} w={w} runId={runId!} reviewItemId={reviewItemId} glossary={glossary} change={change} openSource={read} readCitation={readCitation} openRun={setRunId} exitLabel={explorerRun ? "Back to examples" : "Back to course practice"}
    leaveLabel={explorerRun ? "Back to examples" : undefined}
    exit={() => { setReturnFormat(explorerRun); setRunId(""); }} />;
  if (projection.error || !projection.recommendation) return <section className="panel" role="alert">Course structure needs attention: {projection.error} Open More, then Edit course structure, to inspect it.</section>;
  const { units, recommendation } = projection;
  const progress = objective ? records.get(objective.id)! : practiceProgress(w, []);
  const choices = objective ? [...objective.linked, ...objective.suggested, ...(showAll ? objective.available.filter((p) => !objective.linked.some((x) => x.q.id === p.q.id) && !objective.suggested.some((x) => x.q.id === p.q.id)) : [])] : [];
  const test = activeTest(w);
  return <>
    <QuestionTypeExplorer w={w} courseId={course.id} change={change} openRun={setRunId} returnFormat={returnFormat?.format} />
    <section className="panel course-practice" aria-label="Course objective practice">
    <h2>Practice by objective</h2>
    <p>Choose a unit and objective. Suggested matches need review; links show relevance, not complete coverage or mastery. Hands-on skills require observed practice.</p>
    {test && <p>Submit your open test before starting another run.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {units.some((u) => u.objectives.length) && <section className="panel" aria-label="Recommended objective practice">
      <h3>{recommendation.resumeRunId ? "Continue course practice" : "Recommended practice"}</h3>
      {recommendation.objectiveTitles.length > 0 && <p><strong>{recommendation.objectiveTitles.join(" · ")}</strong></p>}
      <p>{recommendation.reason}</p>
      {recommendation.resumeRunId ? <>
        <p>{w.assessmentRuns?.find((run) => run.id === recommendation.resumeRunId)?.title}</p>
        <button className="primary" disabled={!!test} onClick={() => setRunId(recommendation.resumeRunId!)}>Resume course practice</button>
        <p className="muted small">Finish this saved session before starting another course practice. You can still inspect other objectives below.</p>
      </> : recommendation.count > 0 ? <>
        <p>{recommendation.count} reviewed linked {recommendation.count === 1 ? "question" : "questions"}. Explanations follow each checked answer.</p>
        <button className="primary" disabled={!!test} onClick={() => act(() => {
          const next = startObjectivePracticePlan(w, course);
          if (change(next) === false) return; setRunId(next.assessmentRuns!.at(-1)!.id);
        })}>Start recommended practice ({recommendation.count})</button>
      </> : <p className="muted small">Choose an objective below to inspect or review its question links.</p>}
    </section>}
    {!units.some((u) => u.objectives.length) ? <p>Add objectives under More, Edit course structure, to start a course practice map.</p> : <label>Objective
      <select aria-label="Course practice objective" value={selected} onChange={(e) => { updateSetup({ objective: e.target.value, history: "any" }); setShowAll(false); }}>
        <option value="">Choose an objective</option>
        {selected && !objective && <option value={selected} disabled>Saved objective unavailable</option>}
        {units.map((u) => <optgroup key={u.id} label={u.title}>{u.objectives.map((o) => {
          const record = records.get(o.id)!;
          return <option key={o.id} value={o.id}>{o.title} ({record.tried}/{record.items} tried · {record.latestAccuracy === null ? "No current answers" : `Latest: ${record.latestCorrect}/${record.tried} correct (${Math.round(record.latestAccuracy)}%)`})</option>;
        })}</optgroup>)}
      </select>
    </label>}
    {selected && !objective && <p role="status">The saved objective is no longer available. Choose another objective to practice.</p>}
    {objective && <>
      <h3>{objective.title}</h3>
      {!objective.source || !objective.revision ? <p>No usable source revision is linked. Add or repair it in the course structure.</p> : !objective.current ? <p>The linked source is an older revision. Review the course structure and source before linking or generating questions.</p> : <p>Source: {objective.source.title} · revision {objective.revision.id}</p>}
      <p>{objective.confirmed.length} reviewed question links · {objective.suggested.length} suggestions. A question cannot demonstrate a physical skill or prove mastery.</p>
      <p>{progress.tried}/{progress.items} linked questions tried · {progress.correct}/{progress.attempts} attempts correct · {progress.missed} missed last time.</p>
      <p role="status" aria-label="Latest-answer accuracy">{progress.latestAccuracy === null ? "No current linked questions tried yet." : `${progress.latestCorrect}/${progress.tried} tried linked questions correct on the latest answer (${Math.round(progress.latestAccuracy)}%).`}</p>
      <label>Which linked questions
        <select aria-label="Which linked questions" value={history} onChange={(e) => updateSetup({ history: e.target.value as PracticeSelection["history"] })}>
          <option value="any">All reviewed links ({progress.items})</option>
          <option value="new">Not tried yet ({progress.items - progress.tried})</option>
          <option value="seen">Tried before ({progress.tried})</option>
          <option value="missed">Missed last time ({progress.missed})</option>
          <option value="correct">Correct last time ({progress.latestCorrect})</option>
        </select>
      </label>
      <label>Session size
        <input aria-label="Course practice session size" value={setup.length} placeholder="all or 1 to 1000" maxLength={4} inputMode="text" onChange={e => updateSetup({ length: e.target.value })} />
      </label>
      <p className="muted small">Enter all or a whole number from 1 to 1000. Matched questions sharing a case stay together, so a session may exceed the requested size.</p>
      <label className="check"><input type="checkbox" checked={setup.shuffle} onChange={e => updateSetup({ shuffle: e.target.checked })} />Shuffle question order, keeping cases together</label>
      {!validCoursePracticeLength(setup.length) && <p role="alert">Enter all or a whole number from 1 to 1000 for the session size.</p>}
      <p role="status" aria-label="Course practice session preview">{preview.length} {preview.length === 1 ? "question" : "questions"} in this session from {practiceItems.length} matching reviewed links. {setup.shuffle ? "Question order will be shuffled; case questions stay together." : "Questions follow their saved order; case questions stay together."}</p>
      {objective.confirmed.length > 0 && !practiceItems.length && <p>No linked questions match this history filter. Choose another filter to practice.</p>}
      {objective.available.length > objective.linked.length + objective.suggested.length && <button onClick={() => setShowAll(!showAll)}>{showAll ? "Show suggested matches" : "Include all course questions for review"}</button>}
      {choices.length > 0 && <details><summary>Review question matches</summary><ul>{choices.map((p) => {
        const state = objective.source && objective.revision ? objectiveLinkState(p, objective.objective, objective.source.id, objective.revision.id) : "none";
        return <li key={p.q.id}><strong>{state === "current" && objective.current ? "Linked" : state !== "none" ? "Needs review again" : "Suggested"}</strong> · {p.q.prompt} <span>({p.collection})</span>
          <details><summary>Inspect question, key and source</summary>
            {p.q.case && <p>Case: {p.q.case.text}</p>}
            <ul>{p.q.options.map((o) => <li key={o.id}>{o.id}: {o.text} · {o.rationale}</li>)}</ul>
            {p.q.rows && <ul>{p.q.rows.map((r) => <li key={r.id}>{r.id}: {r.text} · {r.rationale}</li>)}</ul>}
            <p>Key: {p.q.key.join(", ")}. {p.q.explanation}</p>
            <details><summary>Question source passage</summary><p>{p.q.source.excerpt}</p></details>
          </details>
          <button disabled={!objective.current || !!test} onClick={() => act(() => {
            if (!objective.source || !objective.revision) return;
            const others = (p.q.meta?.objectiveLinks || []).filter((l) => l.sourceId !== objective.source!.id || l.objectiveId !== objective.id);
            const next = state === "current" ? others : [...others, reviewedObjectiveLink(p, objective.objective, objective.source.id, objective.revision.id)];
            change(setItemMeta(w, p.q.id, { objectiveLinks: next }));
          })}>{state === "current" && objective.current ? "Remove reviewed link" : "I reviewed this match"}</button>
        </li>;
      })}</ul></details>}
      <button disabled={!preview.length || !!test || !!recommendation.resumeRunId} onClick={() => act(() => {
        const items = courseSessionItems(w, practiceItems, setup.length, setup.shuffle);
        if (!items.length) throw new Error("Choose a valid session size and matching reviewed questions.");
        const next = startRun(w, { id: `course-practice:${course.id}`, title: `${course.title} · ${objective.title}`, items: items.map((p) => p.q), updated: Date.now() }, "practice", items.map((p) => p.q), 0, Date.now(), { origins: originsOf(items) });
        if (change(next) === false) return; setRunId(next.assessmentRuns!.at(-1)!.id);
      })}>Practice reviewed questions ({preview.length})</button>{" "}
      <button disabled={!objective.current || !!test} onClick={() => {
        if (!objective.source || !objective.revision) return;
        const text = objective.revision.text; const at = text.indexOf(objective.title.slice(0, 50)); const start = Math.max(0, at < 0 ? 0 : at - 2500);
        generate({ kind: "source", id: objective.source.id, title: objective.source.title, revision: objective.revision.id, text: text.slice(start, start + 12000) }, objective.title);
      }}>Draft questions for this objective</button>
      <p className="muted small">Review the selected source passage before generation. Drafts need key and source review. Saved objective links require this Lumen version or newer. In practice, concise learner-written cards tagged glossary can provide source-linked term help.</p>
    </>}
  </section></>;
}

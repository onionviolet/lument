import { useState } from "react";
import type { Course, ContextItem, Workspace } from "./model";
import { activeTest, setItemMeta, startRun } from "./assessment";
import { originsOf } from "./emt";
import { objectiveLinkState, reviewedObjectiveLink } from "./emt-objectives";
import { courseGlossary, coursePractice } from "./course-practice";
import QuizRunner from "./QuizRunner";

export function CoursePractice({ w, course, change, read, readCitation, generate }: {
  w: Workspace; course: Course; change: (w: Workspace) => void;
  read: (id: string, revision?: string, page?: number) => void;
  readCitation?: import("react").ComponentProps<typeof QuizRunner>["readCitation"];
  generate: (source: ContextItem, objective: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [runId, setRunId] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const act = (fn: () => void) => { try { setError(""); fn(); } catch (e) { setError((e as Error).message); } };
  if (runId && w.assessmentRuns?.some((r) => r.id === runId)) return <QuizRunner w={w} runId={runId} glossary={courseGlossary(w, course)} change={change} openSource={read} readCitation={readCitation} openRun={setRunId} exit={() => setRunId("")} />;
  let units: ReturnType<typeof coursePractice>;
  try { units = coursePractice(w, course); } catch (e) { return <section className="panel" role="alert">Course structure needs attention: {(e as Error).message} Open Lessons & artifacts to inspect it.</section>; }
  const objective = units.flatMap((u) => u.objectives).find((o) => o.id === selected);
  const choices = objective ? [...objective.linked, ...objective.suggested, ...(showAll ? objective.available.filter((p) => !objective.linked.some((x) => x.q.id === p.q.id) && !objective.suggested.some((x) => x.q.id === p.q.id)) : [])] : [];
  const test = activeTest(w);
  return <section className="panel course-practice" aria-label="Course objective practice">
    <h2>Practice by objective</h2>
    <p>Choose a unit and objective. Suggested matches need review; links show relevance, not complete coverage or mastery. Hands-on skills require observed practice.</p>
    {test && <p>Submit your open test before starting another run.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!units.some((u) => u.objectives.length) ? <p>Add objectives in Lessons & artifacts to start a course practice map.</p> : <label>Objective
      <select aria-label="Course practice objective" value={selected} onChange={(e) => { setSelected(e.target.value); setShowAll(false); }}>
        <option value="">Choose an objective</option>
        {units.map((u) => <optgroup key={u.id} label={u.title}>{u.objectives.map((o) => <option key={o.id} value={o.id}>{o.title} ({o.confirmed.length} reviewed)</option>)}</optgroup>)}
      </select>
    </label>}
    {objective && <>
      <h3>{objective.title}</h3>
      {!objective.source || !objective.revision ? <p>No usable source revision is linked. Add or repair it in the course structure.</p> : !objective.current ? <p>The linked source is an older revision. Review the course structure and source before linking or generating questions.</p> : <p>Source: {objective.source.title} · revision {objective.revision.id}</p>}
      <p>{objective.confirmed.length} reviewed question links · {objective.suggested.length} suggestions. A question cannot demonstrate a physical skill or prove mastery.</p>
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
      <button disabled={!objective.confirmed.length || !!test} onClick={() => act(() => {
        const items = objective.confirmed;
        const next = startRun(w, { id: `course-practice:${course.id}`, title: `${course.title} · ${objective.title}`, items: items.map((p) => p.q), updated: Date.now() }, "practice", items.map((p) => p.q), 0, Date.now(), { origins: originsOf(items) });
        change(next); setRunId(next.assessmentRuns!.at(-1)!.id);
      })}>Practice reviewed questions ({objective.confirmed.length})</button>{" "}
      <button disabled={!objective.current || !!test} onClick={() => {
        if (!objective.source || !objective.revision) return;
        const text = objective.revision.text; const at = text.indexOf(objective.title.slice(0, 50)); const start = Math.max(0, at < 0 ? 0 : at - 2500);
        generate({ kind: "source", id: objective.source.id, title: objective.source.title, revision: objective.revision.id, text: text.slice(start, start + 12000) }, objective.title);
      }}>Draft questions for this objective</button>
      <p className="muted small">Review the selected source passage before generation. Drafts need key and source review. Saved objective links require this Lumen version or newer. In practice, concise learner-written cards tagged glossary can provide source-linked term help.</p>
    </>}
  </section>;
}

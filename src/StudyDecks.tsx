import type { Refusable } from "./useWorkspace";
import { studyableCard } from "./engine";
import { useEffect, useState } from "react";
import type { Workspace, Session } from "./model";
import { activeTest, keepCaseItems, runnable, startRun } from "./assessment";
import { deckGroup, compareDeckTitles } from "./deck-groups";
import QuizRunner from "./QuizRunner";
import { quickSession, readSetMode } from "./study-mode";

type Browse = { query: string; expanded: Record<string, boolean>; anchor: string };
const browseKey = "lumen-study-browse-v1";
function readBrowse(): Browse {
  try { const b = JSON.parse(sessionStorage.getItem(browseKey) || "null");
    if (b && typeof b.query === "string" && typeof b.anchor === "string" && b.expanded && typeof b.expanded === "object") return b;
  } catch { /* Browsing remains usable when storage is unavailable. */ }
  return { query: "", expanded: {}, anchor: "" };
}
export default function StudyDecks({ w, change, start, resumeSession, openSource, readCitation, openCourse, manage, add }: {
  w: Workspace; change: (w: Workspace) => Refusable; start: (s: Session) => void; resumeSession: (id: string) => void;
  openSource: (id: string, revision?: string, page?: number) => void;
  readCitation?: import("react").ComponentProps<typeof QuizRunner>["readCitation"];
  openCourse: (id: string) => void; manage: () => void; add: () => void;
}) {
  const [browse, setBrowse] = useState(readBrowse);
  const [runId, setRunId] = useState("");
  const [error, setError] = useState("");
  const query = browse.query;
  function update(next: Browse) { setBrowse(next); try { sessionStorage.setItem(browseKey, JSON.stringify(next)); } catch { /* Optional navigation preference. */ } }
  useEffect(() => {
    if (runId || !browse.anchor) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(browse.anchor);
      el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [runId]);
  const test = activeTest(w);
  const decks = [
    ...(w.questionCollections || []).filter(c => c.items.some(runnable)).map(c => {
      const items = c.items.filter(runnable);
      const resume = [...(w.assessmentRuns || [])].reverse().find(r => r.collectionId === c.id && r.mode === "practice" && r.submitted === undefined);
      return { id: "questions-" + c.id, title: c.title, type: "Questions", count: `${items.length} ready questions`, resume: !!resume,
        group: deckGroup(w, c.title, undefined, items.flatMap(q => q.objectiveId ? [q.objectiveId] : [])), disabled: !!test,
        launch: () => { if (resume) setRunId(resume.id); else { const next = startRun(w, c, "practice", keepCaseItems(items)); if (change(next) !== false) setRunId(next.assessmentRuns!.at(-1)!.id); } }, action: "Practice" };
    }),
    ...w.sets.filter(s => !s.archived && s.cards.some(studyableCard)).map(s => {
      const resume = [...w.sessions].reverse().find(r => !r.done && r.questions.length && r.setIds.length === 1 && r.setIds[0] === s.id);
      return { id: "cards-" + s.id, title: s.title, type: s.demo ? "Sample · Cards" : "Cards", count: `${s.cards.length} cards`, resume: !!resume,
        group: deckGroup(w, s.title, s.id, [], s.folderId, s.demo), disabled: false,
        launch: () => { if (resume) resumeSession(resume.id); else start(quickSession(w, s.id, 10)); }, action: "Study · " + readSetMode(s.id) };
    }),
  ].sort(compareDeckTitles);
  const filtered = decks.filter(d => `${d.title} ${d.group.subject} ${d.group.section}`.toLowerCase().includes(query.trim().toLowerCase()));
  const subjects = [...new Set(filtered.map(d => d.group.subject))].sort();
  function launch(deck: typeof decks[number]) {
    update({ ...browse, anchor: deck.id, expanded: { ...browse.expanded, [deck.group.subject]: true, [deck.group.subject + "/" + deck.group.section]: true } });
    try { setError(""); deck.launch(); window.scrollTo(0, 0); } catch (e) { setError((e as Error).message); }
  }
  function collapse(key: string) {
    const el = document.getElementById("group-" + key);
    el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "start" });
    update({ ...browse, expanded: { ...browse.expanded, [key]: false } });
  }
  const card = (d: typeof decks[number]) => <button id={d.id} key={d.id} className="panel deck-card" disabled={d.disabled} onClick={() => launch(d)}>
    <span className="muted small">{d.type}</span><h3>{d.title}</h3><p>{d.count}</p><b>{d.resume ? "Continue" : d.action} →</b></button>;
  if (runId) return <><button onClick={() => setRunId("")}>Back to decks</button><QuizRunner key={runId} w={w} runId={runId} change={change} openSource={openSource} readCitation={readCitation} openRun={setRunId} exit={() => setRunId("")} /></>;
  return <>
    <div className="page-top row between wrap"><div><h1>Grouped decks</h1><p className="muted">Pick a deck and start. Your progress stays with you.</p></div><div className="row wrap"><button onClick={add}>Add material</button><button onClick={manage}>Manage questions & drafts</button></div></div>
    <div className="study-toolbar">
      <label className="deck-search">Find a deck<input type="search" value={query} onChange={e => update({ ...browse, query: e.target.value, anchor: "" })} placeholder="Search decks, subjects and practice types" /></label>
      <div className="row wrap"><span role="status" aria-live="polite">{filtered.length} decks{query.trim() ? " found" : " available"}</span>
        {query && <button onClick={() => update({ ...browse, query: "", anchor: "" })}>Clear search</button>}
        <button onClick={() => { document.getElementById("deck-list-heading")?.focus(); update({ query: "", expanded: {}, anchor: "" }); }}>Collapse all</button></div>
    </div>
    {error && <p role="alert">{error}</p>}
    {test && <section className="panel"><h2>Test in progress</h2><p>Finish or submit this test before starting another question session.</p><button onClick={() => setRunId(test.id)}>Resume {test.title}</button></section>}
    {!query && decks.some(d => d.resume) && <section aria-label="Continue studying"><h2>Continue studying</h2><div className="row wrap">{decks.filter(d => d.resume).slice(0, 3).map(d => <button key={d.id} disabled={d.disabled} onClick={() => launch(d)}>Continue {d.title}</button>)}</div></section>}
    <section aria-label="Study decks"><h2 id="deck-list-heading" tabIndex={-1}>Your decks</h2>
      {subjects.map(subject => <details className="panel deck-subject" key={subject} open={!!query.trim() || !!browse.expanded[subject]} onToggle={e => { if (!query.trim() && e.currentTarget.open !== !!browse.expanded[subject]) update({ ...browse, expanded: { ...browse.expanded, [subject]: e.currentTarget.open } }); }}>
        <summary id={"group-" + subject}><strong>{subject}</strong><span className="muted"> · {filtered.filter(d => d.group.subject === subject).length} decks</span></summary>
        {[...new Set(filtered.filter(d => d.group.subject === subject).map(d => d.group.section))].map(section => {
          const key = subject + "/" + section;
          const list = filtered.filter(d => d.group.subject === subject && d.group.section === section);
          return <details className="deck-section" key={key} open={!!query.trim() || !!browse.expanded[key]} onToggle={e => { e.stopPropagation(); if (!query.trim() && e.currentTarget.open !== !!browse.expanded[key]) update({ ...browse, expanded: { ...browse.expanded, [key]: e.currentTarget.open } }); }}>
            <summary id={"group-" + key}>{section} · {list.length} decks</summary>
            <div className="deck-grid grouped-decks">{list.map(card)}</div>
            {!query.trim() && <button onClick={() => collapse(key)}>Collapse {section}</button>}
          </details>;
        })}
        {!query.trim() && <button onClick={() => collapse(subject)}>Collapse {subject}</button>}
      </details>)}
      {!filtered.length && <div className="panel"><p>{query ? "No decks match. Try a subject or a shorter title." : "No ready decks yet. Add material or review a draft to get started."}</p><button onClick={manage}>Manage questions & drafts</button></div>}
    </section>
    <details className="panel"><summary>Course resources</summary><div className="deck-grid">{w.courses.map(c => <button className="panel deck-card" key={c.id} onClick={() => openCourse(c.id)}><h3>{c.title}</h3><span>{c.demo ? "Sample course · " : ""}Open topics →</span></button>)}</div></details>
  </>;
}

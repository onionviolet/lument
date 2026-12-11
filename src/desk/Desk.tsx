import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { load, save } from "../db";
import { defaultPalette, type Workspace } from "../model";
import { CourseGuide } from "../StudyGuides";
import { currentRevision, guideLock, type StudyGuide } from "../guide";
import { activeTest, setRunProgress, submitRun } from "../assessment";
import QuizRunner, { keyLines } from "../QuizRunner";
import { FORMATS } from "../formats";
import { toHash } from "../routes";
import { quizRunLookup } from "../emt";
import { lockedSetTest } from "../engine";
import { practiceRecord } from "../quiz-history";
import { MediaImage, Rich } from "../ui";
import { beginDrill, captureSpot, checkDrill, guideChoices, isWideDrill, returnToSpot, type ReadingSpot } from "./drill";
import "./desk.css";

const bookmark = "lumen.desk.place";
function openingPlace() {
  const explicit = new URLSearchParams(location.hash.slice(1).replace(/^desk&?/, ""));
  try {
    return explicit.size ? explicit : new URLSearchParams(localStorage.getItem(bookmark) ?? "");
  } catch {
    return explicit;
  }
}
const strip = (text: string) => text.replace(/<[^>]+>/g, "").replace(/\*\*/g, "");
type Drill = { runId: string; origin: ReadingSpot; picked?: string };

export default function Desk() {
  const [initial] = useState(openingPlace);
  const [w, setW] = useState<Workspace | null | undefined>(undefined);
  const [courseId, setCourseId] = useState(initial.get("course"));
  const [guideId, setGuideId] = useState(initial.get("guide"));
  const [saveState, setSaveState] = useState("");
  const [error, setError] = useState("");
  const saving = useRef(0);

  useEffect(() => {
    let live = true;
    load().then(loaded => {
      if (!live) return;
      if (loaded) {
        document.documentElement.dataset.theme = loaded.preferences.theme;
        document.documentElement.dataset.palette = loaded.preferences.palette ?? defaultPalette;
      }
      setW(loaded);
    }).catch(reason => { if (live) setError(String(reason)); });
    return () => { live = false; };
  }, []);

  const persist = (next: Workspace) => {
    const version = ++saving.current;
    setW(next);
    setSaveState("Saving…");
    save(next).then(() => {
      if (version === saving.current) { setSaveState("Saved on this device"); setError(""); }
    }).catch(reason => {
      if (version === saving.current) { setSaveState(""); setError(String(reason)); }
    });
  };
  if (w && (activeTest(w) || w.sessions.some(lockedSetTest))) return <div className="desk-loading">
    <p>Finish your open test to return to the course desk.</p><a href={location.pathname}>Resume test in Lumen</a>
  </div>;
  const courses = w?.courses.filter(c => w.guides?.some(g => g.courseId === c.id)) ?? [];
  const course = courses.find(c => c.id === courseId) ?? courses[0];
  const guides = w?.guides?.filter(g => g.courseId === course?.id).sort((a, b) => b.updated - a.updated) ?? [];
  const guide = guides.find(g => g.id === guideId) ?? guides[0];
  if (!w || !course || !guide) return <div className="desk-loading">
    <p role="status">{error || (w === undefined ? "Opening your last place…" : "File a study guide in a course to open it here.")}</p>
    <a href={location.pathname}>Open Lumen</a>
  </div>;

  return <>
    {error && <p role="alert">Changes could not be saved. {error} <button onClick={() => persist(w)}>Retry save</button></p>}
    <GuideDesk key={guide.id} w={w} guide={guide} course={course} courses={courses} change={persist} saveState={saveState}
      openingSpot={(!initial.has("course") || initial.get("course") === course.id) && (!initial.has("guide") || initial.get("guide") === guide.id) ? initial.get("spot") : null}
      chooseCourse={id => { setCourseId(id); setGuideId(null); }} chooseGuide={setGuideId} />
  </>;
}

type Course = Workspace["courses"][number];
type Props = { w: Workspace; course: Course; courses: Course[]; guide: StudyGuide; openingSpot: string | null;
  change: (next: Workspace) => void; saveState: string; chooseCourse: (id: string) => void; chooseGuide: (id: string) => void };

function GuideDesk({ w, course, courses, guide, openingSpot, change, saveState, chooseCourse, chooseGuide }: Props) {
  const sheet = currentRevision(guide).sheet;
  const locked = !!guideLock(w, guide, Date.now());
  const items = locked ? [] : sheet.questions;
  const [spot, setSpot] = useState(openingSpot);
  const [jump, setJump] = useState(openingSpot ?? undefined);
  const spotItem = items.find(q => q.id === spot) ?? items[0];
  const [drill, setDrill] = useState<Drill | null>(null);
  const run = drill ? w.assessmentRuns?.find(r => r.id === drill.runId) : undefined;
  const position = run?.position ?? 0;
  const question = run?.items[position];
  const wide = isWideDrill(question?.format);
  const attempts = run && quizRunLookup(w, run.id).attempts;
  const attempt = question && attempts?.get(question.id);
  const lastQuestion = !!run && position === run.items.length - 1;
  const firstUnchecked = lastQuestion && attempt ? run.items.findIndex(q => !attempts?.has(q.id)) : -1;
  const picked = attempt?.response[0] ?? drill?.picked;
  const [lastDrill, setLastDrill] = useState<Record<string, string>>({});
  const [shelfOpen, setShelfOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [problem, setProblem] = useState("");
  const revealed = useRef(new Set<string>());
  const readRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const returning = useRef<ReadingSpot | null>(null);

  const linked = useMemo(() => locked ? [] : guideChoices(w, guide), [w, guide, locked]);
  const latest = Object.fromEntries(linked.map(({ q }) => [q.id, practiceRecord(w, q).lastCorrect]));
  const itemState = (itemId: string) => {
    const results = linked.filter(link => link.itemId === itemId).map(link => latest[link.q.id]);
    if (results.some(result => result === false)) return "miss";
    if (results.length && results.every(result => result === true)) return "ok";
    return "none";
  };
  const index = items.findIndex(q => q.id === spotItem?.id);
  const pool = [spotItem, items[index - 1], items[index + 1]]
    .flatMap(item => item ? linked.filter(link => link.itemId === item.id) : []).slice(0, 5);

  useEffect(() => {
    if (!spotItem) return;
    const params = new URLSearchParams({ course: course.id, guide: guide.id, spot: spotItem.id });
    history.replaceState(history.state, "", "#desk&" + params);
    try { localStorage.setItem(bookmark, params.toString()); } catch { /* The URL also keeps the spot. */ }
  }, [course.id, guide.id, spotItem?.id]);
  useEffect(() => {
    if (!spotItem) return;
    readRef.current?.querySelectorAll<HTMLElement>(".guide-item").forEach(el => {
      el.classList.toggle("desk-spot", el.id === "guide-item-" + spotItem.id);
      const label = lastDrill[el.id.slice("guide-item-".length)];
      if (label) el.dataset.drill = label;
    });
  }, [spotItem, lastDrill, w]);

  useEffect(() => {
    const reader = readRef.current;
    if (!reader || drill) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = reader.getBoundingClientRect().top;
        const first = [...reader.querySelectorAll(".guide-item")].find(el => el.getBoundingClientRect().bottom > top + 120);
        if (first) setSpot(first.id.slice("guide-item-".length));
      });
    };
    reader.addEventListener("scroll", follow);
    return () => { cancelAnimationFrame(frame); reader.removeEventListener("scroll", follow); };
  }, [drill]);

  useLayoutEffect(() => {
    if (drill) {
      if (panelRef.current) panelRef.current.scrollTop = 0;
      panelRef.current?.querySelector<HTMLElement>(".desk-option")?.focus({ preventScroll: true });
    } else if (readRef.current && returning.current) {
      returnToSpot(readRef.current, returning.current);
      returning.current = null;
    }
  }, [drill?.runId, position]);

  // CategorySort tracks the token and destination. Its host scrolls the panel during an edge drag.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || question?.format !== "category-sort") return;
    let frame = 0;
    let pointerY = 0;
    const scroll = () => {
      frame = 0;
      if (!panel.querySelector(".category-preview")) return;
      const bounds = panel.getBoundingClientRect();
      const dy = pointerY < bounds.top + 80 ? -12 : pointerY > bounds.bottom - 80 ? 12 : 0;
      if (dy) {
        panel.scrollTop += dy;
        frame = requestAnimationFrame(scroll);
      }
    };
    const move = (event: PointerEvent) => {
      if (!event.isPrimary || event.buttons !== 1 || !(event.target as Element).closest(".category-token")) return;
      pointerY = event.clientY;
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    panel.addEventListener("pointermove", move);
    return () => { panel.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, [question?.format]);

  const startDrill = () => {
    const item = document.getElementById("guide-item-" + spotItem?.id);
    if (!pool.length || !item || !readRef.current || drill || guideLock(w, guide, Date.now())) return;
    try {
      const origin = captureSpot(readRef.current, item);
      const { next, runId } = beginDrill(w, guide, spotItem.id, pool, revealed.current);
      change(next);
      setDrill({ runId, origin });
      setShelfOpen(false);
      setSheetOpen(true);
      setProblem("");
    } catch (e) { setProblem(String(e)); }
  };
  const endDrill = (workspace = w) => {
    if (!drill) return;
    change(submitRun(workspace, drill.runId));
    const attempts = [...(quizRunLookup(workspace, drill.runId).attempts?.values() ?? [])];
    if (attempts.length && spotItem) setLastDrill(s => ({ ...s, [spotItem.id]: `Drilled · ${attempts.filter(a => a.correct).length} of ${attempts.length}` }));
    returning.current = drill.origin;
    setDrill(null);
    setSheetOpen(false);
  };
  const check = () => {
    if (!drill?.picked || !question || attempt || guideLock(w, guide, Date.now())) return;
    change(checkDrill(w, drill.runId, question.id, drill.picked));
  };
  const next = () => {
    if (!drill || !run) return;
    if (lastQuestion && firstUnchecked < 0) return endDrill();
    change(setRunProgress(w, drill.runId, { position: lastQuestion ? firstUnchecked : position + 1 }));
    setDrill({ ...drill, picked: undefined });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (drill && e.key === "Escape") { e.preventDefault(); endDrill(); return; }
      if ((e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) return;
      if (!drill && e.key.toLowerCase() === "d") { e.preventDefault(); startDrill(); }
      else if (wide) return; // QuizRunner handles the active widget and its own shortcuts.
      else if (drill && question && /^[1-9]$/.test(e.key) && !attempt) {
        const opt = question.options[Number(e.key) - 1];
        if (opt) setDrill({ ...drill, picked: opt.id });
      } else if (drill && e.key === "Enter" && !(e.target as HTMLElement)?.closest(".desk-drill-actions, .desk-sheet-handle")) {
        e.preventDefault(); attempt ? next() : check();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const styles = locked ? [] : sheet.styles;
  const groups = styles.length
    ? styles.map((st, i) => ({ label: `${i + 1}. ${st.name}`, qs: items.filter((q) => q.style === st.id) }))
    : [{ label: "Items", qs: items }];
  const loose = items.filter((q) => !styles.some((st) => st.id === q.style));
  if (loose.length && styles.length) groups.push({ label: "Other", qs: loose });
  const spotMiss = spotItem && itemState(spotItem.id) === "miss";

  return (
    <div className={`desk${drill ? " drilling" : ""}${wide ? " wide-drill" : ""}${shelfOpen ? " shelf-open" : ""}${sheetOpen ? " sheet-open" : ""}`}>
      <header className="desk-top">
        <button className="desk-shelf-toggle quiet" disabled={!!drill} aria-expanded={shelfOpen} onClick={() => setShelfOpen(!shelfOpen)}>Course</button>
        <span className="desk-mark">Lumen<span>.</span></span>
        <nav className="desk-crumb" aria-label="You are here">
          <span>{course.title}</span><span aria-hidden="true">›</span><span>{sheet.title}</span>
          {spotItem && <><span aria-hidden="true">›</span><b>{spotItem.id}</b></>}
        </nav>
        <span className="desk-save" role="status">{saveState}</span>
        <a href={location.pathname}>Open Lumen</a>
      </header>

      <aside className="desk-shelf" inert={!!drill} aria-label="Course contents">
        <label className="desk-course-pick">
          <span className="sr-only">Course</span>
          <select value={course.id} onChange={e => chooseCourse(e.target.value)}>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <p className="desk-shelf-head">Guide · {sheet.title}</p>
        {groups.map((g) => (
          <div key={g.label} className="desk-group">
            <p className="desk-group-label">{g.label}</p>
            <ul>
              {g.qs.map((q) => (
                <li key={q.id}>
                  <a href={`#guide-item-${q.id}`} aria-current={q.id === spotItem?.id ? "true" : undefined}
                    onClick={(e) => { e.preventDefault(); setSpot(q.id); setShelfOpen(false); setJump(q.id); document.getElementById(`guide-item-${q.id}`)?.scrollIntoView({ block: "start" }); }}>
                    <i className={`desk-dot ${itemState(q.id)}`} aria-label={itemState(q.id) === "miss" ? "missed last time" : itemState(q.id) === "ok" ? "right last time" : "not tried"} />
                    <b>{q.id}</b> <span>{strip(q.prompt).slice(0, 34)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </aside>

      <main className="desk-read" ref={readRef} inert={!!drill}
        onClick={(e) => { const a = (e.target as HTMLElement).closest(".guide-item"); if (a && !drill) setSpot(a.id.replace("guide-item-", "")); }}>
        <CourseGuide w={w} change={change} record={change} course={course} guideId={guide.id} block={jump} choose={chooseGuide} />
      </main>

      <aside className="desk-panel" ref={panelRef} aria-label={drill ? "Drill" : "This spot"}>
        {problem && <p role="alert">{problem}</p>}
        {(spotItem || drill) && <div className="desk-phone-bar"><button className="desk-sheet-handle quiet" aria-expanded={sheetOpen} onClick={() => (drill ? endDrill() : setSheetOpen(!sheetOpen))}>
          {run ? `Drill ${position + 1} of ${run.items.length} · back to ${spotItem?.id}` : `${spotItem?.id} · ${pool.length} ways it is asked`}
        </button>
        {!drill && spotItem && <button className="primary desk-quick-drill" disabled={!pool.length} onClick={startDrill}>Drill {spotItem.id}</button>}</div>}
        {!drill && spotItem && (
          <div className="desk-explore">
            <p className="desk-eyebrow">You are on</p>
            <h2><b>{spotItem.id}</b> {strip(spotItem.prompt)}</h2>
            <p className="desk-meta">
              {spotItem.ref?.page ? `Source ${spotItem.ref.label} · p. ${spotItem.ref.page}` : "Draft: no source location"}
              {" · "}<span className={spotMiss ? "bad" : ""}>{spotMiss ? "Missed last time" : itemState(spotItem.id) === "ok" ? "Right last time" : "Not tried"}</span>
            </p>
            {lastDrill[spotItem.id] && <p className="desk-chip" role="status">{lastDrill[spotItem.id]} · just now</p>}
            <h3>Ways this is asked</h3>
            {pool.length === 0 && <p className="desk-empty">No reviewed drill questions are linked to this item or its neighbours.</p>}
            <ol className="desk-ways">
              {pool.map(({ q, itemId }) => {
                const key = q.format === "single-choice" && q.options.find((o) => o.id === q.key[0]);
                return (
                  <li key={q.id} className={latest[q.id] === false ? "miss" : ""}>
                    <p className="desk-way-head"><span>{FORMATS[q.format].label}</span><span>{itemId === spotItem.id ? "from this item" : `from ${itemId}`}</span>{latest[q.id] === false && <span className="bad">missed</span>}</p>
                    <p className="desk-way-q">{strip(q.prompt)}</p>
                    <details className="desk-way-a" onToggle={e => { if (e.currentTarget.open) revealed.current.add(q.id); }}>
                      <summary>Show answer</summary>
                      <p>{keyLines(q).join(" · ")}{key && key.rationale && <span> · {key.rationale}</span>}</p>
                    </details>
                  </li>
                );
              })}
            </ol>
            <button className="primary desk-drill" disabled={!pool.length} onClick={startDrill}>
              Drill these {pool.length}, answers hidden <kbd>D</kbd>
            </button>
            <p className="desk-note">The drill opens here. The guide stays where it is, so Esc brings you back to {spotItem.id}.</p>
          </div>
        )}
        {!locked && drill && wide && (
          <QuizRunner w={w} runId={drill.runId} change={updated => {
            if (guideLock(w, guide, Date.now())) return endDrill();
            const updatedRun = updated.assessmentRuns?.find(r => r.id === drill.runId);
            if (updatedRun?.submitted !== undefined) endDrill(updated);
            else change(updated);
          }}
            leaveLabel={`Back to ${spotItem?.id}`} exit={() => endDrill()}
            openSource={(sourceId, sourceRevision, sourcePage) => window.open(toHash({ page: "sources", sourceId, sourceRevision, sourcePage }), "_blank", "noopener")}
            openRun={quizRunId => window.open(toHash({ page: "quiz", quizRunId }), "_blank", "noopener")} />
        )}
        {!locked && drill && run && question && !wide && (
          <div className="desk-drillbox">
            <div className="desk-drill-head">
              <span>Drill · {spotItem?.id} and neighbours</span>
              <span>{position + 1} of {run.items.length}</span>
            </div>
            <div className="desk-progress"><i style={{ width: `${(100 * (position + (attempt ? 1 : 0))) / run.items.length}%` }} /></div>
            <p className="desk-way-head"><span>Multiple choice</span><span>from {question.meta?.guideRef?.itemId}</span></p>
            {question.case && <Rich text={question.case.text} />}
            <div className="desk-drill-q"><Rich text={question.prompt} /></div>
            {question.image && <MediaImage className="quiz-image" value={question.image.src} alt={question.image.alt} />}
            <div role="radiogroup" aria-label="Answer choices" className="desk-options">
              {question.options.map((o, n) => {
                const state = attempt ? (question.key.includes(o.id) ? " right" : picked === o.id ? " wrong" : "") : "";
                return (
                  <button key={o.id} role="radio" aria-checked={picked === o.id} disabled={!!attempt}
                    className={`desk-option${picked === o.id ? " picked" : ""}${state}`}
                    onClick={() => setDrill({ ...drill, picked: o.id })}>
                    <kbd>{n + 1}</kbd>{o.text}
                  </button>
                );
              })}
            </div>
            {attempt && (
              <div className={`desk-feedback ${attempt.correct ? "ok" : "bad"}`} role="status">
                <b>{attempt.correct ? "Right." : "Not quite."}</b> {strip(question.explanation || "")}
                {(() => { const k = question.options.find((o) => o.id === question.key[0]); return k?.rationale ? <span> {k.text}: {k.rationale}</span> : null; })()}
              </div>
            )}
            <div className="desk-drill-actions">
              <button className="quiet" onClick={() => endDrill()}>Back to {spotItem?.id} <kbd>Esc</kbd></button>
              {attempt
                ? <button className="primary" onClick={next}>{!lastQuestion ? "Next" : firstUnchecked >= 0 ? "Return to unchecked question" : `Finish, back to ${spotItem?.id}`} <kbd>↵</kbd></button>
                : <button className="primary" disabled={!drill.picked} onClick={check}>Check <kbd>↵</kbd></button>}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { load, save } from "../db";
import { defaultPalette, type Workspace } from "../model";
import { CourseGuide } from "../StudyGuides";
import { currentRevision, guideLock, type StudyGuide } from "../guide";
import { activeTest, setRunProgress, submitRun } from "../assessment";
import { lockedSetTest } from "../engine";
import { practiceRecord } from "../quiz-history";
import { MediaImage, Rich } from "../ui";
import { beginDrill, captureSpot, checkDrill, guideChoices, returnToSpot, type Linked, type ReadingSpot } from "./drill";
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
type Drill = { pool: Linked[]; runId: string; origin: ReadingSpot; i: number; picked?: string; checked: boolean; right: boolean[] };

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
      panelRef.current?.querySelector<HTMLElement>(".desk-option")?.focus({ preventScroll: true });
    } else if (readRef.current && returning.current) {
      returnToSpot(readRef.current, returning.current);
      returning.current = null;
    }
  }, [drill?.runId, drill?.i]);

  const startDrill = () => {
    const item = document.getElementById("guide-item-" + spotItem?.id);
    if (!pool.length || !item || !readRef.current || drill || guideLock(w, guide, Date.now())) return;
    try {
      const origin = captureSpot(readRef.current, item);
      const { next, runId } = beginDrill(w, guide, spotItem.id, pool, revealed.current);
      change(next);
      setDrill({ pool, runId, origin, i: 0, checked: false, right: [] });
      setShelfOpen(false);
      setSheetOpen(true);
      setProblem("");
    } catch (e) { setProblem(String(e)); }
  };
  const endDrill = () => {
    if (!drill) return;
    change(submitRun(w, drill.runId));
    if (drill.right.length && spotItem) setLastDrill(s => ({ ...s, [spotItem.id]: `Drilled · ${drill.right.filter(Boolean).length} of ${drill.right.length}` }));
    returning.current = drill.origin;
    setDrill(null);
    setSheetOpen(false);
  };
  const check = () => {
    if (!drill?.picked || drill.checked || guideLock(w, guide, Date.now())) return;
    const next = checkDrill(w, drill.runId, drill.pool[drill.i].q.id, drill.picked);
    change(next);
    setDrill({ ...drill, checked: true, right: [...drill.right, next.questionAttempts!.at(-1)!.correct] });
  };
  const next = () => {
    if (!drill) return;
    if (drill.i + 1 >= drill.pool.length) return endDrill();
    change(setRunProgress(w, drill.runId, { position: drill.i + 1 }));
    setDrill({ ...drill, i: drill.i + 1, picked: undefined, checked: false });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) return;
      if (!drill && e.key.toLowerCase() === "d") { e.preventDefault(); startDrill(); }
      else if (drill && e.key === "Escape") { e.preventDefault(); endDrill(); }
      else if (drill && /^[1-9]$/.test(e.key) && !drill.checked) {
        const opt = drill.pool[drill.i].q.options[Number(e.key) - 1];
        if (opt) setDrill({ ...drill, picked: opt.id });
      } else if (drill && e.key === "Enter" && !(e.target as HTMLElement)?.closest(".desk-drill-actions, .desk-sheet-handle")) {
        e.preventDefault(); drill.checked ? next() : check();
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
  const cur = drill?.pool[drill.i];
  const spotMiss = spotItem && itemState(spotItem.id) === "miss";

  return (
    <div className={`desk${drill ? " drilling" : ""}${shelfOpen ? " shelf-open" : ""}${sheetOpen ? " sheet-open" : ""}`}>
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
          {drill ? `Drill ${drill.i + 1} of ${drill.pool.length} · back to ${spotItem?.id}` : `${spotItem?.id} · ${pool.length} ways it is asked`}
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
            {pool.length === 0 && <p className="desk-empty">No reviewed multiple-choice questions are available for this spot and its neighbours.</p>}
            <ol className="desk-ways">
              {pool.map(({ q, itemId }) => {
                const key = q.options.find((o) => o.id === q.key[0]);
                return (
                  <li key={q.id} className={latest[q.id] === false ? "miss" : ""}>
                    <p className="desk-way-head"><span>Multiple choice</span><span>{itemId === spotItem.id ? "from this item" : `from ${itemId}`}</span>{latest[q.id] === false && <span className="bad">missed</span>}</p>
                    <p className="desk-way-q">{strip(q.prompt)}</p>
                    {key && <details className="desk-way-a" onToggle={e => { if (e.currentTarget.open) revealed.current.add(q.id); }}>
                      <summary>Show answer</summary><p>{key.text}{key.rationale ? <span> · {key.rationale}</span> : null}</p>
                    </details>}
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
        {!locked && drill && cur && (
          <div className="desk-drillbox">
            <div className="desk-drill-head">
              <span>Drill · {spotItem?.id} and neighbours</span>
              <span>{drill.i + 1} of {drill.pool.length}</span>
            </div>
            <div className="desk-progress"><i style={{ width: `${(100 * (drill.i + (drill.checked ? 1 : 0))) / drill.pool.length}%` }} /></div>
            <p className="desk-way-head"><span>Multiple choice</span><span>from {cur.itemId}</span></p>
            {cur.q.case && <Rich text={cur.q.case.text} />}
            <div className="desk-drill-q"><Rich text={cur.q.prompt} /></div>
            {cur.q.image && <MediaImage className="quiz-image" value={cur.q.image.src} alt={cur.q.image.alt} />}
            <div role="radiogroup" aria-label="Answer choices" className="desk-options">
              {cur.q.options.map((o, n) => {
                const state = drill.checked ? (cur.q.key.includes(o.id) ? " right" : drill.picked === o.id ? " wrong" : "") : "";
                return (
                  <button key={o.id} role="radio" aria-checked={drill.picked === o.id} disabled={drill.checked}
                    className={`desk-option${drill.picked === o.id ? " picked" : ""}${state}`}
                    onClick={() => setDrill({ ...drill, picked: o.id })}>
                    <kbd>{n + 1}</kbd>{o.text}
                  </button>
                );
              })}
            </div>
            {drill.checked && (
              <div className={`desk-feedback ${drill.right[drill.right.length - 1] ? "ok" : "bad"}`} role="status">
                <b>{drill.right[drill.right.length - 1] ? "Right." : "Not quite."}</b> {strip(cur.q.explanation || "")}
                {(() => { const k = cur.q.options.find((o) => o.id === cur.q.key[0]); return k?.rationale ? <span> {k.text}: {k.rationale}</span> : null; })()}
              </div>
            )}
            <div className="desk-drill-actions">
              <button className="quiet" onClick={() => endDrill()}>Back to {spotItem?.id} <kbd>Esc</kbd></button>
              {drill.checked
                ? <button className="primary" onClick={next}>{drill.i + 1 >= drill.pool.length ? `Finish, back to ${spotItem?.id}` : "Next"} <kbd>↵</kbd></button>
                : <button className="primary" disabled={!drill.picked} onClick={check}>Check <kbd>↵</kbd></button>}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

// Review step for filing unlinked question collections into a course. Nothing
// changes until the learner presses the file button; the notice that follows
// carries an in-place undo.
import { useState } from "react";
import type { Workspace } from "./model";
import type { CollectionGroup } from "./collection-groups";
import { alphabeticalCourses } from "./course-workspace";
import { fileCollections, suggestCourse } from "./collection-filing";

export default function FileCollections({ w, groups, change, undoId, goBack }: {
  w: Workspace;
  groups: CollectionGroup[];
  /** Joins a change with the newest workspace. */
  change: (fn: (current: Workspace) => Workspace) => number | undefined;
  undoId?: number;
  goBack?: (id: number) => void;
}) {
  const open = groups.filter((g) => g.kind !== "course");
  const courses = alphabeticalCourses(w.courses.filter((c) => !c.demo || w.courses.every((x) => x.demo)));
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [courseId, setCourseId] = useState("");
  const [done, setDone] = useState<{ text: string; step?: number }>();
  if (!open.length && !done) return null;
  const course = courses.find((c) => c.id === courseId);
  const toggle = (ids: string[], on: boolean) => setTicked((t) => {
    const next = new Set(t);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });
  const apply = () => {
    if (!course || !ticked.size) return;
    const ids = [...ticked];
    const text = `Filed ${ids.length} ${ids.length === 1 ? "collection" : "collections"} into ${course.title}.`;
    setDone({ text, step: change((now) => fileCollections(now, ids, course.id)) });
    setTicked(new Set());
  };
  return (
    <details className="panel collection-group file-collections">
      <summary>File collections into a course ({open.reduce((n, g) => n + g.collections.length, 0)} not in a course)</summary>
      <p className="muted">Tick the collections to file, pick a course and review. Nothing moves until you press the button.</p>
      {open.map((g) => {
        const ids = g.collections.map((c) => c.id), all = ids.every((id) => ticked.has(id));
        const suggestion = suggestCourse(g.label, courses);
        return (
          <fieldset key={g.kind + g.label}>
            <legend>
              <label className="file-collections-pick">
                <input type="checkbox" checked={all} onChange={(e) => {
                  toggle(ids, e.target.checked);
                  if (e.target.checked && !courseId && suggestion) setCourseId(suggestion.id);
                }} />
                <span>{g.label} ({ids.length})</span>
              </label>
            </legend>
            {suggestion && <p className="muted small">Suggested course: {suggestion.title}</p>}
            {g.collections.map((c) => (
              <label key={c.id} className="file-collections-pick">
                <input type="checkbox" checked={ticked.has(c.id)} onChange={(e) => toggle([c.id], e.target.checked)} />
                <span>{c.title}</span>
                <span className="muted small">{c.items.length} questions</span>
              </label>
            ))}
          </fieldset>
        );
      })}
      <div className="row wrap file-collections-apply">
        <label>
          Course
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">Choose a course</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <button disabled={!course || !ticked.size} onClick={apply}>
          {course && ticked.size ? `File ${ticked.size} ${ticked.size === 1 ? "collection" : "collections"} into ${course.title}` : "File collections"}
        </button>
      </div>
      {done && (
        <p role="status" className="notice">
          {done.text}{" "}
          {/* Takes back this filing only. It goes away once another change has taken its place. */}
          {goBack && done.step !== undefined && done.step === undoId && <button className="quiet small" onClick={() => { goBack(done.step!); setDone(undefined); }}>Undo</button>}
          <button aria-label="Dismiss message" onClick={() => setDone(undefined)}>✕</button>
        </p>
      )}
    </details>
  );
}

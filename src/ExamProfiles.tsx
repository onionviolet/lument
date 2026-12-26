import type { Refusable } from "./useWorkspace";
import { useEffect, useRef, useState } from "react";
import type { Workspace } from "./model";
import {
  EXAM_FORMATS, NO_PROFILE, UNKNOWN, isKnown, newExamProfile, profileChoice,
  removeExamProfile, saveExamProfile,
  type ExamFormat, type ExamPart, type ExamProfile, type Known,
} from "./exam-profile";
import { examProfiles, presetFixed, profileForChoice } from "./exam-profile-emt";

// Practice › Questions: choose an exam profile, read what is known about the
// exam, and fill in the rest with where it says so. Unknown stays unknown.
// One-shot hand-off from Today: open this profile's editor on arrival. Tab storage only.
const EDIT_KEY = "lumen.exam-profile-edit.v1";
export function requestProfileEdit(id: string) { try { sessionStorage.setItem(EDIT_KEY, id); } catch { /* the editor opens by hand */ } }
const editRequested = (id: string) => { try { return sessionStorage.getItem(EDIT_KEY) === id; } catch { return false; } };

export default function ExamProfiles({ w, change, choice, choose, blocked }: {
  w: Workspace;
  change: (w: Workspace) => Refusable;
  choice: string;
  choose: (choice: string) => void;
  blocked: boolean;
}) {
  const profiles = examProfiles(w);
  const profile = profileForChoice(w, choice);
  const [creating, setCreating] = useState(false);
  const firstProfile = !profile && !(w.examProfiles || []).length;
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const create = () => {
    const p = newExamProfile(title, courseId || undefined, Date.now(), `exam-profile-${crypto.randomUUID()}`);
    if (change(saveExamProfile(w, p, p.created)) === false) return;
    choose(p.id);
    setCreating(false);
    setTitle("");
    setCourseId("");
  };
  return (
    <section className="panel exam-profiles" aria-label="Practice options">
      <div className="row wrap exam-profile-pick">
        <label>Exam profile
          <select aria-label="Exam profile" value={profile ? choice : NO_PROFILE} onChange={(e) => choose(e.target.value)}>
            <option value={NO_PROFILE}>None: my courses and study material</option>
            {profiles.map((p) => <option key={p.id} value={profileChoice(p)}>{p.title}</option>)}
          </select>
        </label>
        {!creating && <button disabled={blocked} onClick={() => setCreating(true)}>New exam profile</button>}
      </div>
      {firstProfile && !creating && (
        <p className="muted small">An exam profile records an exam's date, length, aids and parts, so a rehearsal can match it. No profile saved yet.</p>
      )}
      {creating && (
        <form className="exam-profile-new" aria-label="New exam profile" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <label>Exam name<input value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} /></label>
          {w.courses.length > 0 && (
            <label>Course
              <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                <option value="">No course</option>
                {w.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
          )}
          <p className="muted small">Date, length, aids and parts start as unknown. Fill each in from the syllabus or exam announcement.</p>
          <div className="row wrap">
            <button className="primary" type="submit" disabled={!title.trim()}>Create profile</button>
            <button type="button" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </form>
      )}
      {/* While a new profile is being made, the chosen one steps aside so only one exam is on screen. */}
      {profile && <div hidden={creating}><ProfileDetails key={profile.id + profile.updated} w={w} change={change} profile={profile} blocked={blocked}
        remove={() => { change(removeExamProfile(w, profile.id)); choose(profile.preset ? choice : NO_PROFILE); }} /></div>}
    </section>
  );
}

const unknownCount = (p: ExamProfile) =>
  ([p.window, p.durationMinutes, p.aids, ...p.parts.flatMap((x) => [x.format, x.count, x.points])] as Known<unknown>[]).filter((k) => !isKnown(k)).length;

function Fact<T>({ k, show }: { k: Known<T>; show: (v: T) => string }) {
  if (!isKnown(k)) return <span className="exam-unknown">Unknown</span>;
  return <>{show(k.value)} <span className="muted small">({k.from})</span></>;
}
const showWindow = (v: { start: string; end?: string }) => (v.end && v.end !== v.start ? `${v.start} to ${v.end}` : v.start).replace("T", " ");

function ProfileDetails({ w, change, profile, blocked, remove }: {
  w: Workspace; change: (w: Workspace) => Refusable; profile: ExamProfile; blocked: boolean; remove: () => void;
}) {
  const [editing, setEditing] = useState(() => editRequested(profile.id));
  useEffect(() => { try { sessionStorage.removeItem(EDIT_KEY); } catch { /* nothing to clear */ } }, []);
  const stored = (w.examProfiles || []).some((p) => p.id === profile.id);
  const course = profile.courseId ? w.courses.find((c) => c.id === profile.courseId) : undefined;
  const unknown = unknownCount(profile);
  return (
    <details className="exam-profile" open={editing || undefined}>
      <summary>Exam details{unknown ? `: ${unknown} unknown` : ""}</summary>
      {editing ? (
        <ProfileEditor w={w} profile={profile} cancel={() => setEditing(false)}
          save={(p) => { if (change(saveExamProfile(w, p)) !== false) setEditing(false); }} />
      ) : (
        <>
          <dl className="exam-facts">
            {profile.courseId && <><dt>Course</dt><dd>{course?.title ?? <span className="exam-unknown">Course no longer exists</span>}</dd></>}
            <dt>Date or window</dt><dd><Fact k={profile.window} show={showWindow} /></dd>
            <dt>Duration</dt><dd><Fact k={profile.durationMinutes} show={(m) => `${m} minutes`} /></dd>
            <dt>Aids</dt><dd><Fact k={profile.aids} show={(a) => a} /></dd>
          </dl>
          <div className="quiz-table-wrap">
            <table className="quiz-table quiz-diagnostics">
              <caption>Parts</caption>
              <thead><tr><th scope="col">Part</th><th scope="col">Format</th><th scope="col">Questions</th><th scope="col">Points</th></tr></thead>
              <tbody>
                {profile.parts.map((x) => (
                  <tr key={x.id}>
                    <th scope="row">{x.label}</th>
                    <td data-label="Format"><Fact k={x.format} show={(f) => EXAM_FORMATS[f]} /></td>
                    <td data-label="Questions"><Fact k={x.count} show={String} /></td>
                    <td data-label="Points"><Fact k={x.points} show={String} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">Unknown details stay unknown until you add them with where the instructor or blueprint says so. Lumen does not guess them.</p>
          <div className="row wrap">
            <button disabled={blocked} onClick={() => setEditing(true)}>Edit exam details</button>
            {stored && <button disabled={blocked} onClick={remove}>{profile.preset ? "Restore built-in EMT details" : "Remove exam profile"}</button>}
          </div>
          {stored && !profile.preset && <p className="muted small">Removing a profile keeps every question, quiz and score.</p>}
        </>
      )}
    </details>
  );
}

// One editable fact: a value with its source, or Unknown.
type Draft = { unknown: boolean; value: string; from: string };
const draftOf = <T,>(k: Known<T>, text: (v: T) => string): Draft =>
  isKnown(k) ? { unknown: false, value: text(k.value), from: k.from } : { unknown: true, value: "", from: "" };

function KnownInput({ label, d, set, type = "text", options, invalid }: {
  label: string; d: Draft; set: (d: Draft) => void; type?: string; options?: Record<string, string>;
  /** The aria-label of this fact's field that failed validation, if any. */
  invalid?: string;
}) {
  const bad = (name: string) => (invalid === name ? { "aria-invalid": true, "aria-describedby": "exam-edit-error" } : {});
  return (
    <fieldset className="exam-known">
      <legend>{label}</legend>
      <label className="check"><input type="checkbox" checked={d.unknown} onChange={(e) => set({ ...d, unknown: e.target.checked })} />Unknown</label>
      {!d.unknown && <>
        {options ? (
          <label>Value
            <select aria-label={`${label} value`} {...bad(`${label} value`)} value={d.value} onChange={(e) => set({ ...d, value: e.target.value })}>
              <option value="">Choose</option>
              {Object.entries(options).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
        ) : (
          <label>Value<input aria-label={`${label} value`} {...bad(`${label} value`)} type={type} value={d.value} onChange={(e) => set({ ...d, value: e.target.value })} /></label>
        )}
        <label>Where it says so<input aria-label={`${label} source`} {...bad(`${label} source`)} value={d.from} maxLength={500} placeholder="Syllabus page 3, announcement of Dec 1" onChange={(e) => set({ ...d, from: e.target.value })} /></label>
      </>}
    </fieldset>
  );
}

function ProfileEditor({ w, profile, save, cancel }: {
  w: Workspace; profile: ExamProfile; save: (p: ExamProfile) => void; cancel: () => void;
}) {
  const [title, setTitle] = useState(profile.title);
  const [courseId, setCourseId] = useState(profile.courseId ?? "");
  const [start, setStart] = useState(draftOf(profile.window, (v) => v.start));
  const [end, setEnd] = useState(isKnown(profile.window) ? profile.window.value.end ?? "" : "");
  const [duration, setDuration] = useState(draftOf(profile.durationMinutes, String));
  const [aids, setAids] = useState(draftOf(profile.aids, (v) => v));
  const [parts, setParts] = useState(profile.parts.map((x) => ({
    id: x.id, label: x.label, format: draftOf(x.format, String), count: draftOf(x.count, String), points: draftOf(x.points, String),
  })));
  // An error names the field it is about, so focus can go there and the field is marked invalid.
  const [error, setError] = useState<{ text: string; field?: string }>();
  // The marked field clears once it is edited; the message stays until the next save.
  const [marked, setMarked] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!error) return;
    const target = error.field && form.current?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(error.field)}"]`);
    (target || form.current?.querySelector<HTMLElement>("#exam-edit-error"))?.focus();
  }, [error]);
  const fail = (text: string, field?: string): never => { throw Object.assign(new Error(text), { field }); };
  const fixed = presetFixed(profile);
  // `label` is the KnownInput label, so `${label} value` and `${label} source` name its inputs.
  const num = (d: Draft, ok: (n: number) => boolean, what: string, label = what): Known<number> => {
    if (d.unknown) return UNKNOWN;
    const n = Number(d.value);
    if (!d.value.trim() || !ok(n)) fail(`${what} needs a valid number, or mark it unknown.`, `${label} value`);
    if (!d.from.trim()) fail(`${what} needs where it says so, or mark it unknown.`, `${label} source`);
    return { value: n, from: d.from.trim() };
  };
  const txt = <T extends string,>(d: Draft, what: string, label = what): Known<T> => {
    if (d.unknown) return UNKNOWN;
    if (!d.value.trim()) fail(`${what} needs a value, or mark it unknown.`, `${label} value`);
    if (!d.from.trim()) fail(`${what} needs where it says so, or mark it unknown.`, `${label} source`);
    return { value: d.value.trim() as T, from: d.from.trim() };
  };
  const submit = () => {
    try {
      if (!title.trim()) fail("The exam needs a name.", "Exam name");
      const window: ExamProfile["window"] = start.unknown ? UNKNOWN : (() => {
        if (!start.value) fail("Date or window needs a start, or mark it unknown.", "Date or window value");
        if (end && end < start.value) fail("The window ends before it starts.", "Window ends");
        if (!start.from.trim()) fail("Date or window needs where it says so, or mark it unknown.", "Date or window source");
        return { value: end && end !== start.value ? { start: start.value, end } : { start: start.value }, from: start.from.trim() };
      })();
      const nextParts: ExamPart[] = fixed ? profile.parts.map((x, i) => ({ ...x, label: parts[i].label.trim() || x.label, points: num(parts[i].points, (n) => Number.isFinite(n) && n > 0 && n <= 10000, `${x.label} points`, `${parts[i].label || `Part ${i + 1}`} points`) })) : parts.map((x, i) => {
        const name = x.label.trim() || `Part ${i + 1}`;
        const field = x.label || `Part ${i + 1}`;
        return {
          id: x.id, label: name,
          format: txt<ExamFormat>(x.format, `${name} format`, `${field} format`),
          count: num(x.count, (n) => Number.isInteger(n) && n >= 1 && n <= 1000, `${name} questions`, `${field} questions`),
          points: num(x.points, (n) => Number.isFinite(n) && n > 0 && n <= 10000, `${name} points`, `${field} points`),
        };
      });
      save({
        ...profile,
        title: title.trim(),
        ...(courseId ? { courseId } : { courseId: undefined }),
        window,
        durationMinutes: fixed ? profile.durationMinutes : num(duration, (n) => Number.isInteger(n) && n >= 1 && n <= 1440, "Duration", "Duration in minutes"),
        aids: txt<string>(aids, "Aids"),
        parts: nextParts,
      });
    } catch (e) {
      const field = (e as { field?: string }).field;
      setError({ text: (e as Error).message, field });
      setMarked(field);
    }
  };
  const setPart = (i: number, patch: Partial<(typeof parts)[number]>) => setParts(parts.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <form ref={form} className="exam-profile-edit" aria-label="Edit exam details"
      onChange={(e) => { if (marked && (e.target as HTMLElement).getAttribute("aria-label") === marked) setMarked(undefined); }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label>Exam name<input aria-label="Exam name" {...(marked === "Exam name" ? { "aria-invalid": true, "aria-describedby": "exam-edit-error" } : {})} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
      {w.courses.length > 0 && (
        <label>Course
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">No course</option>
            {w.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
      )}
      <KnownInput label="Date or window" d={start} set={setStart} type="date" invalid={marked} />
      {!start.unknown && <label>Window ends, optional<input aria-label="Window ends" {...(marked === "Window ends" ? { "aria-invalid": true, "aria-describedby": "exam-edit-error" } : {})} type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>}
      {fixed
        ? <p className="muted small">Duration, question count and format follow the mock exam Lumen runs, so they are not edited here.</p>
        : <KnownInput label="Duration in minutes" d={duration} set={setDuration} type="number" invalid={marked} />}
      <KnownInput label="Aids" d={aids} set={setAids} invalid={marked} />
      {parts.map((x, i) => (
        <fieldset key={x.id} className="exam-part">
          <legend>{x.label || `Part ${i + 1}`}</legend>
          <label>Part name<input value={x.label} maxLength={200} onChange={(e) => setPart(i, { label: e.target.value })} /></label>
          {!fixed && <KnownInput label={`${x.label || `Part ${i + 1}`} format`} d={x.format} set={(d) => setPart(i, { format: d })} options={EXAM_FORMATS} invalid={marked} />}
          {!fixed && <KnownInput label={`${x.label || `Part ${i + 1}`} questions`} d={x.count} set={(d) => setPart(i, { count: d })} type="number" invalid={marked} />}
          <KnownInput label={`${x.label || `Part ${i + 1}`} points`} d={x.points} set={(d) => setPart(i, { points: d })} type="number" invalid={marked} />
          {!fixed && parts.length > 1 && <button type="button" onClick={() => setParts(parts.filter((_, j) => j !== i))}>Remove {x.label || `part ${i + 1}`}</button>}
        </fieldset>
      ))}
      {!fixed && parts.length < 20 && <button type="button" onClick={() => {
        const n = parts.length + 1;
        const unknown = { unknown: true, value: "", from: "" };
        setParts([...parts, { id: `part-${Date.now().toString(36)}`, label: `Part ${n}`, format: unknown, count: unknown, points: unknown }]);
      }}>Add a part</button>}
      {error && <p id="exam-edit-error" role="alert" className="error" tabIndex={-1}>{error.text}</p>}
      <div className="row wrap">
        <button className="primary" type="submit">Save exam details</button>
        <button type="button" onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}


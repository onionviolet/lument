import { jumpTo } from "./frame/scroll";
import { holdsQuit } from "./slow-jobs";
import { useFollowSaved, useKeptText } from "./typing";
import type { Refusable } from "./useWorkspace";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollRegion } from "./ScrollRegion";
import { cellResultMessage, cellStates, ResultCell } from "./cell-results";
import type { Course, Workspace } from "./model";
import {
  askedCells,
  checkHint,
  currentAttempts,
  currentRevision,
  diffSheets,
  revisionMarks,
  itemStanding,
  sectionStanding,
  guideLock,
  gradeCheck,
  gradeTable,
  finishGuideImport,
  moveGuideToCourse,
  itemView,
  keyMark,
  answerKey,
  modelKey,
  modelResponse,
  patternKey,
  readAnswer,
  readModelState,
  readTranslationState,
  currentCheck,
  translationKey,
  translationResponse,
  translationStateKey,
  TRANSLATION_MAX,
  predictKey,
  predictStateKey,
  tableRule,
  traceLabel,
  traceResponse,
  tableResponse,
  writeAnswer,
  checkKey,
  MODEL_ANSWER_MAX,
  policyFor,
  progressFor,
  recordAttempt,
  saveProgress,
  savePolicy,
  type CoursePolicy,
  type GuideAttempt,
  type GuideProgress,
  type ItemView,
  type StudyGuide,
} from "./guide";
import { profileWindows, type ProfileWindow } from "./exam-profile";
import { PREDICT_MAX, checkKeyText, inline, lessonParts, refText, visualDocument, type FillTable, type StudySheet, type Visual } from "./study-sheet";
import { draftQuestionFromGuideItem } from "./guide-question";
import { ModelAnswerWidget } from "./ModelAnswerWidget";
import { CodeBlock } from "./CodeBlock";
import { PatternTableWidget } from "./PatternTableWidget";
import { PredictOutputWidget } from "./PredictOutputWidget";
import { TranslationBoxWidget } from "./TranslationBoxWidget";
import { StudySheetView, readSheetFile } from "./StudySheetView";
import { GUIDE_EXAMPLE, GUIDE_PROMPT, guideFromText, guideSummary, wordsAsTyped } from "./guide-from-text";
import { readSourceFile, type ImportedDocument } from "./documents";

// Interactive study guides (SG1-SG3, SG5 for math). Explanation first: every
// worked step can be read without attempting anything. "Try it first" only hides
// the steps until you attempt or ask for them.
type Props = {
  w: Workspace;
  /** Undoable changes: imports, reader state and course policy. */
  change: (next: Workspace) => Refusable;
  /** Attempts are learning evidence and are not undone. */
  record: (next: Workspace) => Refusable;
};

const Html = ({ text, as: Tag = "span", className }: { text: string; as?: "span" | "p" | "div" | "li"; className?: string }) => (
  <Tag className={className} dangerouslySetInnerHTML={{ __html: inline(text) }} />
);

async function readText(file: File, max: number) {
  if (file.size > max) throw new Error(`${file.name} is larger than ${Math.round(max / 1_000_000)} MB.`);
  return file.text();
}

export function StudyGuides({
  w, change, record, changeLatest, notify, guideId, block, onOpen, openInCourse,
}: Props & {
  changeLatest: Parameters<typeof finishGuideImport>[0];
  /** Says something outside this page, for an import that fails after the page was left. */
  notify?: (message: string) => void;
  /** The open guide when navigation owns it (hash guide=). */
  guideId?: string;
  /** An item to show and focus (hash block=). */
  block?: string;
  onOpen?: (id: string) => void;
  /** A guide that belongs to a course opens on that course's Guide tab. */
  openInCourse?: (guide: StudyGuide) => void;
}) {
  const guides = w.guides || [];
  const [localId, setLocalId] = useState("");
  const openId = onOpen ? guideId ?? "" : localId;
  const setOpenId = (id: string) => (onOpen ? onOpen(id) : setLocalId(id));
  const [result, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, setPending] = useState(0);
  const pendingText = pending === 1 ? "Reading guide file…" : `Reading ${pending} guide files…`;
  const message = pending ? { text: result ? `${result.text} ${pendingText}` : pendingText, error: result?.error } : result;
  const [sheetFile, setSheetFile] = useState<File | null>(null);
  const [readingId, setReadingId] = useState("");
  const [pasted, setPasted] = useState("");
  const [read, setRead] = useState<ImportedDocument>();
  const reader = useRef<AbortController>(undefined);
  const [copied, setCopied] = useState("");
  const [reviewFile, setReviewFile] = useState<File | null>(null);
  // Clear the submitted files at the start so a late import cannot clear the next selection.
  const [pickerKey, setPickerKey] = useState(0);
  const [courseId, setCourseId] = useState("");
  const [preview, setPreview] = useState<StudySheet | null>(null);
  const [previewError, setPreviewError] = useState("");
  const open = guides.find((g) => g.id === openId);

  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  // An import that failed stays named when another one finishes after it.
  const report = (text: string, error = false) => setMessage((last) => (last?.error ? { text: `${last.text} ${text}`, error: true } : { text, error }));

  const runImport = () => (shared ? holdsQuit(bringIn()) : makeOne());
  // An ordinary sheet: a file, a reading that is already here, or pasted words. It is read as it is picked, so the page
  // can say what it found before anything is made.
  const reading = w.sources.find((s) => s.id === readingId), now = reading?.revisions.find((r) => r.id === reading.current), shared = !!sheetFile && /\.json$/i.test(sheetFile.name);
  const typed = useMemo(() => { const from = read ?? now; return from ? wordsAsTyped(from) : ""; }, [read, now]);
  const plain = sheetFile && !shared ? { text: typed, name: sheetFile.name, title: read?.title } : reading ? { text: typed, name: reading.title, id: "reading-" + reading.id, title: reading.title } : pasted.trim() ? { text: pasted, name: "Pasted text" } : undefined;
  const busy = !!sheetFile && !read;
  const found = useMemo((): { sheet?: StudySheet; problem?: string } => {
    if (!plain || busy) return {};
    try { return { sheet: guideFromText(plain.text, plain) }; } catch (e) { return { problem: (e as Error).message }; }
  }, [plain?.text, plain?.name, plain?.id, busy]);
  function choose(from: { file?: File; reading?: string; text?: string }) {
    reader.current?.abort(); const mine = reader.current = new AbortController(), file = from.file;
    setSheetFile(file ?? null); setReadingId(from.reading ?? ""); setPasted(from.text ?? ""); setRead(undefined); setMessage(null);
    if (!file) setPickerKey((k) => k + 1);
    else if (!/\.json$/i.test(file.name)) readSourceFile(file, mine.signal, () => {}).then((r) => { if (!mine.signal.aborted) setRead(r); }, (e) => { if (!mine.signal.aborted) { choose({}); report(`${file.name}: ${(e as Error).message}`, true); } });
  }
  useEffect(() => () => reader.current?.abort(), []);
  function makeOne() {
    if (!found.sheet || !plain) return;
    try {
      const asText = /\.(md|markdown|txt)$/i.test(plain.name), imported = finishGuideImport(changeLatest, w, found.sheet, { courseId: courseId || undefined,
        ...(reading ? { readingId: reading.id } : { review: { name: asText ? plain.name : plain.name + ".txt", text: plain.text } }) });
      choose({}); report(imported.text); setOpenId(imported.guideId);
    } catch (e) { report((e as Error).message, true); }
  }
  async function bringIn() {
    if (!sheetFile) return;
    setPending((count) => count + 1);
    setMessage(null);
    setSheetFile(null);
    setReviewFile(null);
    setPickerKey((k) => k + 1);
    try {
      let sheet: StudySheet;
      try {
        sheet = JSON.parse(await readText(sheetFile, 5_000_000));
      } catch (e) {
        throw new Error((e as Error).message.includes("larger") ? (e as Error).message : "That guide file is not valid JSON.");
      }
      const review = reviewFile ? { name: reviewFile.name, text: await readText(reviewFile, 2_000_000) } : undefined;
      const imported = finishGuideImport(changeLatest, w, sheet, { courseId: courseId || undefined, review });
      report(imported.text);
      setOpenId(imported.guideId);
    } catch (e) {
      const text = `${sheetFile.name}: ${(e as Error).message}`;
      if (here.current) report(text, true); else notify?.(text);
    } finally {
      setPending((count) => count - 1);
    }
  }

  if (open) return <GuideView key={open.id} w={w} guide={open} change={change} record={record} close={() => setOpenId("")} message={message} block={block} />;
  const loose = guides.filter((g) => !g.courseId || !w.courses.some((c) => c.id === g.courseId));
  const inCourses = guides.filter((g) => !loose.includes(g));
  const row = (g: StudyGuide) => {
    const rev = currentRevision(g);
    const course = w.courses.find((c) => c.id === g.courseId);
    return (
      <li key={g.id}>
        <button className="guide-row" onClick={() => {
          setMessage(null);
          if (course && openInCourse) openInCourse(g);
          else setOpenId(g.id);
        }}>
          <strong>{g.title}</strong>
          <span className="muted small">
            {rev.sheet.questions.length} items · revision {g.revisions.length}
            {course ? ` · ${course.title}` : ""}
          </span>
        </button>
      </li>
    );
  };

  return (
    <section className="study-guides" aria-labelledby="guides-title">
      <h1 id="guides-title">Study guides</h1>
      <p className="muted">Go through questions one at a time: the worked steps, your own answer, then the check.</p>
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? "error" : "notice"}>
          {message.text}
        </p>
      )}
      {guides.length ? (
        <>
          {loose.length > 0 && <>
            <h2>Guides in no course</h2>
            <ul className="guide-list" aria-label="Your study guides">{loose.map(row)}</ul>
          </>}
          {inCourses.length > 0 && <>
            <h2>Guides in your courses</h2>
            <p className="muted small">Each opens on its course's Guide tab.</p>
            <ul className="guide-list" aria-label="Study guides in courses">{inCourses.map(row)}</ul>
          </>}
        </>
      ) : <p className="muted">No study guides yet.</p>}
      <div className="panel guide-import">
        <h2>Make a guide</h2>
        <p className="muted small">Start from a review sheet or problem set with numbered questions. Worked steps and answers come along if they are written there. Lumen adds none of its own.</p>
        <div className="guide-import-fields">
          <label>
            A file
            <input key={"sheet" + pickerKey} type="file" accept=".pdf,.docx,.md,.markdown,.txt,.json" aria-label="Guide file" onChange={(e) => choose({ file: e.target.files?.[0] })} />
            <small className="muted">PDF, Word, text, or a guide someone shared</small>
          </label>
          {w.sources.length > 0 && <label>
            Or a reading in your Library
            <select value={readingId} onChange={(e) => choose({ reading: e.target.value })}>
              <option value="">Choose a reading</option>
              {[...w.sources].sort((a, b) => a.title.localeCompare(b.title)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </label>}
          <label className="guide-paste">
            Or paste it
            <textarea rows={4} value={pasted} placeholder={"1. What is a derivative?\n   Answer: the slope of the tangent line"} onChange={(e) => (sheetFile || readingId ? choose({ text: e.target.value }) : setPasted(e.target.value))} />
          </label>
          {w.courses.length > 0 && <label>
            Course
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">No course</option>
              {w.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>}
        </div>
        {plain && <p role="status">{busy ? "Reading the file…" : found.problem ?? `Found ${guideSummary(found.sheet!)}.`}</p>}
        <div className="row wrap">
          <button className="primary" disabled={shared ? false : !found.sheet} onClick={runImport}>
            {shared ? "Import study guide" : "Make study guide"}
          </button>
        </div>
        <details>
          <summary>No sheet yet? Let an AI write one</summary>
          <p>Copy the instructions, give them to the AI you use together with your notes, and paste what comes back above. Read it before you trust it: an AI can get an answer wrong.</p>
          <div className="row wrap">
            <button onClick={async () => { try { await navigator.clipboard.writeText(GUIDE_PROMPT); setCopied("Copied."); } catch { setCopied("Couldn't copy. The shape is shown below."); } }}>Copy instructions for an AI</button>
            {copied && <span className="small" role="status">{copied}</span>}
          </div>
          <p className="muted small">This is the shape it will use, and you can write one by hand the same way:</p>
          <pre className="context-preview" tabIndex={0}>{GUIDE_EXAMPLE}</pre>
        </details>
        <details>
          <summary>Add the original sheet to a shared guide</summary>
          <label>
            Original review, optional (.md or .txt)
            <input key={"review" + pickerKey} type="file" accept=".md,.markdown,.txt,text/plain,text/markdown" aria-label="Original review file" onChange={(e) => { setReviewFile(e.target.files?.[0] ?? null); setMessage(null); }} />
          </label>
          <p className="muted small">It is kept on this device as a source. Importing the same guide again adds nothing; a changed guide becomes a new revision.</p>
        </details>
      </div>
      <details className="panel">
        <summary>Preview a study sheet without importing</summary>
        <p className="muted small">View a sheet (.sheet.json) in the same illustrated format as the PDF. Nothing is stored.</p>
        <input
          type="file"
          accept=".json,application/json"
          aria-label="Study sheet file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              setPreview(await readSheetFile(f));
              setPreviewError("");
            } catch (err) {
              setPreview(null);
              setPreviewError((err as Error).message);
            }
          }}
        />
        {previewError && <p className="error" role="alert">{previewError}</p>}
        {preview && <StudySheetView sheet={preview} />}
      </details>
    </section>
  );
}

function fmtTime(t: number) {
  return new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// A course's Guide tab: the course's guides, most recently updated first.
export function CourseGuide({
  w, change, record, course, guideId, block, choose, drillNotes,
}: Props & { drillNotes?: Record<string, string>; course: Course; guideId?: string; block?: string; choose: (id: string) => void }) {
  const guides = (w.guides || []).filter((g) => g.courseId === course.id).sort((a, b) => b.updated - a.updated);
  const guide = guides.find((g) => g.id === guideId) ?? guides[0];
  if (!guide) return null;
  return (
    <>
      {guides.length > 1 && (
        <label className="course-guide-pick">
          Study guide
          <select value={guide.id} onChange={(e) => choose(e.target.value)}>
            {guides.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        </label>
      )}
      <GuideView key={guide.id} w={w} guide={guide} change={change} record={record} close={() => {}} message={null}
        block={guide.id === guideId ? block : undefined} drillNotes={drillNotes} embedded />
    </>
  );
}

/** One predicate for "this course has a guide": the page, the Desk and the location bar all read it. */
export const courseGuides = (w: Pick<Workspace, "guides">, courseId: string) =>
  (w.guides ?? []).filter((g) => g.courseId === courseId).sort((a, b) => b.updated - a.updated);

export const hasCourseGuide = (w: Pick<Workspace, "guides">, courseId: string) => courseGuides(w, courseId).length > 0;

function GuideView({
  w,
  guide,
  change,
  record,
  close,
  message,
  block,
  drillNotes,
  embedded = false,
}: Props & { drillNotes?: Record<string, string>; guide: StudyGuide; close: () => void; message: { text: string; error?: boolean } | null; block?: string; embedded?: boolean }) {
  const rev = currentRevision(guide);
  const sheet = rev.sheet;
  const policy = policyFor(w, guide);
  const progress = progressFor(w, guide);
  const lock = guideLock(w, guide, Date.now());
  const attempts = currentAttempts(w, guide);
  const older = (w.guideAttempts || []).filter((a) => a.guideId === guide.id && a.revisionId !== rev.id);
  const earlier = older.length;
  const carried = new Set(older.map((a) => a.id));
  const previous = guide.revisions.length > 1 ? guide.revisions[guide.revisions.length - 2] : undefined;
  const diff = useMemo(() => (previous ? diffSheets(previous.sheet, sheet) : undefined), [previous, sheet]);
  const revMarks = useMemo(() => revisionMarks(previous?.sheet, sheet), [previous, sheet]);
  const course = w.courses.find((c) => c.id === guide.courseId);
  const src = sheet.source;
  const Title = embedded ? "h2" : "h1";
  const [missing, setMissing] = useState("");
  // SG6: both are view state only. Standing comes from the attempts, never from a stored flag.
  const [weakOnly, setWeakOnly] = useState(false);
  const [shown, setShown] = useState<string[]>([]);
  const seen = useRef(new Set(attempts.map((a) => a.id)));
  const views = sheet.questions.map((q) => itemView(guide, rev.id, q, policy, progress));
  const standing = new Map(views.map((v) => [v.item.id, itemStanding(v, attempts, rev.id)]));
  const weakCount = [...standing.values()].filter((s) => s === "missed").length;
  // A section collapses only when the guide was opened with it already settled; answering in it
  // this session keeps it open, so the item you just finished does not vanish under you.
  const touched = (ids: string[]) => attempts.some((a) => !seen.current.has(a.id) && ids.includes(a.itemId));
  // A link to one item (Today, a quiz miss) lands on that item, or says why not.
  useEffect(() => {
    if (!block) return setMissing("");
    setWeakOnly(false);
    if (lock) return;
    const item = document.getElementById(`guide-item-${block}`);
    if (!item) {
      setMissing(sheet.questions.some((q) => q.id === block) ? "" : block);
      return;
    }
    setMissing("");
    jumpTo(item);
    item.focus?.({ preventScroll: true });
  }, [block, rev.id, !!lock]);

  return (
    <section className="study-guides" aria-labelledby="guide-title">
      {!embedded && (
        <button className="quiet" onClick={close}>
          ← All study guides
        </button>
      )}
      <Title id="guide-title">{sheet.title}</Title>
      {missing && (
        <p className="notice" role="status">
          Item {missing} is not in the current revision of this guide. It may have been removed or renumbered; the changes below list what moved.
        </p>
      )}
      {sheet.subtitle && <p className="muted">{sheet.subtitle}</p>}
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? "error" : "notice"}>
          {message.text}
        </p>
      )}
      <p className="muted small guide-prov">
        Source: {src.label}
        {[src.author, src.file, src.posted && `posted ${src.posted}`, src.retrieved && `retrieved ${src.retrieved}`].filter(Boolean).map((t) => ` · ${t}`)}
        {course ? ` · ${course.title}` : ""} · revision {guide.revisions.length} imported {fmtTime(rev.imported)}
      </p>
      {(w.courses.length > 0 || course) && (
        <label className="guide-course">
          Course
          <select
            value={course ? course.id : ""}
            disabled={!!lock}
            data-tip={lock ? "Locked for an exam window" : "Attempts and progress stay with the guide"}
            onChange={(e) => change(moveGuideToCourse(w, guide.id, e.target.value || undefined))}
          >
            <option value="">No course</option>
            {w.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {diff && (
        <p className="notice" aria-label="Changes from the previous revision">
          Changes from the previous revision: {diff.added.length} new, {diff.changed.length} changed, {diff.removed.length} removed.
          {earlier > 0 && ` ${earlier} attempt${earlier === 1 ? "" : "s"} on earlier revisions kept.`}
          {revMarks.removed.length > 0 && (
            <>
              {" "}
              Removed: {revMarks.removed.map((r) => r.title).join("; ")}.
            </>
          )}
        </p>
      )}
      <PolicyPanel guide={guide} policy={policy} fromProfiles={profileWindows(w, guide.courseId)} change={(p) => change(savePolicy(w, p))} />
      {lock ? (
        <p className="error" role="alert">
          This course is locked for {lock.label || "an exam window"} until {fmtTime(lock.end)}. Its guides open again after that.
        </p>
      ) : (
        <>
          <div className="row wrap guide-toolbar">
            <label className="guide-toggle">
              <input
                type="checkbox"
                checked={progress.tryFirst}
                onChange={(e) => change(saveProgress(w, guide, () => ({ tryFirst: e.target.checked })))}
              />
              Try it first: hide worked steps until I attempt or ask
            </label>
            <button
              type="button"
              className="quiet"
              aria-pressed={weakOnly}
              disabled={!weakOnly && weakCount === 0}
              onClick={() => setWeakOnly(!weakOnly)}
              data-tip="Items whose latest scored attempt was a miss"
            >
              {weakOnly ? `Showing weak spots (${weakCount}) · show all items` : `Weak spots (${weakCount})`}
            </button>
          </div>
          {weakOnly && weakCount === 0 && (
            <p className="notice" role="status">
              No weak spots left on this revision.
            </p>
          )}
          {sheet.readFirst?.rows.length ? (
            <div className="panel guide-readfirst">
              <h2>{sheet.readFirst.title}</h2>
              <ul>
                {sheet.readFirst.rows.map((r, i) => (
                  <li key={i}>
                    <strong>{r.questions}:</strong> <Html text={r.issue} /> <Html text={r.action} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {sheet.styles.map((st, i) => {
            const qs = sheet.questions.filter((q) => q.style === st.id && (!weakOnly || standing.get(q.id) === "missed"));
            if (!qs.length) return null;
            const sec = sectionStanding(sheet.questions.filter((q) => q.style === st.id).map((q) => standing.get(q.id)!));
            const ids = sheet.questions.filter((q) => q.style === st.id).map((q) => q.id);
            const heading = lessonParts(st.lesson).length > 1 ? `Style ${st.number ?? i + 1}: ${st.name}` : st.name;
            const collapsed = !weakOnly && !block && sec.settled && !shown.includes(st.id) && !touched(ids);
            if (collapsed)
              return (
                <section key={st.id} className="guide-style guide-collapsed" aria-label={st.name}>
                  <h2>{heading}</h2>
                  <p className="guide-collapsed-line">
                    <span>
                      Done: {sec.correct} of {sec.counted} correct on the latest try.
                    </span>
                    <button type="button" className="quiet" aria-expanded={false} onClick={() => setShown([...shown, st.id])}>
                      Show section: {st.name}
                    </button>
                  </p>
                </section>
              );
            return (
              <section key={st.id} className="guide-style" aria-label={st.name}>
                <h2>{heading}</h2>
                {lessonParts(st.lesson).length > 0 && <details className="guide-lesson" open>
                  <summary>Lesson</summary>
                  {lessonParts(st.lesson).map(([name, text]) => (
                    <p key={name}>
                      <strong>{name}</strong> <Html text={text} />
                    </p>
                  ))}
                </details>}
                {qs.map((q) => (
                  <GuideItem
                    key={q.id}
                    w={w}
                    guide={guide}
                    revisionId={rev.id}
                    view={views.find((v) => v.item.id === q.id)!}
                    mark={revMarks.marks.get(q.id)}
                    drillNote={drillNotes?.[q.id]}
                    progress={progress}
                    policy={policy}
                    attempts={attempts.filter((a) => a.itemId === q.id)}
                    carried={attempts.some((a) => a.itemId === q.id && carried.has(a.id))}
                    change={change}
                    record={record}
                  />
                ))}
              </section>
            );
          })}
          <details className="guide-print">
            <summary>Print this guide (answers in their own section)</summary>
            <StudySheetView sheet={sheet} />
          </details>
        </>
      )}
    </section>
  );
}

function PolicyPanel({ guide, policy, fromProfiles, change }: { guide: StudyGuide; policy: CoursePolicy; fromProfiles: ProfileWindow[]; change: (p: CoursePolicy) => void }) {
  const [label, setLabel] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const s = Date.parse(start), e = Date.parse(end);
  return (
    <details className="panel guide-policy">
      <summary>Course policy{guide.courseId ? "" : " for this guide"}</summary>
      <label>
        AI help for this course
        <select value={policy.aiHelp} onChange={(ev) => change({ ...policy, aiHelp: ev.target.value as CoursePolicy["aiHelp"] })}>
          <option value="unset">Not set</option>
          <option value="allowed">Allowed</option>
          <option value="not-allowed">Not allowed</option>
        </select>
      </label>
      {policy.aiHelp === "not-allowed" && (
        <p className="muted small" role="status">
          {guide.courseId
            ? "Learning studio reminds you of this before it uses this course's material. You can still use AI."
            : guide.sourceId
              ? "Learning studio reminds you of this before it uses the review behind this guide. You can still use AI."
              : "This is a note for you about this guide. You can still use AI."}
        </p>
      )}
      <p className="muted small">
        Collected work is never solved, keyed or checked. {policy.collected.length} item{policy.collected.length === 1 ? "" : "s"} marked collected by you; items the guide tags as collected are always blocked.
      </p>
      <h3>Exam windows</h3>
      {policy.examWindows.length ? (
        <ul>
          {policy.examWindows.map((x) => (
            <li key={x.id} className="row wrap">
              <span>
                {x.label || "Exam window"}: {fmtTime(x.start)} to {fmtTime(x.end)}
              </span>
              <button className="quiet" onClick={() => change({ ...policy, examWindows: policy.examWindows.filter((y) => y.id !== x.id) })}>
                Remove {x.label || "exam window"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No exam windows. During a window, this course's guides stay closed.</p>
      )}
      {fromProfiles.length > 0 && (
        <ul aria-label="Windows from exam profiles">
          {fromProfiles.map((x) => (
            <li key={x.id}>
              From exam profile {x.label}: {fmtTime(x.start)} to {fmtTime(x.end)}. Change it in the profile.
            </li>
          ))}
        </ul>
      )}
      <div className="row wrap">
        <label>
          Label
          <input value={label} onChange={(ev) => setLabel(ev.target.value)} placeholder="Take-home final" />
        </label>
        <label>
          Starts
          <input type="datetime-local" value={start} onChange={(ev) => setStart(ev.target.value)} />
        </label>
        <label>
          Ends
          <input type="datetime-local" value={end} onChange={(ev) => setEnd(ev.target.value)} />
        </label>
        <button
          disabled={!(s < e)}
          onClick={() => {
            change({ ...policy, examWindows: [...policy.examWindows, { id: crypto.randomUUID(), label: label.trim(), start: s, end: e }] });
            setLabel("");
            setStart("");
            setEnd("");
          }}
        >
          Add exam window
        </button>
      </div>
    </details>
  );
}

function VisualFrame({ visual, label }: { visual: Visual | Visual[]; label: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const doc = useMemo(() => visualDocument(visual), [visual]);
  return (
    <iframe
      ref={ref}
      className="guide-visual"
      title={label}
      sandbox="allow-same-origin"
      srcDoc={doc}
      onLoad={() => {
        const d = ref.current?.contentDocument;
        if (d?.body && ref.current) ref.current.style.height = Math.ceil(d.body.getBoundingClientRect().height) + 8 + "px";
      }}
    />
  );
}

const markLabel = (a: GuideAttempt) => {
  const base = a.mark === "self" ? "self-marked" : a.mark === "printed-key" ? "printed key" : a.mark === "computed-key" ? "computed key" : "AI proposal, not a mark";
  // A key on a code item is the guide's own: Lumen never runs the code.
  return a.rule === "predict-output-v1" || a.rule === "trace-table-v1" ? `${base} from the guide, code not run` : base;
};

function GuideItem({
  w,
  guide,
  revisionId,
  view,
  progress,
  policy,
  attempts,
  carried,
  mark,
  drillNote,
  change,
  record,
}: {
  w: Workspace;
  guide: StudyGuide;
  revisionId: string;
  /** The latest results of the questions linked to this item, when the page drills them. */
  drillNote?: string;
  mark?: "new" | "changed";
  view: ItemView;
  progress: GuideProgress;
  policy: CoursePolicy;
  attempts: GuideAttempt[];
  /** Some of these attempts were made before an edit elsewhere in the guide. */
  carried?: boolean;
  change: (next: Workspace) => Refusable;
  record: (next: Workspace) => Refusable;
}) {
  const q = view.item;
  const saveCheck = (base: Workspace, text: string) => saveProgress(base, guide, (p) => {
    const { [checkKey(view.key)]: _old, ...rest } = p.widgets, next = writeAnswer(text);
    return { widgets: next.length ? { ...rest, [checkKey(view.key)]: next } : rest };
  });
  const box = useKeptText(readAnswer(progress.widgets[checkKey(view.key)]), (text) => { change(saveCheck(w, text)); }), answer = box.text;
  const [result, setResult] = useState<{ correct: boolean; text: string } | null>(null);
  const [drafted, setDrafted] = useState(false);
  const revealed = Math.min(progress.revealed[view.key] ?? 0, view.steps.length);
  const hidden = progress.tryFirst && view.steps.length > 0 && revealed === 0 && attempts.length === 0;
  const learnerCollected = policy.collected.includes(`${guide.id}/${q.id}`);
  const reveal = (n: number) => change(saveProgress(w, guide, (p) => ({ revealed: { ...p.revealed, [view.key]: n } })));
  const setCollected = (on: boolean) =>
    change(savePolicy(w, { ...policy, collected: on ? [...policy.collected, `${guide.id}/${q.id}`] : policy.collected.filter((k) => k !== `${guide.id}/${q.id}`) }));
  const last = attempts.at(-1);
  // The typed output and the check or reveal state are written together, so neither overwrites the other.
  const savePredict = (base: Workspace, text: string, state: string[]) =>
    saveProgress(base, guide, (p) => {
      const { [predictKey(view.key)]: _t, [predictStateKey(view.key)]: _s, ...rest } = p.widgets;
      const next = writeAnswer(text, PREDICT_MAX);
      return { widgets: { ...rest, ...(next.length ? { [predictKey(view.key)]: next } : {}), ...(state.length ? { [predictStateKey(view.key)]: state } : {}) } };
    });

  return (
    <article tabIndex={-1} className={`guide-item${view.collected ? " collected" : ""}`} id={`guide-item-${q.id}`} aria-labelledby={`guide-q-${q.id}`}>
      <header className="guide-item-head" id={`guide-q-${q.id}`}>
        <span className="badge">{q.id}</span>
        {mark && <span className="guide-chip guide-mark">{mark === "new" ? "New in this revision" : "Changed in this revision"}</span>}
        {q.ref ? refText(q.ref) !== q.id.replace(/^Q/, "") && <span className="guide-ref">Source {refText(q.ref)}</span> : <span className="guide-ref draft">Draft: no source location</span>}
        {view.status === "collected" && <span className="guide-chip">Collected work</span>}
        {view.status === "disputed" && <span className="guide-chip">Disputed</span>}
        {q.flag && view.status !== "disputed" && <span className="guide-chip">{q.flag}</span>}
      </header>
      <Html as="p" className="guide-prompt" text={q.prompt} />
      {q.visual && !view.collected && <VisualFrame visual={q.visual} label={`Picture for ${q.id}`} />}
      {view.collected ? (
        <div className="guide-collected">
          <p>Collected or graded work. Lumen does not solve, key or check it.</p>
          {learnerCollected && !q.collected && (
            <button className="quiet" onClick={() => setCollected(false)}>
              Unmark {q.id} as collected work
            </button>
          )}
        </div>
      ) : (
        <>
          {view.readings.length >= 2 && (
            <div className="guide-readings">
              <p className="small">
                {view.disputed
                  ? "This question can be read more than one way. Choose the reading your instructor means; until then it stays out of scoring."
                  : `Reading chosen: ${view.readings[view.reading!].reading}.`}
              </p>
              <div className="row wrap">
                {view.readings.map((r, i) => (
                  <button
                    key={i}
                    aria-pressed={view.reading === i}
                    onClick={() => {
                      setResult(null);
                      change(saveProgress(w, guide, (p) => ({ resolved: { ...p.resolved, [view.key]: i } })));
                    }}
                  >
                    Use reading: {r.reading}
                  </button>
                ))}
              </div>
            </div>
          )}
          {view.code && <CodeBlock id={q.id} code={view.code} />}
          {view.patternTable && (
            <PatternTableWidget
              id={q.id}
              table={view.patternTable}
              saved={progress.widgets[patternKey(view.key)] ?? []}
              onChange={(next) =>
                change(
                  saveProgress(w, guide, (p) => {
                    const { [patternKey(view.key)]: _old, ...rest } = p.widgets;
                    return { widgets: next.length ? { ...rest, [patternKey(view.key)]: next } : rest };
                  }),
                )
              }
            />
          )}
          {view.modelAnswer && (
            <ModelAnswerWidget
              id={q.id}
              model={view.modelAnswer}
              draft={readAnswer(progress.widgets[answerKey(view.key)])}
              saved={progress.widgets[modelKey(view.key)] ?? []}
              onDraft={(text) => {
                const next = writeAnswer(text);
                change(
                  saveProgress(w, guide, (p) => {
                    const { [answerKey(view.key)]: _old, ...rest } = p.widgets;
                    return { widgets: next.length ? { ...rest, [answerKey(view.key)]: next } : rest };
                  }),
                );
              }}
              onState={(next) =>
                change(
                  saveProgress(w, guide, (p) => {
                    const { [modelKey(view.key)]: _old, ...rest } = p.widgets;
                    return { widgets: next.length ? { ...rest, [modelKey(view.key)]: next } : rest };
                  }),
                )
              }
              onMark={(ok) =>
                record(
                  recordAttempt(w, guide, revisionId, view, {
                    part: "self",
                    response: modelResponse(view.modelAnswer!, readModelState(view.modelAnswer!, progress.widgets[modelKey(view.key)])),
                    correct: ok,
                    mark: "self",
                  }),
                )
              }
            />
          )}
          {view.translation && (
            <TranslationBoxWidget
              id={q.id}
              box={view.translation}
              draft={readAnswer(progress.widgets[translationKey(view.key)], TRANSLATION_MAX)}
              saved={progress.widgets[translationStateKey(view.key)] ?? []}
              onDraft={(text) => {
                const next = writeAnswer(text, TRANSLATION_MAX);
                change(
                  saveProgress(w, guide, (p) => {
                    const { [translationKey(view.key)]: _old, ...rest } = p.widgets;
                    return { widgets: next.length ? { ...rest, [translationKey(view.key)]: next } : rest };
                  }),
                );
              }}
              onSave={(text, state) => {
                const next = writeAnswer(text, TRANSLATION_MAX);
                change(
                  saveProgress(w, guide, (p) => {
                    const { [translationKey(view.key)]: _t, [translationStateKey(view.key)]: _s, ...rest } = p.widgets;
                    return { widgets: { ...rest, ...(next.length ? { [translationKey(view.key)]: next } : {}), ...(state.length ? { [translationStateKey(view.key)]: state } : {}) } };
                  }),
                );
              }}
              onMark={(ok, response) => record(recordAttempt(w, guide, revisionId, view, { part: "self", response, correct: ok, mark: "self" }))}
            />
          )}
          {view.predict && (
            <PredictOutputWidget
              id={q.id}
              predict={view.predict}
              draft={readAnswer(progress.widgets[predictKey(view.key)], PREDICT_MAX)}
              saved={progress.widgets[predictStateKey(view.key)] ?? []}
              onDraft={(text) => {
                const next = writeAnswer(text, PREDICT_MAX);
                change(
                  saveProgress(w, guide, (p) => {
                    const { [predictKey(view.key)]: _old, ...rest } = p.widgets;
                    return { widgets: next.length ? { ...rest, [predictKey(view.key)]: next } : rest };
                  }),
                );
              }}
              onSave={(text, state) => change(savePredict(w, text, state))}
              onCheck={(text, state, correct, assisted) =>
                record(
                  recordAttempt(savePredict(w, text, state), guide, revisionId, view, {
                    part: "check",
                    response: [text.slice(0, PREDICT_MAX)],
                    correct,
                    rule: "predict-output-v1",
                    mark: keyMark(view.predict!.key),
                    assisted,
                  }),
                )
              }
            />
          )}
          {view.table && <FillTableWidget w={w} guide={guide} revisionId={revisionId} view={view} table={view.table} progress={progress} record={record} change={change} />}
          {view.check && (
            <form
              className="guide-check"
              onSubmit={(e) => {
                e.preventDefault();
                if (!answer.trim()) return;
                const g = gradeCheck(view.check!, answer);
                box.use();
                record(recordAttempt(saveCheck(w, ""), guide, revisionId, view, { part: "check", response: [answer], correct: g.correct, rule: g.rule, mark: keyMark(view.check!.key) }));
                setResult({ correct: g.correct, text: answer });
              }}
            >
              <label>
                Your answer to {q.id}
                <input value={answer} maxLength={MODEL_ANSWER_MAX} onChange={(e) => { box.type(e.target.value); setResult(null); }} onBlur={box.flush} autoComplete="off" spellCheck={false} />
              </label>
              <button type="submit" disabled={!answer.trim()}>
                Check answer
              </button>
              <p className="muted small">{checkHint(view.check)}</p>
              {result && (
                <p role="status" className={`feedback ${result.correct ? "good" : "wrong"}`}>
                  {result.correct ? `Correct, by the ${view.check.key} key.` : `Not yet: "${result.text}" does not match the ${view.check.key} key. The worked steps show where it comes from.`}
                </p>
              )}
            </form>
          )}
          <div className="guide-steps" aria-label={`Worked steps for ${q.id}`}>
            {hidden ? (
              <button onClick={() => reveal(1)}>Show worked steps for {q.id}</button>
            ) : (
              <>
                <ol>
                  {view.steps.slice(0, revealed).map((s, i) => (
                    <Html key={i} as="li" className="guide-step" text={s} />
                  ))}
                </ol>
                {revealed < view.steps.length ? (
                  <div className="row wrap">
                    <button onClick={() => reveal(revealed + 1)}>
                      {view.steps.length === 1 && view.steps[0].startsWith("Answer: ") ? "Show the answer" : `Show step ${revealed + 1} of ${view.steps.length}`}
                    </button>
                    {view.steps.length - revealed > 1 && (
                      <button className="quiet" onClick={() => reveal(view.steps.length)}>
                        Show all steps
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {view.readings.length >= 2 && (
                      <ul className="guide-reading-keys">
                        {view.readings.map((r, i) => (
                          <li key={i}>
                            <Html text={r.reading} />: <Html text={r.steps} /> = <strong>{r.answer}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                    {view.check && <p className="small">Key: {checkKeyText(view.check)}</p>}
                    {!view.steps.length && <p className="muted small">No worked steps were written for this one.</p>}
                    {view.teach && <Html as="p" className="guide-teach" text={"**Teach:** " + view.teach} />}
                    {!view.check && !view.table && !view.modelAnswer && !view.translation && !view.predict && (
                      <div className="row wrap">
                        <span className="small">Mark yourself:</span>
                        {[true, false].map((ok) => (
                          <button
                            key={String(ok)}
                            onClick={() => record(recordAttempt(w, guide, revisionId, view, { part: "self", response: [], correct: ok, mark: "self" }))}
                          >
                            {ok ? "I had it" : "I missed it"}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
          <div className="row wrap guide-item-foot">
            <span className="muted small">
              {attempts.length
                ? `${attempts.length} attempt${attempts.length === 1 ? "" : "s"} on this ${carried ? "item" : "revision"} · last ${last!.correct === null ? "unmarked" : last!.correct ? "correct" : "missed"} (${markLabel(last!)}${last!.scored ? "" : ", not scored"})`
                : drillNote ? "Not checked on this page" : "No attempts yet"}
              {drillNote && ` · Drill: ${drillNote}`}
            </span>
            {!q.collected && (
              <button
                className="quiet"
                data-tip="Starts an unreviewed question draft linked to this item, so a miss on it can open this block."
                onClick={() => {
                  try {
                    setDrafted(change(draftQuestionFromGuideItem(w, guide, q.id)) !== false);
                  } catch (e) {
                    setDrafted(false);
                  }
                }}
              >
                Draft a question from {q.id}
              </button>
            )}
            <span role="status" className="muted small">{drafted ? "Draft saved. Finish it under Make questions." : ""}</span>
            {q.ref && (
              <button className="quiet" onClick={() => setCollected(true)}>
                Mark {q.id} as collected work
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
}

function FillTableWidget({
  w,
  guide,
  revisionId,
  view,
  table,
  progress,
  change,
  record,
}: {
  w: Workspace;
  guide: StudyGuide;
  revisionId: string;
  view: ItemView;
  table: FillTable;
  progress: GuideProgress;
  change: (next: Workspace) => Refusable;
  record: (next: Workspace) => Refusable;
}) {
  const saved = progress.widgets[view.key] ?? [];
  const asks = askedCells(table).length;
  const [entries, setEntries] = useState<string[]>(() => Array.from({ length: asks }, (_, i) => saved[i] ?? ""));
  const [cells, setCells] = useState<boolean[] | null>(null);
  const kept = Array.from({ length: asks }, (_, i) => saved[i] ?? "");
  useFollowSaved(kept.join("\u0000"), entries.join("\u0000"), () => { setEntries(kept); setCells(null); });
  const persist = (next: string[]) => {
    if (next.join("\u0000") !== saved.join("\u0000")) change(saveProgress(w, guide, (p) => ({ widgets: { ...p.widgets, [view.key]: next } })));
  };
  let n = 0;
  const trace = table.trace === true;
  const labelOf = (ri: number, ci: number) => (trace ? traceLabel(table, ri, ci, view.item.id) : `${view.item.id} row ${ri + 1}, ${table.head[ci]}`);
  const asked: string[] = [];
  table.rows.forEach((r, ri) => r.forEach((c, ci) => { if (c && typeof c === "object") asked.push(labelOf(ri, ci)); }));
  const states = cells ? cellStates(entries, cells) : null;
  return (
    <div className={`guide-table${trace ? " guide-trace" : ""}`}>
      <ScrollRegion label={`${table.caption ?? (trace ? "Trace table" : "Table")} (${view.item.id})`}>
      <table className="quiz-table">
        <thead>
          <tr>
            {table.head.map((h, i) => (
              <th key={i} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => {
                if (!c || typeof c !== "object") return trace && ci === 0 ? <th key={ci} scope="row" data-label={table.head[ci]}>{String(c)}</th> : <td key={ci} data-label={table.head[ci]}>{String(c)}</td>;
                const i = n++;
                const state = states ? states[i] : null;
                return (
                  <td key={ci} data-label={table.head[ci]} className={state ? `guide-cell-${state}` : undefined}>
                    <ResultCell
                      state={state}
                      aria-label={labelOf(ri, ci)}
                      value={entries[i]}
                      {...(trace ? { maxLength: 200, autoComplete: "off", autoCapitalize: "off", spellCheck: false } : { inputMode: "decimal" as const })}
                      onChange={(e) => {
                        const next = entries.slice();
                        next[i] = e.target.value;
                        setEntries(next);
                        setCells(null);
                      }}
                      onBlur={() => persist(entries)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      </ScrollRegion>
      {trace && <p className="muted small">Type each value as the code holds it at that step. Case and digits must match the guide's key, so 3.0 is not 3. Lumen does not run the code.</p>}
      {table.caption && <p className="muted small">{table.caption}</p>}
      <button
        disabled={entries.every((e) => !e.trim())}
        onClick={() => {
          const g = gradeTable(table, entries);
          const withState = saveProgress(w, guide, (p) => ({ widgets: { ...p.widgets, [view.key]: entries } }));
          record(recordAttempt(withState, guide, revisionId, view, { part: "table", response: trace ? traceResponse(table, entries) : tableResponse(table, entries), correct: g.correct, rule: tableRule(table), mark: keyMark(table.key) }));
          setCells(g.cells);
        }}
      >
        Check table for {view.item.id}
      </button>
      {/* Mounted before it has text, so the result is announced. */}
      <p role="status" className={cells ? `feedback ${cells.every(Boolean) ? "good" : "wrong"}` : "sr-only"}>
        {states ? cellResultMessage(asked, states) : ""}
      </p>
    </div>
  );
}

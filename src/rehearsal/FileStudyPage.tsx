import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import sample from "../../studio/examples/rehearsal/study-lab.course.json";
import ChoiceStudy from "./ChoiceStudy";
import tickets from "../../studio/examples/rehearsal/tickets.md?raw";
import station from "../../studio/examples/rehearsal/train-station.md?raw";
import dispatch from "../../studio/examples/rehearsal/dispatch-handoff.md?raw";
import type { Workspace } from "../model";
import { browserDownload } from "../storage";
import {
  acceptRevision, checkLessonKinds, activeRecord, adoptLatest, fileCourse, inFileCourse, latestRevision, manuscript, prepareRevision,
  saveSession, sessionSelection, sourceName, type FileCourse, type FileSession, type Revision,
} from "./course-file";
import { notesCourse } from "./note-lesson";
import { sampleTimingUpdate } from "./sample-timing";
import { fractionProductLabel } from "./draw";
import { meaningKey } from "./lesson";
import { SortStudy, VocabularyStudy } from "./RehearsalStudio";
import "./rehearsal.css";

const sampleSources = { "tickets.md": tickets, "train-station.md": station, "dispatch-handoff.md": dispatch };
let openingSample: Promise<Revision> | undefined;
const openSample = () => openingSample ??= prepareRevision(sample, sampleSources).catch(error => {
  openingSample = undefined;
  throw error;
});

function changes(previous: Revision, next: Revision) {
  const before = previous.file.lessons;
  const after = next.file.lessons;
  const prior = new Map(before.map(lesson => [lesson.id, lesson]));
  const newer = new Set(after.map(lesson => lesson.id));
  let keys = 0;
  let timingAdded = 0;
  const changedAnswers: string[] = [];
  for (const lesson of after) {
    const old = prior.get(lesson.id);
    if (lesson.kind === "vocabulary" && old?.kind === "vocabulary") {
      const words = new Map(old.items.map(item => [item.id, item]));
      for (const item of lesson.items) {
        const was = words.get(item.id);
        if (was && meaningKey(was) !== meaningKey(item)) keys++;
      }
    }
    if (lesson.kind === "choice" && old?.kind === "choice") {
      for (const [index, q] of lesson.questions.entries()) {
        const was = old.questions.find(entry => entry.id === q.id);
        if (!was) continue;
        if (!was.timing && q.timing && lesson.model.kind === "timing") timingAdded++;
        // An AI edit can replace the calculation without touching the option ID.
        // Compare the keyed text and identify the case without revealing either answer.
        const beforeKey = was.options.find(o => o.id === was.key)?.label;
        const afterKey = q.options.find(o => o.id === q.key)?.label;
        if (fractionProductLabel(beforeKey ?? "") !== fractionProductLabel(afterKey ?? "")) {
          keys++;
          changedAnswers.push(`${lesson.title} · case ${index + 1}`);
        }
      }
    }
    if (lesson.kind === "sort" && old?.kind === "sort" &&
        JSON.stringify(old.challenge.placements) !== JSON.stringify(lesson.challenge.placements)) keys++;
  }
  return {
    changed: after.filter(l => prior.has(l.id) && JSON.stringify(l) !== JSON.stringify(prior.get(l.id))).map(l => l.title),
    added: after.filter(lesson => !prior.has(lesson.id)).length,
    removed: before.filter(lesson => !newer.has(lesson.id)).length, keys,
    changedAnswers, timingAdded,
    sources: Object.entries(next.sources).filter(([name, text]) => previous.sources[name] !== text).length,
  };
}

export default function FileStudyPage({ w, change }: {
  w: Workspace;
  change: (update: (state: Workspace) => Workspace, immediate?: boolean) => void;
}) {
  const current = activeRecord(w.fileCourses);
  const [sampleRecord, setSampleRecord] = useState<FileCourse>();
  const [pending, setPending] = useState<{ revision: Revision; base?: string }>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const review = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!pending) return;
    review.current?.focus({ preventScroll: true });
    review.current?.scrollIntoView({ block: "start" });
  }, [pending]);
  const fileInput = useRef<HTMLInputElement>(null);
  const workspace = useRef(w);
  workspace.current = w;
  const course = current ?? sampleRecord;
  const put = (fn: (state: Workspace) => FileCourse, immediate = false) => change(state => ({
    ...state, fileCourses: inFileCourse(state.fileCourses, fn(state)),
  }), immediate);

  useEffect(() => {
    if (current && current.id !== sample.id) return;
    let live = true;
    void openSample().then(next => { if (live) setSampleRecord(fileCourse(next, 0)); })
      .catch(reason => { if (live) setError(String(reason)); });
    return () => { live = false; };
  }, [current?.id]);

  async function readFiles(files: File[]) {
    setPending(undefined);
    setNote("");
    setError("");
    setReading(true);
    try {
      const manifests = files.filter(file => file.name.endsWith(".course.json"));
      const notes = files.length <= 8 && files.every(file => /\.md$/i.test(file.name));
      if (!notes && (manifests.length !== 1 || files.some(file => file !== manifests[0] && !sourceName.test(file.name)) ||
          files.length > 32 || new Set(files.map(file => file.name)).size !== files.length))
        throw new Error("Select up to eight lesson notes, or one .course.json file with its Markdown source files. Keep each file name unique.");
      if (files.some(file => file.size > 400_000)) throw new Error("Each selected file must be smaller than 400 KB.");
      const texts = new Map(await Promise.all(files.map(async file => [
        file.name, new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()),
      ] as const)));
      let value;
      if (notes) {
        const built = await notesCourse(files.map(file => ({ name: file.name, text: texts.get(file.name)! })));
        value = built.file;
        texts.clear();
        for (const [name, body] of Object.entries(built.sources)) texts.set(name, body);
      } else {
        value = JSON.parse(texts.get(manifests[0].name)!);
        texts.delete(manifests[0].name);
      }
      const saved = workspace.current.fileCourses?.find(entry => entry.id === value?.id) ??
        (sampleRecord?.id === value?.id ? sampleRecord : undefined);
      const base = saved && latestRevision(saved);
      const revision = await prepareRevision(value, { ...base?.sources, ...Object.fromEntries(texts) });
      if (saved) checkLessonKinds(saved, revision);
      if (base?.id === revision.id && workspace.current.fileCourses?.some(entry => entry.id === value?.id)) {
        setNote("This exact revision is already saved.");
        return;
      }
      setPending({ revision, base: base?.id });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setReading(false);
    }
  }

  function accept() {
    if (!pending) return;
    try {
      const { revision, base } = pending;
      put(state => {
        const saved = state.fileCourses?.find(entry => entry.id === revision.file.id);
        if (!saved) return fileCourse(revision);
        if (!base && saved.latest !== revision.id) throw new Error("This course was saved while the review was open. Reopen the files.");
        return { ...acceptRevision(saved, revision, base ?? saved.latest), updated: Date.now() };
      }, true);
      setNote("Course revision accepted.");
      setPending(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function changeSession(session: FileSession) {
    if (!course) return;
    setNote("");
    put(state => saveSession(state.fileCourses?.find(entry => entry.id === course.id) ?? course, session));
  }

  const before = pending && (w.fileCourses?.find(entry => entry.id === pending.revision.file.id) ??
    (sampleRecord?.id === pending.revision.file.id ? sampleRecord : undefined));
  const difference = before && pending ? changes(latestRevision(before), pending.revision) : undefined;
  const selection = course && sessionSelection(course);
  const latest = course && latestRevision(course);
  const madeFrom = course?.id.startsWith("note-") && latest
    ? manuscript(latest.sources["note.md"] ?? "").intro.replace(/^From: /, "") : "";
  const timingUpdate = useMemo(() => latest && sampleRecord
    ? sampleTimingUpdate(latest.file, latestRevision(sampleRecord).file) : undefined, [latest, sampleRecord]);
  const lessons = latest?.file.lessons ?? [];
  const retired = course?.sessions.filter(session => !lessons.some(lesson => lesson.id === session.lesson)) ?? [];
  const lessonChoices = course ? [
    ...lessons.map(lesson => ({ id: lesson.id, title: lesson.title })),
    ...retired.map(session => ({
      id: session.lesson, title: sessionSelection(course, session.lesson).lesson.title + " · earlier revision",
    })),
  ] : [];
  const anotherRevision = !!latest && latest.id !== selection?.revision.id;
  const successor = lessons.find(l => l.id === selection?.session.lesson && l.kind === selection.session.kind);
  const selectable = successor && selection && selection.session.kind !== "vocabulary" && selection.session.phase !== "drill";
  const pinnedDrafts = before && pending ? before.sessions.flatMap(session => {
    if (session.kind !== "vocabulary" || !session.draft) return [];
    const preview = sessionSelection({ ...before, latest: pending.revision.id, revisions: [...before.revisions, pending.revision] }, session.lesson);
    return preview.revision.id !== pending.revision.id ? [preview.lesson.title] : [];
  }) : [];

  return <div className="rehearsal">
    <div className="rehearsal-body">
      <header className="rehearsal-heading">
        <div>
          <p>{latest?.file.provenance === "authored" ? "File course" : "Synthetic course"}{latest ? " · " + latest.file.title : ""}</p>
          <h1>{selection?.lesson.title ?? "File study"}</h1>
        </div>
        <input type="file" accept=".json,.md" multiple hidden ref={fileInput} onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) void readFiles(files);
        }} />
        <button className="rehearsal-secondary" disabled={reading} onClick={() => fileInput.current?.click()}>
          <FileUp size={17} aria-hidden /> {reading ? "Checking files…" : madeFrom ? "Update from my notes"
            : <span><span className="file-verb">Open course </span>files</span>}
        </button>
      </header>
      {madeFrom && !pending && <p className="rehearsal-made">Made from {madeFrom}. To update it, choose the same files. Other files make a new course.</p>}
      {error && <p role="alert" className="rehearsal-notice">{error} The saved course is still available.</p>}
      {note && <p role="status" className="rehearsal-notice">{note}</p>}
      {pending && <section ref={review} tabIndex={-1} className="rehearsal-review panel" aria-label="Review course revision">
        <h2>Review {pending.revision.file.title}</h2>
        <p>{pending.revision.file.lessons.length} lessons · {Object.keys(pending.revision.sources).length} validated source files</p>
        {difference && <p>{difference.added} added lessons · {difference.removed} removed lessons · {difference.keys} changed answer {difference.keys === 1 ? "key" : "keys"} · {difference.sources} changed source files</p>}
        {!!difference?.timingAdded && <p>{difference.timingAdded} new timing {difference.timingAdded === 1 ? "comparison" : "comparisons"} for 才 and 就.</p>}
        {!!difference?.changedAnswers.length && <p>Correct answer changed for {difference.changedAnswers.join(", ")}. Earlier checks keep their original answers.</p>}
        {!!difference?.changed.length && <p>Edited lessons · {difference.changed.join(", ")}</p>}
        {pinnedDrafts.length > 0 && <p>Finish your draft on the original passage in {pinnedDrafts.join(", ")}. The edited version opens after you finish.</p>}
        <p>Checks use the answer keys in this file. Unfinished questions keep their original sources and keys.</p>
        <div className="row wrap">
          <button className="rehearsal-primary" onClick={accept}>Save course revision</button>
          <button onClick={() => setPending(undefined)}>Cancel review</button>
        </div>
      </section>}
      {course && selection && latest && <>
        <div className="rehearsal-switch">
          {(w.fileCourses?.length ?? 0) > 1 && <label className="rehearsal-selector">Course
            <select value={course.id} onChange={event => {
              const id = event.target.value;
              put(state => ({ ...state.fileCourses!.find(entry => entry.id === id)!, updated: Date.now() }));
            }}>{w.fileCourses!.map(entry => <option key={entry.id} value={entry.id}>{latestRevision(entry).file.title}</option>)}</select>
          </label>}
          {lessonChoices.length > 4
            ? <label className="rehearsal-selector">Course lesson
                <select value={course.selected} onChange={event => changeSession(sessionSelection(course, event.target.value).session)}>
                  {lessonChoices.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
                </select>
              </label>
            : <div className="rehearsal-lesson-nav" role="group" aria-label="Course lessons">
                {lessonChoices.map(lesson => <button key={lesson.id} aria-current={lesson.id === course.selected ? "page" : undefined}
                  onClick={() => changeSession(sessionSelection(course, lesson.id).session)}>{lesson.title}</button>)}
              </div>}
        </div>
        {anotherRevision && <div className="rehearsal-notice">
          <p>{selection.session.kind === "vocabulary" && selection.session.draft ? "Finish your draft on the original passage before changing revisions." :
            selection.session.kind === "sort" && selection.session.phase === "drill"
            ? "You’re finishing a sort on its original course revision." : selectable
            ? "You’re on the version you answered. Your edit applies from the next step." : "This session is on an earlier course revision."}</p>
          {selectable && <button onClick={() => {
            const saved = selection.session;
            const next = saved.kind !== "vocabulary" && adoptLatest(latest, saved);
            if (next) changeSession(next);
          }}>Use latest revision</button>}
        </div>}
        {selection.lesson.kind === "vocabulary" && selection.session.kind === "vocabulary" &&
          <VocabularyStudy key={course.id + selection.lesson.id + selection.revision.id} lesson={selection.lesson} session={selection.session}
            revision={selection.revision} change={changeSession} />}
        {selection.lesson.kind === "choice" && selection.session.kind === "choice" &&
          <ChoiceStudy key={course.id + selection.lesson.id} lesson={selection.lesson} session={selection.session}
            revision={selection.revision} revisions={course.revisions} latest={latest} change={changeSession} />}
        {selection.lesson.kind === "sort" && selection.session.kind === "sort" &&
          <SortStudy key={course.id + selection.lesson.id} lesson={selection.lesson} session={selection.session}
            revision={selection.revision} change={changeSession} />}
        {timingUpdate && !pending && <button className="rehearsal-secondary" disabled={reading} onClick={() =>
          void readFiles([new File([JSON.stringify(timingUpdate.file)], sample.id + ".course.json")])
        }>Review timing comparisons</button>}
        {course.id === sample.id && !lessons.some(l => l.kind === "choice") && !pending &&
          <button className="rehearsal-secondary" onClick={() => {
            const file = { ...latest.file, lessons: [...lessons, ...sample.lessons.filter(l => l.kind === "choice")] };
            const extra = station.slice(station.indexOf("## Early or late?"));
            const original = latest.sources["train-station.md"] ?? station;
            void readFiles([new File([JSON.stringify(file)], sample.id + ".course.json"),
              new File([original.includes("{#timing}") ? original : original + "\n\n" + extra], "train-station.md"),
              new File([latest.sources["tickets.md"] ?? tickets], "tickets.md")]);
          }}>Review new sample lessons</button>}
        <details className="rehearsal-authoring">
          <summary>Course authoring files</summary>
          <p>Edit the JSON and Markdown in a text editor. Keep IDs and source anchors stable. Open the changed files together to review the revision.</p>
          <div className="row wrap">
            <button onClick={() => browserDownload(latest.file.id + ".course.json", JSON.stringify(latest.file, null, 2) + "\n")}>Download course JSON</button>
            {Object.entries(latest.sources).map(([name, body]) => <button key={name}
              onClick={() => browserDownload(name, body, "text/markdown")}>Download {name}</button>)}
          </div>
        </details>
      </>}
      {!selection && !error && <p role="status">Opening sample course…</p>}
    </div>
  </div>;
}

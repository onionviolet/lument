import { useEffect, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import sample from "../../studio/examples/rehearsal/study-lab.course.json";
import station from "../../studio/examples/rehearsal/train-station.md?raw";
import dispatch from "../../studio/examples/rehearsal/dispatch-handoff.md?raw";
import type { Workspace } from "../model";
import { browserDownload } from "../storage";
import {
  acceptRevision, activeRecord, fileCourse, inFileCourse, latestRevision, prepareRevision,
  saveSession, sessionSelection, sourceName, useLatestSort, type FileCourse, type FileSession, type Revision,
} from "./course-file";
import { meaningKey } from "./lesson";
import { SortStudy, VocabularyStudy } from "./RehearsalStudio";
import "./rehearsal.css";

const sampleSources = { "train-station.md": station, "dispatch-handoff.md": dispatch };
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
  for (const lesson of after) {
    const old = prior.get(lesson.id);
    if (lesson.kind === "vocabulary" && old?.kind === "vocabulary") {
      const words = new Map(old.items.map(item => [item.id, item]));
      for (const item of lesson.items) {
        const was = words.get(item.id);
        if (was && meaningKey(was) !== meaningKey(item)) keys++;
      }
    }
    if (lesson.kind === "sort" && old?.kind === "sort" &&
        JSON.stringify(old.challenge.placements) !== JSON.stringify(lesson.challenge.placements)) keys++;
  }
  return {
    added: after.filter(lesson => !prior.has(lesson.id)).length,
    removed: before.filter(lesson => !newer.has(lesson.id)).length, keys,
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
  const fileInput = useRef<HTMLInputElement>(null);
  const workspace = useRef(w);
  workspace.current = w;
  const course = current ?? sampleRecord;
  const put = (fn: (state: Workspace) => FileCourse, immediate = false) => change(state => ({
    ...state, fileCourses: inFileCourse(state.fileCourses, fn(state)),
  }), immediate);

  useEffect(() => {
    if (current) return;
    let live = true;
    void openSample().then(next => { if (live) setSampleRecord(fileCourse(next, 0)); })
      .catch(reason => { if (live) setError(String(reason)); });
    return () => { live = false; };
  }, [!!current]);

  async function readFiles(files: File[]) {
    setPending(undefined);
    setNote("");
    setError("");
    setReading(true);
    try {
      const manifests = files.filter(file => file.name.endsWith(".course.json"));
      if (manifests.length !== 1 || files.some(file => file !== manifests[0] && !sourceName.test(file.name)) ||
          files.length > 32 || new Set(files.map(file => file.name)).size !== files.length)
        throw new Error("Select one .course.json file and its Markdown source files. Keep each file name unique.");
      if (files.some(file => file.size > 400_000)) throw new Error("Each selected file must be smaller than 400 KB.");
      const texts = new Map(await Promise.all(files.map(async file => [
        file.name, new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()),
      ] as const)));
      const value = JSON.parse(texts.get(manifests[0].name)!);
      texts.delete(manifests[0].name);
      const saved = workspace.current.fileCourses?.find(entry => entry.id === value?.id) ??
        (sampleRecord?.id === value?.id ? sampleRecord : undefined);
      const base = saved && latestRevision(saved);
      const revision = await prepareRevision(value, { ...base?.sources, ...Object.fromEntries(texts) });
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
    put(state => saveSession(state.fileCourses?.find(entry => entry.id === course.id) ?? course, session));
  }

  const before = pending && (w.fileCourses?.find(entry => entry.id === pending.revision.file.id) ??
    (sampleRecord?.id === pending.revision.file.id ? sampleRecord : undefined));
  const difference = before && pending ? changes(latestRevision(before), pending.revision) : undefined;
  const selection = course && sessionSelection(course);
  const latest = course && latestRevision(course);
  const lessons = latest?.file.lessons ?? [];
  const retired = course?.sessions.filter(session => !lessons.some(lesson => lesson.id === session.lesson)) ?? [];
  const lessonChoices = course ? [
    ...lessons.map(lesson => ({ id: lesson.id, title: lesson.title })),
    ...retired.map(session => ({
      id: session.lesson, title: sessionSelection(course, session.lesson).lesson.title + " · earlier revision",
    })),
  ] : [];
  const anotherRevision = !!latest && latest.id !== selection?.revision.id;
  const selectable = selection?.session.kind === "sort" && selection.session.phase !== "drill" &&
    lessons.some(lesson => lesson.id === selection.session.lesson && lesson.kind === "sort");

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
          <FileUp size={17} aria-hidden /> {reading ? "Checking files…" : "Open course files"}
        </button>
      </header>
      {error && <p role="alert" className="rehearsal-notice">{error} The saved course is still available.</p>}
      {note && <p role="status" className="rehearsal-notice">{note}</p>}
      {pending && <section className="rehearsal-review panel" aria-label="Review course revision">
        <h2>Review {pending.revision.file.title}</h2>
        <p>{pending.revision.file.lessons.length} lessons · {Object.keys(pending.revision.sources).length} validated source files</p>
        {difference && <p>{difference.added} added lessons · {difference.removed} removed lessons · {difference.keys} changed answer keys · {difference.sources} changed source files</p>}
        <p>Checks use the answer keys in this file. Saving keeps earlier source snapshots and unfinished sorts.</p>
        <div className="row wrap">
          <button className="rehearsal-primary" onClick={accept}>Save course revision</button>
          <button onClick={() => setPending(undefined)}>Cancel review</button>
        </div>
      </section>}
      {course && selection && latest && <>
        {(w.fileCourses?.length ?? 0) > 1 && <label className="rehearsal-selector">Course
          <select value={course.id} onChange={event => {
            const id = event.target.value;
            put(state => ({ ...state.fileCourses!.find(entry => entry.id === id)!, updated: Date.now() }));
          }}>{w.fileCourses!.map(entry => <option key={entry.id} value={entry.id}>{latestRevision(entry).file.title}</option>)}</select>
        </label>}
        {lessonChoices.length > 3
          ? <label className="rehearsal-selector">Course lesson
              <select value={course.selected} onChange={event => changeSession(sessionSelection(course, event.target.value).session)}>
                {lessonChoices.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
              </select>
            </label>
          : <div className="rehearsal-lesson-nav" role="group" aria-label="Course lessons">
              {lessonChoices.map(lesson => <button key={lesson.id} aria-current={lesson.id === course.selected ? "page" : undefined}
                onClick={() => changeSession(sessionSelection(course, lesson.id).session)}>{lesson.title}</button>)}
            </div>}
        {anotherRevision && <div className="rehearsal-notice">
          <p>{selection.session.kind === "sort" && selection.session.phase === "drill"
            ? "You’re finishing a sort on its original course revision." : "This session is on an earlier course revision."}</p>
          {selectable && <button onClick={() => {
            const saved = selection.session;
            if (saved.kind !== "sort") return;
            changeSession(useLatestSort(course, saved));
          }}>Use latest revision</button>}
        </div>}
        {selection.lesson.kind === "vocabulary" && selection.session.kind === "vocabulary" &&
          <VocabularyStudy key={course.id + selection.lesson.id + selection.revision.id} lesson={selection.lesson} session={selection.session}
            revision={selection.revision} change={changeSession} />}
        {selection.lesson.kind === "sort" && selection.session.kind === "sort" &&
          <SortStudy key={course.id + selection.lesson.id + selection.revision.id} lesson={selection.lesson} session={selection.session}
            revision={selection.revision} change={changeSession} />}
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

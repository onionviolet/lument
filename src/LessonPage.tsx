import { useEffect, useRef, useState } from "react";
import type { Workspace } from "./model";
import { editNote, saveStudyFile, studyFilePlan, type SavedStudyFile, type StudyFileRevision } from "./study-files";
import { lessonText, nextMorning, noteLinkNames, prediction, remember, resolveNote, reviewLabel, type Recall } from "./lesson-recall";
import { Rich } from "./ui";
import { download } from "./storage";
import { SentenceReview } from "./ChineseReader";

type Props = {
  file: SavedStudyFile;
  revision: StudyFileRevision;
  w: Workspace;
  change: (fn: (w: Workspace) => Workspace) => void;
  open: (file: SavedStudyFile) => void;
  saved: () => void;
};

function Guess({ label, save }: { label: string; save: (s: string) => void }) {
  const [text, setText] = useState("");
  return <form onSubmit={event => { event.preventDefault(); if (text.trim()) save(text.trim()); }}>
    <label>{label}<textarea rows={2} value={text} maxLength={6000} onChange={event => setText(event.target.value)} /></label>
    <button className="primary" disabled={!text.trim()}>Save {label.toLowerCase()}</button>
  </form>;
}

export function LessonPage({ file, revision, w, change, open, saved }: Props) {
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<string>();
  const [message, setMessage] = useState("");
  const [chinese, setChinese] = useState(true);
  const source = useRef<HTMLDivElement>(null);
  const rows = (file.recall ?? []).filter(e => e.revision === revision.id);
  const guess = rows.find(e => e.kind === "prediction");
  const words = rows.filter(e => e.kind === "word");
  const recalling = words.some(row => row.due! <= now && !row.responses?.length);
  const task = prediction(revision.body);
  const available = !!guess?.due && now >= guess.due;
  const shown = task ? task.intro + "\n" + task.source : lessonText(revision.body);
  const links = noteLinkNames(shown);
  const back = (w.studyFiles ?? []).filter(f => f !== file && f.courseId === file.courseId &&
    noteLinkNames(f.revisions.at(-1)!.body).some(l => resolveNote(f, l.split("|")[0], w.studyFiles!) === file));
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  function record(entry: Recall) {
    try { change(current => remember(current, file, entry)); setNow(Date.now()); setError(""); }
    catch (e) { setError((e as Error).message); }
  }
  function respond(entry: Recall, text: string) {
    record({ ...entry, responses: [...(entry.responses ?? []), { text, time: Date.now() }] });
  }
  function star(word: string, hint: string, sentence: string) {
    if (words.some(row => row.first === word && row.sentence === sentence)) return;
    const time = Date.now();
    record({ id: crypto.randomUUID(), revision: revision.id, kind: "word", first: word,
      sentence, hint, saved: time, due: nextMorning(time) });
  }
  async function revise() {
    try {
      const content = await editNote(file, draft!);
      const plan = studyFilePlan(w, content, file.courseId);
      if (plan.file !== file || plan.status !== "revision") throw Error("Check the note identity and make a change first.");
      if (task && !prediction(content.body)) throw Error("Keep all four lesson markers to preserve delayed review.");
      change(current => saveStudyFile(current, content, plan, { courseId: file.courseId, citation: revision.citation }).workspace);
      setDraft(undefined);
      saved();
    } catch (e) { setError((e as Error).message); }
  }
  return <article className="panel lesson-page">
    <p className="muted small">{reviewLabel(revision)} · Revision {file.revisions.indexOf(revision) + 1} of {file.revisions.length}</p>
    {error && <p role="alert">{error}</p>}
    {words.map(row => <div key={row.id} className="lesson-question">
      {now < row.due! ? <p role="status">{row.first} · Review on {new Date(row.due!).toLocaleDateString()}</p> :
        <><p lang="zh">{row.sentence!.replaceAll(row.first, "＿＿")}</p>
          {!row.responses?.length ? <Guess label="Missing word" save={answer => respond(row, answer)} /> :
            <><p>You wrote {row.responses.at(-1)!.text} · {row.responses.at(-1)!.text.normalize() === row.first.normalize() ? "Correct" : "Compare with the original"}</p>
              <p lang="zh">{row.sentence}</p><p>{row.first} · {row.hint}</p>
              {row.responses.at(-1)!.text.normalize() !== row.first.normalize() && <Guess label="Another try" save={answer => respond(row, answer)} />}</>}
        </>}
    </div>)}
    <div hidden={recalling}>
    {task && <>
      <Rich text={task.intro} />
      <div className="lesson-question">
        <Rich text={task.guess} />
        {guess ? <p><b className="guess-label">Your first guess</b> {guess.first}</p> :
          <Guess label="First guess" save={first => record({ id: crypto.randomUUID(), kind: "prediction", revision: revision.id, first, saved: Date.now() })} />}
        <button className="quiet" onClick={() => { source.current?.focus(); source.current?.scrollIntoView({block:"start"}); }}>Read the cited passage</button>
      </div>
    </>}
    {/\p{Script=Han}/u.test(shown) && <label className="check">
      <input type="checkbox" checked={chinese} onChange={e => setChinese(e.target.checked)} />
      Mandarin word help · Select a word to review its sentence tomorrow
    </label>}
    <div ref={source} tabIndex={-1} className="lesson-source">
      <SentenceReview.Provider value={star}>
        <Rich text={task ? task.source : shown} chineseReading={chinese && /\p{Script=Han}/u.test(shown)} />
      </SentenceReview.Provider>
    </div>
    {task && <div className="lesson-question">
      <Rich text={task.tomorrow} />
      {!guess ? <p>Save your first guess above to make a prediction for tomorrow.</p> :
        !guess.second ? <Guess label="Second guess" save={second => record({ ...guess, second, due: nextMorning(Date.now()) })} /> :
          <><p><b className="guess-label">Your second guess</b> {guess.second}</p>
            {!available ? <p role="status">Your answer opens on {new Date(guess.due!).toLocaleDateString()}.</p> :
              <><Rich text={task.answer} />
                {!guess.responses?.length ? <Guess label="What changed" save={text => respond(guess, text)} /> :
                  <p><b>What changed</b> {guess.responses[0].text}</p>}</>}
          </>}
    </div>}
    {(links.length > 0 || back.length > 0) && <nav aria-label="Linked notes">
      {links.map(link => {
        const [name, label] = link.split("|");
        const target = resolveNote(file, name, w.studyFiles ?? []);
        return target ? <button key={link} onClick={() => open(target)}>{label || name}</button> :
          <p key={link} className="muted">{name} · Missing or ambiguous link</p>;
      })}
      {back.map(f => <button className="quiet" key={f.id} onClick={() => open(f)}>Linked from {f.name}</button>)}
    </nav>}
    {(!task || available) && <div className="row wrap">
      {revision === file.revisions.at(-1) && (revision.authorId.startsWith("vault:") || revision.authorId !== revision.digest) &&
        <button onClick={() => setDraft(revision.body)}>Edit a copy</button>}
      <button onClick={async () => {
        const ok = await download(revision.name.replace(/\.(md|markdown)$/i, ".copy.md"), revision.body, "text/markdown");
        setMessage(ok ? "Export requested. The original is unchanged." : "Export canceled. No lesson changed.");
      }}>Export Markdown copy</button>
    </div>}
    {draft !== undefined && <>
      <label>Markdown source<textarea rows={12} value={draft} onChange={e => setDraft(e.target.value)} /></label>
      <div className="row wrap">
        <button className="primary" disabled={draft === revision.body} onClick={revise}>Save new revision</button>
        <button onClick={() => { setDraft(undefined); setError(""); }}>Cancel edit</button>
      </div>
    </>}
    </div>
    {message && <p role="status">{message}</p>}
  </article>;
}

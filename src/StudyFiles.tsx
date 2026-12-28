import { LessonPage } from "./LessonPage";
import { visiblePreview } from "./lesson-recall";
import { readVaultNote } from "./study-files";
import { useEffect, useState } from "react";
import type { SetData, Workspace } from "./model";
import type { OpenSource } from "./reading-intake";
import { StudySheetView } from "./StudySheetView";
import { Rich } from "./ui";
import { glossaryRows } from "./lesson-terms";
import {
  createLessonStudySet,
  decideStudyFile,
  fileStandaloneStudyFile,
  parseStudyFile,
  readStudyFile,
  saveStudyFile,
  studyFileCitation,
  studyFilePlan,
  studyFileSheet,
  studyFileTitle,
  type SavedStudyFile,
  type StudyFileContent,
  type StudyFileProposal,
} from "./study-files";

type Change = (change: (current: Workspace) => Workspace) => void;
type Open = (file: SavedStudyFile) => void;

export function StudyFileList({ files, open }: { files: SavedStudyFile[]; open: Open }) {
  if (!files.length) return null;
  return (
    <ul>
      {files.map((file) => (
        <li key={file.id}>
          <button className="quiet" onClick={() => open(file)}>
            Open {studyFileTitle(file.revisions.at(-1)!)}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SavedStudyFileView({ file, w, initialRevision, read, close, change, openSet, open }: {
  open: Open; file: SavedStudyFile; w: Workspace; initialRevision?: string; read: OpenSource; close: () => void; change: Change; openSet: (set: SetData) => void;
}) {
  const [revisionId, setRevisionId] = useState(initialRevision ?? "");
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState("");
  const latest = file.revisions.at(-1)!;
  const revision = file.revisions.find((entry) => entry.id === revisionId) ?? latest;
  return (
    <>
      <div className="row wrap">
        <button onClick={close}>Back to saved study files</button>
        {file.revisions.length > 1 && (
          <label>
            Saved revision
            <select value={revision.id} onChange={(event) => setRevisionId(event.target.value)}>
              {[...file.revisions].reverse().map((item, index) => (
                <option value={item.id} key={item.id}>
                  Revision {file.revisions.length - index}{index === 0 ? " (current)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="muted small">{file.name}</p>
      {!file.courseId && w.courses.length > 0 && (
        <div className="row wrap">
          <label>
            File in course
            <select value={courseId} onChange={(event) => setCourseId(event.target.value)}>
              <option value="">Choose a course</option>
              {w.courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
            </select>
          </label>
          <button disabled={!courseId} onClick={() => {
            try { change((current) => fileStandaloneStudyFile(current, file.id, courseId)); setError(""); }
            catch (reason) { setError((reason as Error).message); }
          }}>Attach study file</button>
        </div>
      )}
      <StudyFilePassage citation={revision.citation} read={read} />
      {revision.kind === "lesson"
        ? <LessonPage key={revision.id} file={file} revision={revision} change={change} w={w} open={open} saved={() => setRevisionId("")} />
        : <StudyFilePreview content={revision} />}
      {revision.kind === "lesson" && glossaryRows(revision.body).length > 0 && (
        <button onClick={() => {
          let set: SetData | undefined;
          try {
            change((current) => {
              const result = createLessonStudySet(current, file.id, revision.id);
              set = result.set;
              return result.workspace;
            });
            if (set) openSet(set);
          } catch (reason) { setError((reason as Error).message); }
        }}>{w.sets.some((set) => set.id === "lesson-retrieval:" + revision.id)
          ? "Open retrieval set" : "Create retrieval set"}</button>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}

function StudyFilePreview({ content }: { content: StudyFileContent }) {
  return content.kind === "sheet"
    ? <StudySheetView sheet={studyFileSheet(content)} />
    : <div className="panel"><Rich text={visiblePreview(content.body)} /></div>;
}

function StudyFilePassage({ citation, read }: {
  citation: SavedStudyFile["revisions"][number]["citation"]; read: OpenSource;
}) {
  if (!citation) return null;
  return (
    <section className="panel" aria-label="Saved citation">
      <blockquote>{citation.excerpt}</blockquote>
      <button onClick={() => read(citation.sourceId, citation.revisionId)}>Open cited source revision</button>
    </section>
  );
}

// One file the learner chose to import from a linked folder. It is read here, after that choice.
export type FolderImport = { folder: string; name: string };

export function StudyFiles({ w, initialCourseId, change, open, read, folderImport, folderImportDone }: {
  w: Workspace;
  initialCourseId?: string;
  change: Change;
  open: Open;
  read: OpenSource;
  folderImport?: FolderImport;
  folderImportDone?: () => void;
}) {
  const [content, setContent] = useState<StudyFileContent | null>(null);
  const [proposalId, setProposalId] = useState("");
  const [folderFiles, setFolderFiles] = useState<File[]>([]);
  const [courseId, setCourseId] = useState(initialCourseId ?? "");
  const [sourceId, setSourceId] = useState("");
  const [revisionId, setRevisionId] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [resolveConflict, setResolveConflict] = useState(false);
  const [error, setError] = useState("");
  const plan = content && studyFilePlan(w, content, courseId || undefined);
  const source = w.sources.find((item) => item.id === sourceId);
  const revision = source?.revisions.find((item) => item.id === revisionId);
  const proposals = (w.studyFileProposals || []).filter((item): item is StudyFileProposal & { status: "pending" } =>
    item.status === "pending" && (!initialCourseId || item.courseId === initialCourseId));

  function selectContent(file: StudyFileContent, proposal?: StudyFileProposal) {
    const destination = proposal?.courseId ?? initialCourseId;
    const matchingFiles = (w.studyFiles || []).filter((entry) =>
      entry.revisions.at(-1)?.kind === file.kind && entry.revisions.at(-1)?.authorId === file.authorId);
    const matching = studyFilePlan(w, file, destination).file ??
      (!destination && matchingFiles.length === 1 ? matchingFiles[0] : undefined);
    const citation = matching?.revisions.at(-1)?.citation;
    setContent(file);
    setProposalId(proposal?.id ?? "");
    setCourseId(destination ?? matching?.courseId ?? "");
    setSourceId(citation?.sourceId ?? "");
    setRevisionId(citation?.revisionId ?? "");
    setExcerpt(citation?.excerpt ?? "");
    setResolveConflict(false);
    setError("");
  }

  useEffect(() => {
    if (!folderImport) return;
    let active = true;
    const bridge = window.lumenDesktop?.reader?.readStudyFile;
    if (!bridge) { folderImportDone?.(); return; }
    bridge(folderImport.folder, folderImport.name)
      .then((body) => parseStudyFile(folderImport.name, body))
      .then((file) => { if (active) selectContent(file); })
      .catch((reason) => { if (active) { setContent(null); setError(String(reason?.message ?? reason)); } })
      .finally(() => folderImportDone?.());
    return () => { active = false; };
  }, [folderImport]);

  function save() {
    if (!content || !plan) return;
    let accepted: SavedStudyFile | undefined;
    try {
      change((current) => {
        const citation = sourceId ? studyFileCitation(current, sourceId, revisionId, excerpt) : undefined;
        const result = saveStudyFile(current, content, plan, {
          courseId: courseId || undefined, citation, resolveConflict,
        });
        accepted = result.file;
        return proposalId ? decideStudyFile(result.workspace, proposalId, result.file) : result.workspace;
      });
      if (accepted) {
        setContent(null);
        open(accepted);
      }
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  return (
    <section className="study-files" aria-labelledby="study-files-heading">
      <h2 id="study-files-heading">Study files</h2>
      <button className="quiet" onClick={async () => {
        try { selectContent(await parseStudyFile("the-crossing.md", crossing)); }
        catch (e) { setError((e as Error).message); }
      }}>Try a short offline lesson</button>
      {proposals.length > 0 && (
        <ul aria-label="Study files to review">
          {proposals.map((item) => (
            <li key={item.id}>
              <button className="quiet" onClick={() => selectContent(item.content, item)}>Review {studyFileTitle(item.content)}</button>
              {" · "}{w.courses.find((course) => course.id === item.courseId)?.title ?? "Course unavailable"}
            </li>
          ))}
        </ul>
      )}
      <label>
        Open a study file
        <input
          type="file"
          accept=".json,.md,.markdown"
          onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            try { selectContent(file.webkitRelativePath && /\.(md|markdown)$/i.test(file.name) ? await readVaultNote(file) : await readStudyFile(file)); }
            catch (reason) { setContent(null); setError((reason as Error).message); }
          }}
        />
      </label>
      <details>
        <summary>Browse a study folder</summary>
        <p>For Obsidian, choose your vault folder. Preview and save only the notes you want. Links open saved notes in the same vault and course. Hidden folders stay out.</p>
        <label>
          Choose a study folder
          <input type="file" ref={(node) => node?.setAttribute("webkitdirectory", "")} multiple onChange={(event) => {
            const files = Array.from(event.currentTarget.files || []).filter((file) =>
              /\.(sheet\.json|md|markdown)$/i.test(file.name) && !file.webkitRelativePath.split("/").some((part) => part.startsWith(".")));
            setFolderFiles(files.sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath)));
            setError(files.length ? "" : "No sheets or Markdown lessons were found in this folder.");
          }} />
        </label>
        {folderFiles.length > 0 && (
          <label>
            File to preview
            <select value="" onChange={async (event) => {
              const file = folderFiles.find((item) => item.webkitRelativePath === event.target.value);
              if (!file) return;
              try { selectContent(file.webkitRelativePath && /\.(md|markdown)$/i.test(file.name) ? await readVaultNote(file) : await readStudyFile(file)); }
              catch (reason) { setContent(null); setError((reason as Error).message); }
            }}>
              <option value="">Choose a file</option>
              {folderFiles.map((file) => <option key={file.webkitRelativePath} value={file.webkitRelativePath}>{file.webkitRelativePath}</option>)}
            </select>
          </label>
        )}
      </details>
      {error && <p className="error" role="alert">{error}</p>}
      {content && plan && (
        <section className="panel" aria-label="Study file preview">
          <h3>{studyFileTitle(content)}</h3>
          <p className="muted small">{content.name}</p>
          <p role="status">{{
            new: "New study file.",
            unchanged: "The file matches the saved revision.",
            moved: "The content matches a saved file at a different name.",
            revision: "This file has changes. The earlier revision will remain available.",
            conflict: "This ID is already in use. Review the destination before saving.",
          }[plan.status]}</p>
          <div className="row wrap">
            <label>
              Save to
              <select value={courseId} disabled={!!proposalId} onChange={(event) => {
                setCourseId(event.target.value);
                setResolveConflict(false);
              }}>
                <option value="">Standalone</option>
                {w.courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
              </select>
            </label>
            <label>
              Cited source
              <select value={sourceId} onChange={(event) => {
                const next = w.sources.find((item) => item.id === event.target.value);
                setSourceId(next?.id ?? "");
                setRevisionId(next?.current ?? "");
                setExcerpt("");
              }}>
                <option value="">No citation</option>
                {w.sources.filter((item) => !item.missing).map((item) => (
                  <option key={item.id} value={item.id}>{item.title}</option>
                ))}
              </select>
            </label>
          </div>
          {source && (
            <>
              <label>
                Source revision
                <select value={revisionId} onChange={(event) => { setRevisionId(event.target.value); setExcerpt(""); }}>
                  {[...source.revisions].reverse().map((item, index) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · revision {source.revisions.length - index}
                    </option>
                  ))}
                </select>
              </label>
              {revision && (
                <details>
                  <summary>Read source text</summary>
                  <p style={{ whiteSpace: "pre-wrap" }}>{revision.text.slice(0, 12000)}</p>
                  {revision.text.length > 12000 && (
                    <button onClick={() => read(source.id, revision.id)}>Open full source revision</button>
                  )}
                </details>
              )}
              <label>
                Exact passage
                <textarea value={excerpt} onChange={(event) => setExcerpt(event.target.value)} />
              </label>
            </>
          )}
          {plan.status === "conflict" && (
            <label>
              <input type="checkbox" checked={resolveConflict} onChange={(event) => setResolveConflict(event.target.checked)} />
              {plan.file ? `Save a revision of ${plan.file.name}` : "Save separately for this destination"}
            </label>
          )}
          <div className="row wrap">
            <button className="primary" onClick={save} disabled={plan.status === "conflict" && !resolveConflict}>Save study file</button>
            <button onClick={() => { setContent(null); setError(""); }}>Cancel preview</button>
            {proposalId && (
              <button onClick={() => {
                try {
                  change((current) => decideStudyFile(current, proposalId));
                  setContent(null);
                  setError("");
                } catch (reason) { setError((reason as Error).message); }
              }}>Decline proposal</button>
            )}
          </div>
          <StudyFilePreview content={content} />
        </section>
      )}
      {!content && !!w.studyFiles?.length && <StudyFileList files={w.studyFiles} open={open} />}
    </section>
  );
}

const crossing = `<!-- lumen-id: crossing-offline -->
# The last train
At a crossing, pressing a button lights up a request sign. A dispatcher checks that sign once a minute, then opens the gate when the track is clear.
<!-- lumen:guess -->
You press at 8:04:10. What changes immediately, and what has to wait?
<!-- lumen:source -->
## Station log
At 8:04:10 the request light came on. At 8:05:00 the dispatcher checked the signal. The track was clear, so the gate opened. A request and a decision can happen at different times.

A passenger asks, “{{请问|qǐng wèn|excuse me}}, 现在可以过马路吗？”
<!-- lumen:tomorrow -->
Now the dispatcher checks at :00 and :30. The track is clear. How many seconds would the same passenger wait?
<!-- lumen:answer -->
## Check the timestamps
The next check is at 8:04:30. Subtract 10 seconds from 30 and you get **20 seconds**. The request light still comes on immediately. Only the checking schedule changed.
`;

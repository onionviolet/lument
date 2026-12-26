import type { SavedStudyFile, StudyFileRevision } from "./study-files";
import type { Workspace } from "./model";

export type Recall = {
  id: string;
  revision: string;
  kind: "prediction" | "word";
  first: string;
  second?: string;
  saved: number;
  due?: number;
  sentence?: string;
  hint?: string;
  responses?: { text: string; time: number }[];
};

export function nextMorning(time: number) {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

export function validRecall(value: unknown, revisions: Set<string>) {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  const line = (s: unknown) => typeof s === "string" && !!s.trim() && s.length <= 12000;
  return value.every(r => {
    if (!r || !line(r.id) || ids.has(r.id) || !revisions.has(r.revision) ||
        !Number.isFinite(r.saved) || !line(r.first)) return false;
    ids.add(r.id);
    if (r.due !== undefined && (!Number.isFinite(r.due) || r.due <= r.saved)) return false;
    if (r.responses !== undefined && (!Array.isArray(r.responses) || !r.responses.every(
      (a: { text: string; time: number }) => a && line(a.text) && Number.isFinite(a.time)))) return false;
    return r.kind === "word" ? !!r.due && line(r.sentence) && line(r.hint) :
      r.kind === "prediction" && (r.second === undefined ? r.due === undefined : !!r.due && line(r.second));
  });
}

export function remember(w: Workspace, file: SavedStudyFile, entry: Recall) {
  const current = w.studyFiles?.find(f => f.id === file.id);
  if (!current || current !== file || !validRecall([entry], new Set(current.revisions.map(r => r.id))))
    throw Error("The lesson changed. Reopen the saved revision and try again.");
  const recall = [...(file.recall || []).filter(r => r.id !== entry.id), entry];
  return { ...w, studyFiles: w.studyFiles!.map(f => f === file ? { ...f, recall } : f) };
}

// Keep author metadata in the saved revision and export, out of the reading view.
export const lessonHeader = /^\uFEFF?<!--\s*lumen-id:\s*([A-Za-z0-9_-]{1,100})\s*-->/;
export function lessonText(body: string) {
  const header = lessonHeader.exec(body);
  return header ? body.slice(header[0].length).replace(/^\r?\n/, "") : body;
}

export function prediction(body: string) {
  const parts = body.split(/^<!-- lumen:(?:guess|source|tomorrow|answer) -->\r?$/m);
  if (parts.length !== 5 || parts.some(s => !s.trim()) ||
      [...body.matchAll(/^<!-- lumen:(guess|source|tomorrow|answer) -->\r?$/gm)].map(m => m[1]).join() !== "guess,source,tomorrow,answer") return;
  const [intro, guess, source, tomorrow, answer] = parts;
  return { intro: lessonText(intro), guess, source, tomorrow, answer };
}

export function visiblePreview(body: string) {
  const lesson = prediction(body);
  return lesson ? lesson.intro + "\n" + lesson.guess : lessonText(body);
}

export function resolveNote(from: SavedStudyFile, target: string, files: SavedStudyFile[]) {
  const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/\.(md|markdown)$/i, "");
  const path = from.locator?.split("/") ?? [];
  const name = key(target.split("#")[0].trim());
  if (!name) return from;
  if (/[:\\]|(^|\/)\.{1,2}(\/|$)|^\//.test(name)) return;
  const candidates = files.filter(f => f.revisions.at(-1)?.kind === "lesson" && f.courseId === from.courseId &&
    (f.locator?.split("/")[0] ?? "") === (path[0] ?? ""));
  const local = path.slice(1, -1).concat(name).join("/");
  const paths = candidates.map(f => ({ f, path: key(f.locator?.split("/").slice(1).join("/") || f.name) }));
  for (const match of [paths.filter(x => x.path === key(local)), paths.filter(x => x.path === name),
    paths.filter(x => x.path.endsWith("/" + name))]) {
    if (match.length) return match.length === 1 ? match[0].f : undefined;
  }
}

export function openReviews(w: Workspace, now: number) {
  return (w.studyFiles ?? []).flatMap(file => (file.recall ?? []).flatMap(entry => {
    const revision = file.revisions.find(r => r.id === entry.revision);
    return revision && !entry.responses?.length && (!entry.due || entry.due <= now)
      ? [{ file, entry, revision }] : [];
  }));
}

export function noteLinkNames(text: string) {
  const clean = text.replace(/^\s*(?:\x60{3}|~~~)[^\n]*\n[\s\S]*?^\s*(?:\x60{3}|~~~)\s*$/gm, "").replace(/\x60[^\x60\n]*\x60/g, "");
  return [...new Set([...clean.matchAll(/(?<!!)\[\[([^\[\]\n]+)\]\]/g)].map(m => m[1]))];
}

export function reviewLabel(revision: StudyFileRevision) {
  return revision.locator || revision.name;
}

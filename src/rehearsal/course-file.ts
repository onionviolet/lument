import { z } from "zod";
import { lessonSections } from "../lesson-sections";
import { sha256 } from "../media";
import { id, label, meaningKey, reopen, savedState, sentence, vocabItemSchema } from "./lesson";

const ref = z.string().regex(/^[a-z0-9-]+\.md#[a-z0-9-]+$/).max(160);
const named = z.object({ id, label });
const placement = z.record(id, id);
const board = z.object({ tokens: z.array(named).min(2).max(20), placements: placement });
const anchor = /^(.+) \{#([a-z0-9-]+)\}$/;
export const sourceName = /^[a-z0-9-]+\.md$/;
export function manuscript(body: string) {
  const [heading, ...rest] = body.trimStart().split(/\r?\n/);
  const title = heading.match(/^# (.+)$/)?.[1] ?? "";
  let intro = "";
  const sections: { title: string; id: string; body: string }[] = [];
  for (const part of lessonSections(rest.join("\n"))) {
    const tagged = !part.intro && anchor.exec(part.title);
    if (tagged) sections.push({ title: tagged[1], id: tagged[2], body: part.body.trim() });
    else {
      const text = part.intro ? part.body : "## " + part.title + "\n\n" + part.body;
      const previous = sections.at(-1);
      if (previous) previous.body += "\n\n" + text.trim();
      else intro += text.trim() + "\n\n";
    }
  }
  return { title, intro: intro.trim(), sections };
}
export const unique = (rows: { id: string }[]) => rows.length === new Set(rows.map(row => row.id)).size;
const vocabularySchema = z.object({
  kind: z.literal("vocabulary"), id, title: label, items: z.array(vocabItemSchema.extend({ source: ref })).min(1).max(80),
});
const sortingSchema = z.object({
  kind: z.literal("sort"), id, title: label, source: ref,
  prompt: sentence, categories: z.array(named).min(2).max(8),
  variants: z.array(board.extend({ id, label, reason: sentence })).min(2).max(8),
  challenge: board.extend({ id, prompt: sentence, reason: sentence }),
});
const courseSchema = z.object({
  schema: z.literal("lumen-file-course-1"), id, title: label,
  provenance: z.enum(["synthetic", "authored"]),
  lessons: z.array(z.discriminatedUnion("kind", [vocabularySchema, sortingSchema])).min(1).max(30),
});
const sourceBody = z.string().min(1).max(200_000);
const fileSources = z.record(z.string().regex(sourceName), sourceBody);
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const revisionSchema = z.object({
  id: digestSchema, file: courseSchema, sources: fileSources, sections: z.record(ref, digestSchema),
});
const hashText = (value: string) => sha256(new TextEncoder().encode(value));
const vocabularyState = z.object({ kind: z.literal("vocabulary"), lesson: id, revision: revisionSchema.shape.id,
  progress: savedState, draft: z.string().max(160), assisted: z.boolean() });
const sortAttempt = z.object({ revision: revisionSchema.shape.id,
  result: z.enum(["match", "miss", "assisted"]), placements: placement });
const sortState = z.object({
  kind: z.literal("sort"), lesson: id, revision: revisionSchema.shape.id, variant: id,
  phase: z.enum(["worked", "drill", "checked"]), exposed: z.array(id), placements: placement,
  assisted: z.boolean(), attempts: z.array(sortAttempt),
});
const lessonState = z.discriminatedUnion("kind", [vocabularyState, sortState]);
const recordSchema = z.object({
  id, updated: z.number().finite(), latest: revisionSchema.shape.id,
  selected: id, revisions: z.array(revisionSchema).min(1), sessions: z.array(lessonState),
});

export type CourseFile = z.infer<typeof courseSchema>;
export type FileLesson = CourseFile["lessons"][number];
export type Vocabulary = z.infer<typeof vocabularySchema>;
export type Sorting = z.infer<typeof sortingSchema>;
export type FileCourse = z.infer<typeof recordSchema>;
export type Revision = z.infer<typeof revisionSchema>;
export type FileSession = z.infer<typeof lessonState>;
export type SortSession = z.infer<typeof sortState>;
export type VocabularySession = z.infer<typeof vocabularyState>;

function checked<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new Error([issue.path.join("."), issue.message].filter(Boolean).join(" · "));
}

function validateContent(file: CourseFile, sources: Record<string, string>) {
  if (!unique(file.lessons)) throw new Error("Lesson IDs must be unique.");
  const links = new Set<string>();
  for (const [name, body] of Object.entries(sources)) {
    const doc = manuscript(body);
    if (!doc.title || !unique(doc.sections)) throw new Error("Invalid title or duplicate source anchors in " + name + ".");
    for (const section of doc.sections) {
      if (!section.body) throw new Error("Empty source section in " + name + "#" + section.id + ".");
      links.add(name + "#" + section.id);
    }
  }
  const cite = (source: string) => {
    if (!links.has(source)) throw new Error("Missing source " + source + ".");
  };
  for (const lesson of file.lessons) {
    if (lesson.kind === "vocabulary") {
      if (!unique(lesson.items)) throw new Error("Word IDs must be unique in " + lesson.id + ".");
      lesson.items.forEach(item => cite(item.source));
      continue;
    }
    cite(lesson.source);
    if (!unique(lesson.categories) || !unique(lesson.variants)) throw new Error("Sorting category and variant IDs must be unique.");
    const categories = new Set(lesson.categories.map(category => category.id));
    for (const example of [...lesson.variants, lesson.challenge]) {
      if (!unique(example.tokens) || Object.keys(example.placements).length !== example.tokens.length ||
          example.tokens.some(token => !categories.has(example.placements[token.id])))
        throw new Error("Every token in " + example.id + " needs one valid destination.");
    }
    if (lesson.variants.some(variant => variant.id === lesson.challenge.id))
      throw new Error("The independent sort needs its own ID.");
    if (lesson.variants.some(variant => {
      const worked = new Set(variant.tokens.map(token => token.label.trim().toLowerCase()));
      return lesson.challenge.tokens.length === worked.size && lesson.challenge.tokens.every(token => worked.has(token.label.trim().toLowerCase()));
    })) throw new Error("Use different tokens in the independent sort.");
  }
}

export async function prepareRevision(value: unknown, sourceFiles: Record<string, string>): Promise<Revision> {
  const file = checked(courseSchema, value);
  const sources = checked(fileSources, sourceFiles);
  validateContent(file, sources);
  const referenced = new Set(file.lessons.flatMap(lesson => lesson.kind === "sort"
    ? [lesson.source.split("#")[0]] : lesson.items.map(item => item.source.split("#")[0])));
  const used = Object.fromEntries(Object.entries(sources).filter(([name]) => referenced.has(name)).sort(([a], [b]) => a.localeCompare(b)));
  const [digest, sectionHashes] = await Promise.all([
    hashText(JSON.stringify({ file, sources: used })),
    Promise.all(Object.entries(used).flatMap(([name, body]) => manuscript(body).sections.map(async section =>
      [name + "#" + section.id, await hashText(JSON.stringify([section.title, section.body]))] as const))),
  ]);
  return { id: digest, file, sources: used, sections: Object.fromEntries(sectionHashes) };
}

export const latestRevision = (record: FileCourse) => record.revisions.find(rev => rev.id === record.latest)!;
export const activeRecord = (records?: FileCourse[]) => records?.reduce<FileCourse | undefined>(
  (latest, record) => !latest || record.updated >= latest.updated ? record : latest, undefined);
const currentTime = () => Date.now();

export function fileCourse(revision: Revision, now = currentTime()): FileCourse {
  return { id: revision.file.id, selected: revision.file.lessons[0].id, latest: revision.id,
    revisions: [revision], sessions: [], updated: now };
}

export function acceptRevision(saved: FileCourse, revision: Revision, expected: string, now = currentTime()): FileCourse {
  if (saved.id !== revision.file.id) throw new Error("The course ID changed.");
  if (saved.latest === revision.id) return saved;
  if (saved.latest !== expected) throw new Error("The course changed while this copy was open. Reopen the files to review again.");
  let next = { ...saved, latest: revision.id, updated: now,
    revisions: saved.revisions.some(item => item.id === revision.id) ? saved.revisions : [...saved.revisions, revision] };
  // Keep removed lessons reachable while a session on their old revision exists.
  if (!next.sessions.some(session => session.lesson === next.selected) &&
      !revision.file.lessons.some(lesson => lesson.id === next.selected)) {
    next = { ...next, selected: revision.file.lessons[0].id };
  }
  return next;
}

export function openSession(revision: Revision, lesson: FileLesson): FileSession {
  const base = { revision: revision.id, lesson: lesson.id, assisted: false };
  return lesson.kind === "vocabulary"
    ? { ...base, kind: "vocabulary", progress: reopen(lesson), draft: "" }
    : { ...base, kind: "sort", variant: lesson.variants[0].id, phase: "worked",
        placements: {}, exposed: [], attempts: [] };
}

export function vocabularyEvidence(item: Vocabulary["items"][number], revision: Revision) {
  return JSON.stringify([meaningKey(item), item.source, revision.sections[item.source]]);
}

export function sessionSelection(record: FileCourse, lessonId = record.selected) {
  const saved = record.sessions.find(session => session.lesson === lessonId);
  const latest = latestRevision(record);
  const old = saved && record.revisions.find(revision => revision.id === saved.revision);
  const priorLesson = old?.file.lessons.find(lesson => lesson.id === lessonId);
  const newest = latest.file.lessons.find(lesson => lesson.id === lessonId);
  const pinned = saved?.kind === "sort" ||
    !!saved && !!priorLesson && (!newest || newest.kind !== saved.kind);
  const revision = old && pinned ? old : latest;
  const lesson = revision.file.lessons.find(entry => entry.id === lessonId)!;
  if (!saved) return { revision, lesson, session: openSession(revision, lesson) };
  if (saved.revision === revision.id) return { revision, lesson, session: saved };
  if (saved.kind === "vocabulary" && lesson.kind === "vocabulary" && priorLesson?.kind === "vocabulary") {
    const progress = reopen(lesson, saved.progress, priorLesson);
    const priorItem = priorLesson.items.find(item => item.id === saved.progress.current);
    const item = lesson.items.find(candidate => candidate.id === progress.current)!;
    const sameCue = !!old && priorItem?.id === item.id && vocabularyEvidence(priorItem, old) === vocabularyEvidence(item, revision);
    return { revision, lesson, session: { ...saved, revision: revision.id,
      progress: sameCue ? progress : { ...progress, result: null },
      draft: sameCue ? saved.draft : "", assisted: sameCue ? saved.assisted : false } };
  }
  return { revision, lesson, session: openSession(revision, lesson) };
}

export function fileStudyResume(records?: FileCourse[]) {
  const record = activeRecord(records);
  if (!record) return undefined;
  const { lesson, session } = sessionSelection(record);
  let place: string | undefined;
  if (lesson.kind === "sort" && session.kind === "sort" && session.phase === "drill")
    place = `${Object.keys(session.placements).length} of ${lesson.challenge.tokens.length} placed`;
  if (lesson.kind === "vocabulary" && session.kind === "vocabulary") {
    const item = lesson.items.find(word => word.id === session.progress.current);
    if (item) place = [item.hanzi, session.progress.mode === "recall" ? "Meaning recall" : "Skim"].join(" · ");
  }
  return { title: lesson.title, place };
}

export function useLatestSort(record: FileCourse, saved: SortSession): FileSession {
  const revision = latestRevision(record);
  const lesson = revision.file.lessons.find(entry => entry.id === saved.lesson);
  if (lesson?.kind !== "sort" || saved.phase === "drill") return saved;
  const session = openSession(revision, lesson);
  if (session.kind !== "sort") return saved;
  const variant = lesson.variants.some(entry => entry.id === saved.variant) ? saved.variant : session.variant;
  return { ...session, variant, attempts: saved.attempts };
}

export function saveSession(record: FileCourse, session: FileSession, now = currentTime()): FileCourse {
  return { ...record, selected: session.lesson, updated: now,
    sessions: [...record.sessions.filter(entry => entry.lesson !== session.lesson), session] };
}

export function inFileCourse(records: FileCourse[] | undefined, record: FileCourse) {
  return [...(records ?? []).filter(entry => entry.id !== record.id), record];
}

export function validFileCourse(value: unknown): value is FileCourse {
  try {
    const record = checked(recordSchema, value);
    const latest = latestRevision(record);
    if (!latest || !unique(record.revisions) || !unique(record.sessions.map(session => ({ id: session.lesson }))) ||
      !latest.file.lessons.some(lesson => lesson.id === record.selected) && !record.sessions.some(session => session.lesson === record.selected)) return false;
    for (const revision of record.revisions) {
      if (revision.file.id !== record.id) return false;
      validateContent(revision.file, revision.sources);
    }
    for (const session of record.sessions) {
      const lesson = record.revisions.find(rev => rev.id === session.revision)?.file.lessons.find(lesson => lesson.id === session.lesson);
      if (!lesson || lesson.kind !== session.kind) return false;
      if (session.kind === "vocabulary" && lesson.kind === "vocabulary") {
        const ids = new Set(lesson.items.map(item => item.id));
        if (![session.progress.current, ...session.progress.order, ...session.progress.again, ...(session.progress.repeat ?? [])].every(id => ids.has(id)) ||
            session.progress.order.length !== ids.size || new Set(session.progress.order).size !== ids.size ||
            session.progress.repeat !== null && !session.progress.repeat.includes(session.progress.current)) return false;
      }
      if (session.kind === "sort" && lesson.kind === "sort") {
        if (!lesson.variants.some(variant => variant.id === session.variant) ||
            !validPlacements(lesson, session.placements)) return false;
        for (const attempt of session.attempts) {
          const prior = record.revisions.find(rev => rev.id === attempt.revision)?.file.lessons.find(lesson => lesson.id === session.lesson);
          if (prior?.kind !== "sort" || !validPlacements(prior, attempt.placements) ||
              Object.keys(attempt.placements).length !== prior.challenge.tokens.length) return false;
        }
        if (session.phase === "checked" && (!session.attempts.length ||
          session.attempts.at(-1)?.revision !== session.revision ||
          Object.keys(session.placements).length !== lesson.challenge.tokens.length)) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function validPlacements(lesson: Sorting, items: Record<string, string>) {
  return Object.entries(items).every(([token, target]) =>
    lesson.challenge.tokens.some(row => row.id === token) && lesson.categories.some(category => category.id === target));
}

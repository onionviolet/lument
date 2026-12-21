import { drawComparison, fractionProductLabel } from "./draw";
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
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const timingSchema = z.object({ earlier: clockTime, actual: clockTime, later: clockTime })
  .refine(t => t.earlier < t.actual && t.actual < t.later, "Put the three times in order on one day.");
const choiceSchema = z.object({
  kind: z.literal("choice"), id, title: label, source: ref,
  model: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("timing"), hour: z.number().int().min(3).max(10) }),
    z.object({ kind: z.literal("draw"), total: z.number().int().min(2).max(100),
      marked: z.number().int().positive(), seed: z.number().int().min(1).max(0xffffffff) }),
    z.object({ kind: z.literal("worked"), example: sentence }),
  ]),
  questions: z.array(z.object({
    id, prompt: sentence, key: id, timing: timingSchema.optional(),
    options: z.array(named.extend({ rationale: sentence, setting: z.union([z.literal(-1), z.literal(1)]).optional() })).min(2).max(8),
  })).min(1).max(80),
});
const courseSchema = z.object({
  schema: z.literal("lumen-file-course-1"), id, title: label,
  provenance: z.enum(["synthetic", "authored"]),
  lessons: z.array(z.discriminatedUnion("kind", [vocabularySchema, sortingSchema, choiceSchema])).min(1).max(30),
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
const choiceState = z.object({
  kind: z.literal("choice"), lesson: id, revision: digestSchema,
  setting: z.number().int().min(-2).max(2), trial: z.number().int().min(1).max(100),
  timingChoice: z.enum(["earlier", "actual", "later"]).optional(),
  comparisonRule: z.union([z.literal(-1), z.literal(1)]).optional(),
  phase: z.enum(["worked", "drill", "checked"]), question: id, answer: id.optional(), assisted: z.boolean(),
  attempts: z.array(z.object({ revision: digestSchema, question: id, answer: id, assisted: z.boolean() })),
});
export type ChoiceLesson = z.infer<typeof choiceSchema>;
export type ChoiceSession = z.infer<typeof choiceState>;
// Only the authored timing exercise opts into this sentence pattern. Keep
// the question's subject, time and verb, including a half-hour when present.
export function timingPair(q: ChoiceLesson["questions"][number]) {
  const pair = storedTimingPair(q);
  if (!pair) return;
  // Match the whole numeral. 一点 is also the suffix of 十一点.
  const clock = pair.prefix.match(/[零〇一二两三四五六七八九十百千万亿]+点半?$/u)?.[0];
  return clock === pair.clock ? pair : undefined;
}

// Retain the original suffix rule for validating old saved comparisons.
// A previously accepted backup must still open when the display rule tightens.
function storedTimingPair(q: ChoiceLesson["questions"][number]) {
  if (!q.timing) return;
  const parts = q.prompt.match(/([\p{Script=Han}]+点半?)___([\p{Script=Han}]+?)了?。$/u);
  const [hour, minute] = q.timing.actual.split(":").map(Number);
  const numeral = ["十二", "一", "两", "三", "四", "五", "六", "七", "八", "九", "十", "十一"][hour % 12];
  const clock = numeral + "点" + (minute ? "半" : "");
  if (!parts || ![0, 30].includes(minute) || !parts[1].endsWith(clock)) return;
  const key = q.options.find(o => o.id === q.key);
  if (!key || !q.options.some(o => o.setting === -1 && o.label.startsWith("才")) ||
      !q.options.some(o => o.setting === 1 && o.label.startsWith("就"))) return;
  const original = key.setting === -1 ? "earlier" : key.setting === 1 ? "later" : "actual";
  if (!key.setting && !key.label.startsWith("不加词")) return;
  return { clock, times: q.timing, prefix: parts[1], verb: parts[2], original };
}
const lessonState = z.discriminatedUnion("kind", [vocabularyState, sortState, choiceState]);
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
    if (lesson.kind === "choice") {
      if (lesson.model.kind === "draw" && lesson.model.marked >= lesson.model.total)
        throw new Error("Leave at least one ticket unmarked.");
      if (!unique(lesson.questions)) throw new Error("Question IDs must be unique.");
      const printed = new Map<string, string>();
      for (const q of lesson.questions) {
        // Retain the original file validation rules. Backups revalidate every
        // historical revision, including ones written before spacing was ignored.
        const identity = choicePrint(q, plain).full;
        const twin = printed.get(identity);
        if (twin) throw new Error("Question " + q.id + " repeats " + twin + " under a new ID. Change what is asked or remove it.");
        printed.set(identity, q.id);
      }
      for (const q of lesson.questions) {
        if (!unique(q.options) || !q.options.some(o => o.id === q.key) ||
            new Set(q.options.map(o => o.label.normalize("NFKC").toLowerCase())).size !== q.options.length)
          throw new Error("Use distinct options and a valid answer key for " + q.id + ".");
      }
      continue;
    }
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
  const referenced = new Set(file.lessons.flatMap(lesson => lesson.kind !== "vocabulary"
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

export function checkLessonKinds(saved: FileCourse, revision: Revision) {
  for (const lesson of revision.file.lessons) {
    if (saved.sessions.some(s => s.lesson === lesson.id && s.kind !== lesson.kind))
      throw new Error("Use a new lesson ID for " + lesson.title + ". A different activity already has progress under this ID.");
  }
}

export function acceptRevision(saved: FileCourse, revision: Revision, expected: string, now = currentTime()): FileCourse {
  if (saved.id !== revision.file.id) throw new Error("The course ID changed.");
  if (saved.latest === revision.id) return saved;
  if (saved.latest !== expected) throw new Error("The course changed while this copy was open. Reopen the files to review again.");
  checkLessonKinds(saved, revision);
  let next = { ...saved, latest: revision.id, updated: now,
    revisions: saved.revisions.some(item => item.id === revision.id) ? saved.revisions : [...saved.revisions, revision] };
  // Keep removed lessons reachable while a session on their old revision exists.
  if (!next.sessions.some(session => session.lesson === next.selected) &&
      !revision.file.lessons.some(lesson => lesson.id === next.selected)) {
    next = { ...next, selected: revision.file.lessons[0].id };
  }
  return next;
}

export type ChoiceAttempt = { revision: string; question: string; answer: string; assisted: boolean };

// Punctuation can carry numeric meaning, including a leading decimal point.
// Preserve it before a digit while still ignoring sentence punctuation.
const plain = (text: string) => text.normalize("NFKC").toLowerCase()
  .replace(/[.,:](?!\d)|[;!?'"‘’“”()。！？；、]/g, "").replace(/\s+/g, " ").trim();
type Asked = ChoiceLesson["questions"][number];

/** Identity of what was asked, by text: prompt, option set and key, ignoring IDs, option order, case and sentence punctuation.
 * It is deliberately exact. A changed number or condition is a different problem, so this catches a relabeled copy
 * but not a paraphrase. `answers` is the part a key depends on: the options and which one is right. */
export type Print = { full: string; answers: string; calculation?: ReturnType<typeof calculationOf> };

// An explanation can expose the same calculation again. Keep this separate
// from grading, revision warnings and the file format's duplicate check.
function calculationOf(question: Asked) {
  const products: string[] = [];
  let key: string | undefined;
  for (const option of question.options) {
    const expression = option.label.split(/\s+because\s+(?=\S)/i, 1)[0];
    const product = fractionProductLabel(expression);
    if (/^\d+\/\d+×\d+\/\d+$/.test(product)) {
      products.push(product);
      if (option.id === question.key) key = product;
    } else if (!/^\s*(?:\d+\s*×\s*)?\d+\s*\/\s*\d+(?:\s*×\s*\d+\s*\/\s*\d+)?\s*$/.test(expression)) {
      return;
    }
  }
  // Two reasons for the same product make the reasoning itself a choice.
  if (!key || new Set(products).size !== products.length) return;
  // Use the same prompt identity for added distractors as for exact repeats.
  return { prompt: plain(question.prompt), products, key, count: question.options.length };
}

// Adding distractors leaves a new version to check, but the learner has
// already seen the solution. Never mark that version complete by inference.
function retainsProducts(before: Print | undefined, now: Print) {
  const a = before?.calculation, b = now.calculation;
  return !!a && !!b && a.count === a.products.length && a.prompt === b.prompt &&
    a.key === b.key && a.products.every(product => b.products.includes(product));
}
const historyLabel = (label: string) => plain(fractionProductLabel(label));
export function choicePrint(question: Asked, optionText = historyLabel): Print {
  const key = question.options.find((option) => option.id === question.key)?.label ?? "";
  const answers = JSON.stringify([question.options.map((option) => optionText(option.label)).sort(), optionText(key)]);
  return { full: JSON.stringify([plain(question.prompt), answers]), answers, calculation: optionText === historyLabel ? calculationOf(question) : undefined };
}

/** What an earlier attempt asked, read from the revision it was checked on. */
export function attemptPrint(revisions: Revision[], lesson: string, attempt: ChoiceAttempt) {
  const prior = revisions.find((rev) => rev.id === attempt.revision)?.file.lessons.find((l) => l.id === lesson);
  const asked = prior?.kind === "choice" ? prior.questions.find((q) => q.id === attempt.question) : undefined;
  return asked && choicePrint(asked);
}

function sameContent(before: Print, now: Print) {
  return before.full === now.full || (before.calculation?.count === now.calculation?.count && retainsProducts(before, now));
}

/** Whether an earlier check was of this question. Identical text always is, whatever the ID. Under the same ID the
 * options and key must be unchanged, so a cosmetic or wording edit stays seen but a changed key or option set is a
 * new question. If the earlier text cannot be read back, fall back to the ID, which under-claims independence. */
export function sameAsked(attempt: ChoiceAttempt, question: Asked, printOf: (attempt: ChoiceAttempt) => Print | undefined) {
  const before = printOf(attempt);
  const now = choicePrint(question);
  if (!before) return attempt.question === question.id;
  return sameContent(before, now) || (attempt.question === question.id && before.answers === now.answers);
}

/** An earlier check of the same question means the learner has already seen its rationales, so a repeat is never
 * independent evidence. */
export function recallOf(attempts: ChoiceAttempt[], question: Asked, checked: boolean, printOf: (attempt: ChoiceAttempt) => Print | undefined) {
  const prior = checked ? attempts.slice(0, -1) : attempts;
  const earlier = prior.filter((a) => sameAsked(a, question, printOf));
  const now = choicePrint(question);
  // An earlier check of a stem that has since changed wording is still counted as seen, because its options and key
  // match. Say so rather than guess whether the change touched the deciding fact.
  const edited = earlier.some((a) => { const before = printOf(a); return !!before && !sameContent(before, now); });
  // Help follows the calculation even after the expanded version has its
  // own checks. Only checks of this version affect the repeat count and order.
  const smaller = now.calculation ? prior.filter(a => {
    const before = printOf(a);
    return before?.calculation && before.calculation.count < question.options.length && retainsProducts(before, now);
  }) : [];
  const earlierAssisted = earlier.some(a => a.assisted) || smaller.some(a => a.assisted);
  if (!earlier.length && smaller.length) return { seen: 0, earlierAssisted, edited, expanded: true };
  return { seen: earlier.length, earlierAssisted, edited };
}

/** Which case to offer next. Unchecked cases come first. After a full pass, the ones whose latest
 * check missed come back, longest ago first; then whatever was checked longest ago. The case on screen
 * goes last, so a miss is not asked again straight under its own explanation. */
export function nextCase(lesson: ChoiceLesson, session: ChoiceSession, revisions: Revision[]) {
  const prints = new Map(session.attempts.map(a => [a, attemptPrint(revisions, lesson.id, a)]));
  const keyOf = (a: ChoiceAttempt) => {
    const then = revisions.find(r => r.id === a.revision)?.file.lessons.find(l => l.id === lesson.id);
    return then?.kind === "choice" ? then.questions.find(q => q.id === a.question)?.key : undefined;
  };
  const rows = lesson.questions.map(question => {
    const at = session.attempts.map(a => sameAsked(a, question, prior => prints.get(prior))).lastIndexOf(true);
    return { question, at, missed: at >= 0 && session.attempts[at].answer !== keyOf(session.attempts[at]) };
  });
  const retry = rows.filter(row => row.missed).length;
  const left = session.phase === "worked" && session.assisted && rows.find(row => row.question.id === session.question);
  if (left) return { question: left.question, kind: left.at < 0 ? "fresh" as const : "repeat" as const, retry };
  const fresh = rows.find(row => row.at < 0);
  if (fresh) return { question: fresh.question, kind: "fresh" as const, retry };
  const others = rows.filter(row => row.question.id !== session.question);
  const oldest = (list: typeof rows) => [...list].sort((a, b) => a.at - b.at)[0];
  const row = oldest(others.filter(r => r.missed)) ?? oldest(others) ?? rows[0];
  return { question: row.question, kind: row.missed ? "retry" as const : "repeat" as const, retry };
}

/** Option order for one showing. It comes from persisted facts only, so a reload shows the same order. */
export function shuffledOptions<T extends { id: string }>(options: T[], seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0;
  const rows = [...options];
  for (let i = rows.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    const j = ((h ^ (h >>> 16)) >>> 0) % (i + 1);
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return rows;
}

export function openSession(revision: Revision, lesson: FileLesson): FileSession {
  const base = { revision: revision.id, lesson: lesson.id, assisted: false };
  if (lesson.kind === "choice") return { ...base, kind: "choice", setting: -1, trial: 1,
    question: lesson.questions[0].id, phase: "worked", attempts: [] };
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
  const pinned = saved?.kind === "sort" || saved?.kind === "choice" ||
    !!saved && !!priorLesson && (!newest || newest.kind !== saved.kind);
  const revision = old && pinned ? old : latest;
  const lesson = revision.file.lessons.find(entry => entry.id === lessonId)!;
  if (!saved) return { revision, lesson, session: openSession(revision, lesson) };
  if (saved.kind === "choice" && saved.timingChoice && lesson.kind === "choice") {
    const question = lesson.questions.find(q => q.id === saved.question);
    // Resume the checked answer, leaving the archived attempt and source intact.
    if (question && !timingPair(question)) return { revision, lesson, session: { ...saved, timingChoice: undefined } };
  }
  // An accepted edit applies as soon as no question is open. A choice question left for the worked
  // example with help is still open: the learner is coming back to it.
  if ((saved.kind === "choice" && !saved.assisted || saved.kind === "sort") && saved.phase === "worked" &&
      saved.revision !== latest.id) {
    const session = adoptLatest(latest, saved);
    if (session) return { revision: latest, lesson: newest!, session };
  }
  if (saved.revision === revision.id) return { revision, lesson, session: saved };
  if (saved.kind === "vocabulary" && lesson.kind === "vocabulary" && priorLesson?.kind === "vocabulary") {
    const progress = reopen(lesson, saved.progress, priorLesson);
    const priorItem = priorLesson.items.find(item => item.id === saved.progress.current);
    const item = lesson.items.find(candidate => candidate.id === progress.current)!;
    const sameCue = !!old && priorItem?.id === item.id && vocabularyEvidence(priorItem, old) === vocabularyEvidence(item, revision);
    if (!sameCue && (saved.draft || saved.progress.result) && old) return { revision: old, lesson: priorLesson, session: saved };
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
  if (session.kind === "choice" && lesson.kind === "choice" && session.phase === "worked") {
    const m = lesson.model;
    place = m.kind === "timing" ? `Worked example · expecting ${m.hour + session.setting}:00`
      : m.kind === "draw" ? `Worked example · ${session.setting > 0 ? "ticket put back" : "first ticket kept out"}` : "Worked example";
  } else if (session.kind === "choice") {
    const times = lesson.kind === "choice" && lesson.questions.find(q => q.id === session.question)?.timing;
    place = session.timingChoice && times ? `Comparing times · expecting ${times[session.timingChoice]}` :
      session.comparisonRule ? `Comparing draws · ${session.comparisonRule > 0 ? "ticket put back" : "first ticket kept out"}` :
      session.phase === "worked" ? "Worked example" :
      session.phase === "checked" ? "Answer feedback" : session.answer ? "Choice saved" : "Multiple choice";
    if (lesson.kind === "choice" && session.attempts.length) {
      // Match the drill's notion of "seen". An author can keep an ID while replacing
      // its answers, or give the same question a new ID and reorder its choices.
      const prints = new Map(session.attempts.map(a => [a, attemptPrint(record.revisions, lesson.id, a)]));
      const checked = lesson.questions.filter(q => session.attempts.some(a => sameAsked(a, q, prior => prints.get(prior))));
      const last = session.attempts.at(-1)!;
      const was = record.revisions.find((r) => r.id === last.revision)?.file.lessons.find((l) => l.id === lesson.id);
      const key = was?.kind === "choice" ? was.questions.find((q) => q.id === last.question)?.key : undefined;
      place += ` · ${checked.length} of ${lesson.questions.length} cases checked` +
        (key ? ` · last answer ${last.answer === key ? "correct" : "missed"}` +
          (last.assisted ? " (assisted)" : "") + (last.revision !== session.revision ? " on an earlier revision" : "") : "");
    }
  }
  if (lesson.kind === "sort" && session.kind === "sort" && session.phase === "drill")
    place = `${Object.keys(session.placements).length} of ${lesson.challenge.tokens.length} placed`;
  if (lesson.kind === "vocabulary" && session.kind === "vocabulary") {
    const item = lesson.items.find(word => word.id === session.progress.current);
    if (item) place = [item.hanzi, session.progress.mode === "recall" ? "Meaning recall" : "Skim"].join(" · ");
  }
  return { title: lesson.title, place };
}

/** Move a session onto the latest revision at its worked example, keeping history, the example's
 * setting and the case. Nothing when the lesson is gone or has become another kind of activity. */
export function adoptLatest(latest: Revision, saved: ChoiceSession | SortSession): FileSession | undefined {
  const lesson = latest.file.lessons.find(entry => entry.id === saved.lesson);
  if (lesson?.kind !== saved.kind) return;
  const session = openSession(latest, lesson);
  if (session.kind === "sort" && saved.kind === "sort") {
    const variant = lesson.kind === "sort" && lesson.variants.some(v => v.id === saved.variant) ? saved.variant : session.variant;
    return { ...session, variant, attempts: saved.attempts };
  }
  if (session.kind !== "choice" || saved.kind !== "choice" || lesson.kind !== "choice") return;
  const question = lesson.questions.some(q => q.id === saved.question) ? saved.question : session.question;
  return { ...session, question, setting: saved.setting, trial: saved.trial, attempts: saved.attempts,
    assisted: saved.phase === "worked" && saved.assisted };
}

export function useLatestSort(record: FileCourse, saved: SortSession): FileSession {
  if (saved.phase === "drill") return saved;
  return adoptLatest(latestRevision(record), saved) ?? saved;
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
      if (session.kind === "choice" && lesson.kind === "choice") {
        const q = lesson.questions.find(q => q.id === session.question);
        if (!q || (session.answer && !q.options.some(o => o.id === session.answer))) return false;
        if (session.timingChoice && (session.phase !== "checked" || lesson.model.kind !== "timing" ||
          session.answer === q.key || !q.options.find(o => o.id === session.answer)?.setting || !storedTimingPair(q))) return false;
        if (session.comparisonRule && (session.phase !== "checked" || lesson.model.kind !== "draw" ||
          !drawComparison(q.options.find(o => o.id === q.key), q.options.find(o => o.id === session.answer)))) return false;
        const last = session.attempts.at(-1);
        if (session.phase === "checked" && (!session.answer || last?.revision !== session.revision ||
          last.question !== q.id || last.answer !== session.answer || last.assisted !== session.assisted)) return false;
        for (const a of session.attempts) {
          const prior = record.revisions.find(r => r.id === a.revision)?.file.lessons.find(l => l.id === session.lesson);
          if (prior?.kind !== "choice" || !prior.questions.find(q => q.id === a.question)?.options.some(o => o.id === a.answer)) return false;
        }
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

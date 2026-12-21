// Turns a `lumen-course-1` folder (plain files an agent writes) into a Lumen workspace.
// Pure: the caller reads the files. scripts/course/build-course.mjs is the command line.
// Every key is recorded as agent-written. A question with `check` is stored as source
// reviewed, one without stays a draft, and no other field can raise that.
import { prepareQuestionDraftImport } from "./agent-question-drafts";
import {
  CHOICE_FORMATS,
  recordSourceReview,
  ruleFor,
  saveCollection,
  validateBindings,
  validateItem,
  type ChoiceItem,
} from "./assessment";
import { contentHash, guideSheetProblems, importGuide, type StudyGuide } from "./guide";
import { blank, newCard, newSet, type SetData, type Source, type Workspace } from "./model";
import { STUDY_SHEET_SCHEMA_V2, type StudySheet } from "./study-sheet";

export const COURSE_SCHEMA = "lumen-course-1";

export class CourseProblems extends Error {
  constructor(public problems: string[]) {
    super(problems.join("\n"));
    this.name = "CourseProblems";
  }
}

/** How the core sees the folder. Each call throws an Error whose message says what to fix. */
export interface CourseReader {
  text: (path: string) => string;
  /** A stored-media ref or image data URL for a picture file. */
  image: (path: string) => string;
}
export interface ExpandContext {
  /** Sources by the id the author uses. */
  sources: Record<string, Source>;
  guide?: StudyGuide;
  /** Prepended to the question id so two courses cannot collide. */
  prefix?: string;
  image?: CourseReader["image"];
}
export interface CourseSummary {
  id: string;
  title: string;
  guideItems: number;
  practisable: number;
  drafts: number;
  cards: number;
  sources: number;
  warnings: string[];
}

const QUESTION_FIELDS = ["id", "format", "prompt", "options", "rows", "key", "explanation", "hints", "case", "calculator", "image", "source", "guideItem", "check"];
const COURSE_FIELDS = ["schema", "id", "title", "subject", "description", "sources", "guide", "questions", "cards"];

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const lf = (s: string) => s.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isId = (v: unknown): v is string => filled(v) && !/[:=]/.test(v);

/** Reports unknown fields. False when the value is not an object at all. */
function shape(v: unknown, allowed: string[], at: string, problems: string[]): v is Obj {
  if (!isObj(v)) {
    problems.push(`${at}must be an object with ${allowed.join(", ")}.`);
    return false;
  }
  for (const k of Object.keys(v))
    if (!allowed.includes(k)) problems.push(`${at}unknown field "${k}". Remove it. Allowed: ${allowed.join(", ")}.`);
  return true;
}
const realDate = (s: unknown) =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

export function expandQuestion(author: unknown, { sources, guide, prefix = "", image }: ExpandContext): ChoiceItem {
  const problems: string[] = [];
  if (!shape(author, QUESTION_FIELDS, "", problems)) throw new CourseProblems(problems);
  const q = author;
  if (!isId(q.id)) problems.push(`id must be nonempty text without ":" or "=".`);
  const knownFormat = CHOICE_FORMATS.includes(q.format);
  if (!knownFormat) problems.push(`unknown format "${q.format}". Use one of: ${CHOICE_FORMATS.join(", ")}.`);
  for (const k of ["options", "rows"])
    if (Array.isArray(q[k])) q[k].forEach((o: unknown, i: number) => shape(o, ["id", "text", "rationale"], `${k}[${i}]: `, problems));
  if (q.case !== undefined) shape(q.case, ["id", "text"], "case: ", problems);

  let source: ChoiceItem["source"] = { id: "?", revision: "?", title: "?", excerpt: "?" };
  if (shape(q.source, ["id", "excerpt"], "source: ", problems)) {
    const found = sources[q.source.id];
    const excerpt = typeof q.source.excerpt === "string" ? lf(q.source.excerpt) : "";
    if (!found) problems.push(`source.id "${q.source.id}" is not a source in course.json. Use one of: ${Object.keys(sources).join(", ") || "(none)"}.`);
    else if (!excerpt.trim()) problems.push("source.excerpt is empty. Quote the passage that supports the key.");
    else {
      const revision = found.revisions.find((r) => r.id === found.current)!;
      if (!revision.text.includes(excerpt))
        problems.push(`source.excerpt is not verbatim in ${found.location}. Copy the passage exactly, including punctuation and line breaks: "${excerpt.slice(0, 80)}"`);
      source = { id: found.id, revision: found.current, title: found.title, excerpt };
    }
  }

  let guideRef: { guideId: string; revisionId: string; itemId: string } | undefined;
  if (q.guideItem !== undefined) {
    const item = guide?.revisions.find((r) => r.id === guide.current)?.sheet.questions.find((x) => x.id === q.guideItem);
    if (!guide) problems.push(`guideItem "${q.guideItem}" needs a study guide. Add "guide" to course.json or remove guideItem.`);
    else if (!item) problems.push(`guideItem "${q.guideItem}" is not an item in the guide.`);
    else if (item.collected) problems.push(`guideItem "${q.guideItem}" is collected work. Do not write questions for it: remove guideItem or the question.`);
    else guideRef = { guideId: guide.id, revisionId: guide.current, itemId: item.id };
  }

  if (q.check !== undefined && shape(q.check, ["reviewer", "date", "basis"], "check: ", problems)) {
    if (!filled(q.check.reviewer) || !filled(q.check.basis)) problems.push("check needs a reviewer and a basis (what you verified against the source).");
    if (!realDate(q.check.date)) problems.push(`check.date must be a YYYY-MM-DD date.`);
  }

  let picture: ChoiceItem["image"];
  if (q.image !== undefined && shape(q.image, ["file", "alt"], "image: ", problems)) {
    if (!filled(q.image.alt)) problems.push("image.alt is required: describe the picture.");
    if (!image) problems.push("image files cannot be read here.");
    else
      try {
        picture = { src: image(q.image.file), alt: q.image.alt };
      } catch (e) {
        problems.push(`image.file: ${message(e)}`);
      }
  }
  if (!knownFormat) throw new CourseProblems(problems);

  const item: ChoiceItem = {
    id: prefix + q.id,
    revision: 1,
    prompt: q.prompt,
    format: q.format,
    options: q.options ?? [],
    ...(q.rows !== undefined ? { rows: q.rows } : {}),
    key: q.key,
    rule: ruleFor(q.format),
    explanation: q.explanation,
    hints: q.hints ?? [],
    source,
    ...(q.case !== undefined ? { case: q.case as ChoiceItem["case"] } : {}),
    ...(picture ? { image: picture } : {}),
    ...(q.calculator !== undefined ? { calculator: q.calculator } : {}),
    meta: { status: "draft", keyOrigin: "agent", ...(guideRef ? { guideRef } : {}) },
  };
  try {
    validateItem(item);
  } catch (e) {
    // A broken picture or nested field was already reported in plainer words.
    if (!problems.some((p) => /^(image|options|rows|case)\b/.test(p))) problems.push(message(e));
  }
  if (problems.length) throw new CourseProblems(problems);
  return q.check ? recordSourceReview(item, q.check.reviewer, q.check.date, q.check.basis) : item;
}

export function buildCourseWorkspace(manifest: unknown, reader: CourseReader, now = Date.now()): { workspace: Workspace; summary: CourseSummary } {
  const problems: string[] = [];
  const warnings: string[] = [];
  const fail = (): never => {
    throw new CourseProblems(problems);
  };
  if (!shape(manifest, COURSE_FIELDS, "course.json: ", problems)) return fail();
  const c = manifest;
  if (c.schema !== COURSE_SCHEMA) problems.push(`course.json: schema must be "${COURSE_SCHEMA}".`);
  if (!(typeof c.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(c.id)))
    problems.push("course.json: id must be up to 80 letters, digits, dots, hyphens or underscores.");
  if (!filled(c.title)) problems.push("course.json: title is required.");
  for (const k of ["subject", "description"]) if (c[k] !== undefined && typeof c[k] !== "string") problems.push(`course.json: ${k} must be text.`);
  const prefix = `${c.id}:`;

  const paths = (field: string): string[] => {
    const v = c[field] ?? [];
    if (Array.isArray(v) && v.every(filled)) return v;
    problems.push(`course.json: ${field} must be a list of file paths.`);
    return [];
  };
  const read = (path: string): string | undefined => {
    try {
      return lf(reader.text(path));
    } catch (e) {
      problems.push(`${path}: ${message(e)}`);
    }
  };
  const json = (path: string): unknown => {
    const text = read(path);
    if (text === undefined) return;
    try {
      return JSON.parse(text);
    } catch (e) {
      problems.push(`${path}: not valid JSON. ${message(e)}`);
    }
  };

  const sources: Record<string, Source> = {};
  const unreadable = new Set<string>();
  if (!Array.isArray(c.sources) || !c.sources.length) problems.push("course.json: sources needs at least one { id, file, title }.");
  else
    c.sources.forEach((s: unknown, i: number) => {
      const at = `course.json: sources[${i}]: `;
      if (!shape(s, ["id", "file", "title", "author", "kind"], at, problems)) return;
      if (!isId(s.id)) return void problems.push(`${at}id must be nonempty text without ":" or "=".`);
      if (sources[s.id] || unreadable.has(s.id)) return void problems.push(`${at}source id "${s.id}" is used twice.`);
      if (!filled(s.title)) problems.push(`${at}title is required.`);
      for (const k of ["author", "kind"]) if (s[k] !== undefined && typeof s[k] !== "string") problems.push(`${at}${k} must be text.`);
      let text: string | undefined;
      if (!filled(s.file) || !/\.(md|txt)$/i.test(s.file)) problems.push(`${at}file must be a .md or .txt path.`);
      else text = read(s.file);
      if (text !== undefined && !text.trim()) problems.push(`${s.file}: the source file is empty.`);
      if (!text?.trim()) return void unreadable.add(s.id);
      const rid = contentHash(text);
      sources[s.id] = {
        id: prefix + s.id,
        title: String(s.title ?? s.id),
        location: s.file,
        author: s.author ?? "",
        kind: s.kind ?? (/\.md$/i.test(s.file) ? "Markdown" : "Text"),
        revisions: [{ id: rid, text, original: text, name: s.file.split("/").at(-1)!, modified: now, created: now }],
        current: rid,
        missing: false,
      };
    });

  let workspace: Workspace = { ...blank(), sources: Object.values(sources) };
  let guide: StudyGuide | undefined;
  let guideBroken = false;
  if (c.guide !== undefined) {
    const sheet = filled(c.guide) ? (json(c.guide) as StudySheet | undefined) : undefined;
    if (!filled(c.guide)) problems.push("course.json: guide must be a file path.");
    if (sheet !== undefined) {
      const errors = isObj(sheet) && sheet.schema === STUDY_SHEET_SCHEMA_V2 ? guideSheetProblems(sheet) : [`schema must be "${STUDY_SHEET_SCHEMA_V2}".`];
      problems.push(...errors.map((e) => `${c.guide}: ${e}`));
      if (!errors.length) {
        workspace = importGuide(workspace, sheet, { now, courseId: c.id }).workspace;
        guide = workspace.guides![0];
      }
    }
    guideBroken = !guide;
  }

  const collections: { file: string; id: string; title: string; reviewed: ChoiceItem[]; drafts: ChoiceItem[] }[] = [];
  const fileIds = new Set<string>(), questionIds = new Map<string, string>(), cases = new Map<string, string>();
  for (const file of paths("questions")) {
    const body = json(file);
    if (body === undefined || !shape(body, ["id", "title", "items"], `${file}: `, problems)) continue;
    if (!isId(body.id)) problems.push(`${file}: id must be nonempty text without ":" or "=".`);
    else if (fileIds.has(body.id)) problems.push(`${file}: question file id "${body.id}" is used twice.`);
    fileIds.add(body.id);
    if (!filled(body.title)) problems.push(`${file}: title is required.`);
    if (!Array.isArray(body.items) || !body.items.length) {
      problems.push(`${file}: items needs at least one question.`);
      continue;
    }
    const entry = { file, id: prefix + body.id, title: body.title, reviewed: [] as ChoiceItem[], drafts: [] as ChoiceItem[] };
    collections.push(entry);
    body.items.forEach((author: unknown, i: number) => {
      const id = isObj(author) && filled(author.id) ? author.id : `items[${i}]`;
      const at = `${file}: ${id}: `;
      if (questionIds.has(id)) problems.push(`${at}question id is already used in ${questionIds.get(id)}. Give every question its own id.`);
      questionIds.set(id, file);
      if (isObj(author) && isObj(author.case)) {
        const text = cases.get(author.case.id);
        if (text !== undefined && text !== author.case.text) problems.push(`${at}case "${author.case.id}" has different text on another question.`);
        cases.set(author.case.id, author.case.text);
      }
      // A source or guide that failed to load is already reported; do not repeat it per question.
      let asked = author;
      let known = sources;
      if (isObj(author) && isObj(author.source) && unreadable.has(author.source.id)) {
        const stand = sources[Object.keys(sources)[0]];
        const text = "?";
        known = { ...sources, [author.source.id]: { ...(stand ?? {}), id: "?", title: "?", location: "?", current: "?", revisions: [{ id: "?", text }] } as Source };
        asked = { ...author, source: { ...author.source, excerpt: text } };
      }
      if (guideBroken && isObj(asked)) {
        const { guideItem: _skipped, ...rest } = asked;
        asked = rest;
      }
      try {
        const item = expandQuestion(asked, { sources: known, guide, prefix, image: reader.image });
        (item.meta?.status === "draft" ? entry.drafts : entry.reviewed).push(item);
      } catch (e) {
        problems.push(...(e instanceof CourseProblems ? e.problems : [message(e)]).map((p) => at + p));
      }
    });
  }

  const sets: SetData[] = [];
  const setIds = new Set<string>();
  for (const file of paths("cards")) {
    const body = json(file);
    if (body === undefined || !shape(body, ["id", "title", "cards"], `${file}: `, problems)) continue;
    if (!isId(body.id)) problems.push(`${file}: id must be nonempty text without ":" or "=".`);
    else if (setIds.has(body.id)) problems.push(`${file}: card set id "${body.id}" is used twice.`);
    setIds.add(body.id);
    if (!filled(body.title)) problems.push(`${file}: title is required.`);
    if (!Array.isArray(body.cards) || !body.cards.length) {
      problems.push(`${file}: cards needs at least one { term, definition }.`);
      continue;
    }
    const set = { ...newSet(body.title), id: prefix + body.id, updated: now };
    set.cards = body.cards.flatMap((card: unknown, i: number) => {
      const at = `${file}: cards[${i}]: `;
      if (!shape(card, ["term", "definition", "alternatives"], at, problems)) return [];
      if (!filled(card.term) || !filled(card.definition)) problems.push(`${at}term and definition are required.`);
      const alternatives = card.alternatives ?? [];
      if (!Array.isArray(alternatives) || !alternatives.every(filled)) problems.push(`${at}alternatives must be a list of nonempty text.`);
      return [{ ...newCard(), id: `${set.id}:${i + 1}`, term: card.term, definition: card.definition, alternatives, authorship: "AI draft" as const }];
    });
    sets.push(set);
  }
  if (problems.length) return fail();

  workspace = {
    ...workspace,
    sets,
    courses: [
      {
        id: c.id,
        title: c.title,
        subject: c.subject ?? "",
        description: c.description ?? "",
        objectives: [],
        studySetIds: sets.map((s) => s.id),
        // A course has no source list of its own; an undated reading list is what files them.
        readingSchedule: [
          {
            id: `${prefix}material`,
            date: "",
            topic: "Course material",
            items: workspace.sources.map((s) => ({ kind: "source" as const, target: s.id, title: s.title, scope: "", revision: s.current })),
          },
        ],
      },
    ],
  };
  const filed: string[] = [];
  for (const entry of collections) {
    try {
      let draftId = entry.id;
      if (entry.reviewed.length) {
        workspace = saveCollection(workspace, { id: entry.id, title: entry.title, items: entry.reviewed, updated: now });
        filed.push(entry.id);
        draftId = `${entry.id}:import`;
      }
      if (entry.drafts.length) {
        workspace = prepareQuestionDraftImport(workspace, { id: entry.id, title: entry.title, items: entry.drafts }, now, c.id).workspace;
        filed.push(draftId);
        validateBindings(workspace, { id: draftId, title: entry.title, items: entry.drafts, updated: now });
      }
    } catch (e) {
      problems.push(`${entry.file}: ${message(e)}`);
    }
  }
  if (problems.length) return fail();
  workspace.courses[0].questionCollectionIds = filed;

  const reviewed = collections.flatMap((entry) => entry.reviewed);
  const all = [...reviewed, ...collections.flatMap((entry) => entry.drafts)];
  const items = guide?.revisions[0].sheet.questions.filter((x) => !x.collected) ?? [];
  const unasked = items.filter((x) => !reviewed.some((q) => q.meta?.guideRef?.itemId === x.id)).map((x) => x.id);
  if (unasked.length) warnings.push(`Guide items with no practisable question: ${unasked.join(", ")}.`);
  const unnumbered = items.filter((x) => !x.ref).map((x) => x.id);
  if (unnumbered.length) warnings.push(`Guide items without "ref" show as drafts in the guide: ${unnumbered.join(", ")}.`);
  // The runner keeps the author's order, so one repeated position gives the answer away.
  const single = all.filter((q) => q.format === "single-choice");
  const spots = new Set(single.map((q) => q.options.findIndex((o) => o.id === q.key[0])));
  if (single.length > 2 && spots.size === 1) warnings.push(`The right choice is number ${[...spots][0] + 1} in all ${single.length} single-choice questions. Vary its position.`);

  return {
    workspace,
    summary: {
      id: c.id,
      title: c.title,
      guideItems: guide?.revisions[0].sheet.questions.length ?? 0,
      practisable: reviewed.length,
      drafts: all.length - reviewed.length,
      cards: sets.reduce((n, s) => n + s.cards.length, 0),
      sources: workspace.sources.length,
      warnings,
    },
  };
}

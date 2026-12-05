import { statusOf, type ChoiceFormat, type ChoiceItem, type ItemStatus } from "./assessment";
import { courseResources } from "./course-workspace";
import { placedItems, FORMAT_LABEL, type Placed } from "./emt";
import { EXAM_FORMATS, isKnown, type ExamProfile } from "./exam-profile";
import type { Workspace } from "./model";
import { partFormats, profileQuestions } from "./rehearsal";

// Coverage, Items and Evidence for any saved exam profile (D3). All of it is derived
// from data that already exists: the profile's course questions, its parts, guide
// links and question attempts. Nothing is stored. Counts only: no readiness number,
// pass estimate or percentage. The EMT profile keeps its blueprint views in emt.ts.

export interface ProfileScope {
  /** Every question the profile's course owns, whatever its status. */
  items: Placed[];
  /** The reviewed or verified ones a rehearsal could draw from. */
  ready: Placed[];
  /** Why the scope is empty or narrowed, in words. */
  notes: string[];
}

export function profileScope(w: Workspace, profile: ExamProfile): ProfileScope {
  const { available, notes } = profileQuestions(w, profile);
  const course = profile.courseId ? w.courses.find((c) => c.id === profile.courseId) : undefined;
  const includes = course ? courseResources(w, course).includesQuestion : undefined;
  const all = placedItems(w);
  const items = profile.courseId ? (course ? all.filter((p) => includes!(p.q)) : []) : all;
  const ids = new Set(items.map((p) => p.q.id));
  return { items, ready: available.filter((p) => ids.has(p.q.id)), notes };
}

/** Raw attempt facts for each question ID, newest attempt last. */
export interface QuestionRecord {
  attempts: number;
  correct: number;
  sittings: number;
  /** Result of the latest attempt, with its time. */
  last?: { correct: boolean; time: number };
}
export function questionRecords(w: Workspace, ids: Set<string>): Map<string, QuestionRecord> {
  const runs = new Map<string, Set<string>>();
  const out = new Map<string, QuestionRecord>();
  for (const a of w.questionAttempts || []) {
    const id = a.snapshot.id;
    if (!ids.has(id)) continue;
    const r = out.get(id) ?? { attempts: 0, correct: 0, sittings: 0 };
    r.attempts++;
    if (a.correct) r.correct++;
    if (!r.last || a.time >= r.last.time) r.last = { correct: a.correct, time: a.time };
    const set = runs.get(id) ?? new Set<string>();
    set.add(a.runId);
    runs.set(id, set);
    r.sittings = set.size;
    out.set(id, r);
  }
  return out;
}

const plain = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
export const briefPrompt = (q: ChoiceItem, max = 160) => {
  const t = plain(q.prompt);
  return t.length > max ? t.slice(0, max) + "…" : t;
};

/** Where a question sits in a guide: the guide's title and the style (section) it was made from. */
export function guideSectionOf(w: Workspace, q: ChoiceItem): string | undefined {
  const ref = q.meta?.guideRef;
  if (!ref) return undefined;
  const guide = w.guides?.find((g) => g.id === ref.guideId);
  if (!guide) return "A guide no longer in this library";
  const sheet = guide.revisions.find((r) => r.id === ref.revisionId)?.sheet;
  const block = sheet?.questions.find((x) => x.id === ref.itemId);
  const section = block ? sheet!.styles.find((s) => s.id === block.style)?.name : undefined;
  return `${guide.title} · ${section ?? "Unknown section"}`;
}

// ---------- Coverage ----------
export interface PartCoverage {
  partId: string;
  label: string;
  format: string;
  /** The count the profile says the part needs, or "unknown". */
  needed: number | "unknown";
  /** Reviewed questions of a format the part draws from; undefined when the part cannot be matched. */
  ready?: number;
  tried?: number;
  /** Why ready is not counted. */
  reason?: string;
}
export interface GroupRow { label: string; ready: number; other: number; tried: number }
export interface ProfileCoverage {
  parts: PartCoverage[];
  groups: { id: "guide" | "source" | "collection"; caption: string; rows: GroupRow[] }[];
  totals: { ready: number; other: number; tried: number; neededKnown: number; neededUnknownParts: number };
  notes: string[];
}

function group(scope: ProfileScope, tried: (id: string) => boolean, label: (p: Placed) => string): GroupRow[] {
  const ready = new Set(scope.ready.map((p) => p.q.id));
  const rows = new Map<string, GroupRow>();
  for (const p of scope.items) {
    const key = label(p);
    const row = rows.get(key) ?? { label: key, ready: 0, other: 0, tried: 0 };
    if (ready.has(p.q.id)) {
      row.ready++;
      if (tried(p.q.id)) row.tried++;
    } else row.other++;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.ready - a.ready || a.label.localeCompare(b.label));
}

export function profileCoverage(w: Workspace, profile: ExamProfile): ProfileCoverage {
  const scope = profileScope(w, profile);
  const records = questionRecords(w, new Set(scope.items.map((p) => p.q.id)));
  const tried = (id: string) => (records.get(id)?.attempts ?? 0) > 0;
  const parts: PartCoverage[] = profile.parts.map((part) => {
    const needed: number | "unknown" = isKnown(part.count) ? part.count.value : "unknown";
    const base = { partId: part.id, label: part.label, needed };
    const formats = partFormats(part);
    if (!isKnown(part.format)) return { ...base, format: "Unknown", reason: "Format unknown" };
    const format = EXAM_FORMATS[part.format.value];
    if (!formats) return { ...base, format, reason: "Not run by the choice runner" };
    const fits = scope.ready.filter((p) => formats.includes(p.q.format));
    return { ...base, format, ready: fits.length, tried: fits.filter((p) => tried(p.q.id)).length };
  });
  const noGuide = "Not linked to a guide";
  return {
    parts,
    groups: [
      { id: "guide", caption: "By guide section", rows: group(scope, tried, (p) => guideSectionOf(w, p.q) ?? noGuide) },
      { id: "source", caption: "By source", rows: group(scope, tried, (p) => p.q.source.title || "No source title") },
      { id: "collection", caption: "By collection", rows: group(scope, tried, (p) => p.collection) },
    ],
    totals: {
      ready: scope.ready.length,
      other: scope.items.length - scope.ready.length,
      tried: scope.ready.filter((p) => tried(p.q.id)).length,
      neededKnown: parts.reduce((n, p) => n + (typeof p.needed === "number" ? p.needed : 0), 0),
      neededUnknownParts: parts.filter((p) => p.needed === "unknown").length,
    },
    notes: scope.notes,
  };
}

// ---------- Items ----------
export interface ItemFilter {
  search: string;
  status: ItemStatus | "any";
  format: ChoiceFormat | "any";
  guide: "any" | "linked" | "unlinked";
  tried: "any" | "tried" | "untried";
}
export const NO_FILTER: ItemFilter = { search: "", status: "any", format: "any", guide: "any", tried: "any" };

export interface ItemRow {
  id: string;
  prompt: string;
  status: ItemStatus;
  format: string;
  collection: string;
  guide: string;
  attempts: number;
}
export function profileItems(w: Workspace, profile: ExamProfile, f: ItemFilter): ItemRow[] {
  const scope = profileScope(w, profile);
  const records = questionRecords(w, new Set(scope.items.map((p) => p.q.id)));
  const search = f.search.trim().toLowerCase();
  return scope.items
    .filter((p) => {
      const n = records.get(p.q.id)?.attempts ?? 0;
      const linked = !!p.q.meta?.guideRef;
      return (f.status === "any" || statusOf(p.q) === f.status) &&
        (f.format === "any" || p.q.format === f.format) &&
        (f.guide === "any" || (f.guide === "linked") === linked) &&
        (f.tried === "any" || (f.tried === "tried") === (n > 0)) &&
        (!search || plain(p.q.prompt).toLowerCase().includes(search) || p.collection.toLowerCase().includes(search));
    })
    .map((p) => ({
      id: p.q.id,
      prompt: briefPrompt(p.q),
      status: statusOf(p.q),
      format: FORMAT_LABEL[p.q.format],
      collection: p.collection,
      guide: guideSectionOf(w, p.q) ?? "Not linked",
      attempts: records.get(p.q.id)?.attempts ?? 0,
    }));
}

// ---------- Evidence ----------
export interface PartEvidence {
  partId: string;
  label: string;
  format: string;
  /** Questions of a matching format in the course, and how many have been attempted. */
  questions?: number;
  seen?: number;
  attempts?: number;
  correct?: number;
  reason?: string;
}
export interface QuestionEvidence extends QuestionRecord {
  id: string;
  prompt: string;
  part: string;
}
export interface ProfileEvidence {
  parts: PartEvidence[];
  questions: QuestionEvidence[];
  totals: { questions: number; seen: number; attempts: number; correct: number };
}
export function profileEvidence(w: Workspace, profile: ExamProfile): ProfileEvidence {
  const scope = profileScope(w, profile);
  const records = questionRecords(w, new Set(scope.items.map((p) => p.q.id)));
  const parts: PartEvidence[] = profile.parts.map((part) => {
    const base = { partId: part.id, label: part.label };
    const formats = partFormats(part);
    if (!isKnown(part.format)) return { ...base, format: "Unknown", reason: "Format unknown" };
    const format = EXAM_FORMATS[part.format.value];
    if (!formats) return { ...base, format, reason: "Not run by the choice runner" };
    const fits = scope.items.filter((p) => formats.includes(p.q.format) && p.status !== "draft");
    const seen = fits.filter((p) => (records.get(p.q.id)?.attempts ?? 0) > 0);
    return {
      ...base, format, questions: fits.length, seen: seen.length,
      attempts: seen.reduce((n, p) => n + records.get(p.q.id)!.attempts, 0),
      correct: seen.reduce((n, p) => n + records.get(p.q.id)!.correct, 0),
    };
  });
  const partLabel = (q: ChoiceItem) => {
    const hits = profile.parts.filter((part) => partFormats(part)?.includes(q.format)).map((part) => part.label);
    return hits.length ? hits.join(", ") : "No matching part";
  };
  const questions = scope.items
    .filter((p) => records.has(p.q.id))
    .map((p) => ({ id: p.q.id, prompt: briefPrompt(p.q, 120), part: partLabel(p.q), ...records.get(p.q.id)! }))
    .sort((a, b) => b.last!.time - a.last!.time);
  const all = [...records.values()];
  return {
    parts,
    questions,
    totals: {
      questions: scope.items.length,
      seen: records.size,
      attempts: all.reduce((n, r) => n + r.attempts, 0),
      correct: all.reduce((n, r) => n + r.correct, 0),
    },
  };
}

import type { Workspace } from "./model";

// Exam profiles (docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md, XR1). Every fact about
// an exam is either known, with the place the instructor or blueprint says so,
// or explicitly unknown. Unknown is stored, so it can never be mistaken for a
// default and a rehearsal never invents a format, count or point value.
export type Known<T> = { value: T; from: string } | { unknown: true };

export const EXAM_FORMATS = {
  "single-choice": "Single choice",
  "multiple-response": "Multiple response",
  "mixed-choice": "Mixed choice",
  "short-answer": "Short answer",
  essay: "Essay",
  translation: "Translation",
  other: "Other",
} as const;
export type ExamFormat = keyof typeof EXAM_FORMATS;

export type ExamPart = {
  id: string;
  label: string;
  format: Known<ExamFormat>;
  count: Known<number>;
  points: Known<number>;
};

export type ExamProfile = {
  id: string;
  title: string;
  courseId?: string;
  // A built-in profile the learner has saved a copy of. Only the EMT one exists.
  preset?: "emt-nremt";
  window: Known<{ start: string; end?: string }>;
  durationMinutes: Known<number>;
  aids: Known<string>;
  parts: ExamPart[];
  created: number;
  updated: number;
};

export const UNKNOWN = { unknown: true } as const;
export const isKnown = <T,>(k: Known<T>): k is { value: T; from: string } => !("unknown" in k);

// The value the select in Practice › Questions uses for the EMT preset. It kept
// the old Practice target value so saved tab setups and links still resolve.
export const EMT_CHOICE = "emt";
export const NO_PROFILE = "course";

// Profiles the learner can choose: stored ones, with the EMT preset first. A
// stored copy of the preset replaces the built-in one.
export function examProfiles(w: Workspace, emtPreset: () => ExamProfile): ExamProfile[] {
  const stored = w.examProfiles || [];
  const emt = stored.find((p) => p.preset === "emt-nremt") ?? emtPreset();
  return [emt, ...stored.filter((p) => p !== emt).sort((a, b) => a.title.localeCompare(b.title))];
}

export const profileChoice = (p: ExamProfile) => (p.preset === "emt-nremt" ? EMT_CHOICE : p.id);
export const profileForChoice = (w: Workspace, choice: string, emtPreset: () => ExamProfile) =>
  choice === NO_PROFILE ? undefined : examProfiles(w, emtPreset).find((p) => profileChoice(p) === choice);

export function saveExamProfile(w: Workspace, profile: ExamProfile, now = Date.now()): Workspace {
  const next = { ...profile, updated: now };
  const rest = (w.examProfiles || []).filter((p) => p.id !== profile.id);
  return { ...w, examProfiles: [...rest, next] };
}

// Removing a stored profile never touches questions, runs, attempts or scores.
// The last removal drops the field, so the workspace exports its older envelope again.
export function removeExamProfile(w: Workspace, id: string): Workspace {
  const rest = (w.examProfiles || []).filter((p) => p.id !== id);
  const { examProfiles: _drop, ...without } = w;
  return rest.length ? { ...w, examProfiles: rest } : without;
}

// Profiles need envelope 10 only when at least one is saved.
export const hasExamProfiles = (w: Pick<Workspace, "examProfiles">) => (w.examProfiles?.length ?? 0) > 0;

export function newExamProfile(title: string, courseId: string | undefined, now: number, id: string): ExamProfile {
  return {
    id,
    title: title.trim() || "Untitled exam",
    ...(courseId ? { courseId } : {}),
    window: UNKNOWN,
    durationMinutes: UNKNOWN,
    aids: UNKNOWN,
    parts: [{ id: "part-1", label: "Part 1", format: UNKNOWN, count: UNKNOWN, points: UNKNOWN }],
    created: now,
    updated: now,
  };
}

export const describeKnown = <T,>(k: Known<T>, show: (v: T) => string) =>
  isKnown(k) ? show(k.value) : "Unknown";

const text = (v: unknown, max = 500) => typeof v === "string" && v.length <= max;
const nonEmpty = (v: unknown, max = 500) => text(v, max) && (v as string).trim().length > 0;
const date = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v);
function known<T>(k: unknown, value: (v: unknown) => v is T): k is Known<T> {
  if (!k || typeof k !== "object" || Array.isArray(k)) return false;
  const o = k as Record<string, unknown>;
  if ("unknown" in o) return o.unknown === true && Object.keys(o).length === 1;
  return Object.keys(o).length === 2 && nonEmpty(o.from) && value(o.value);
}
const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 1000;
const points = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 10000;
const minutes = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 1440;
const format = (v: unknown): v is ExamFormat => typeof v === "string" && v in EXAM_FORMATS;
const aidsText = (v: unknown): v is string => nonEmpty(v);
const windowValue = (v: unknown): v is { start: string; end?: string } => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return date(o.start) && (o.end === undefined || (date(o.end) && (o.end as string) >= (o.start as string))) &&
    Object.keys(o).every((k) => k === "start" || k === "end");
};

export function validExamProfile(p: unknown): p is ExamProfile {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false;
  const o = p as Record<string, unknown>;
  return nonEmpty(o.id, 200) && nonEmpty(o.title, 200) &&
    (o.courseId === undefined || nonEmpty(o.courseId, 200)) &&
    (o.preset === undefined || o.preset === "emt-nremt") &&
    known(o.window, windowValue) && known(o.durationMinutes, minutes) && known(o.aids, aidsText) &&
    Array.isArray(o.parts) && o.parts.length >= 1 && o.parts.length <= 20 &&
    new Set(o.parts.map((x: any) => x?.id)).size === o.parts.length &&
    o.parts.every((x: any) => x && typeof x === "object" && nonEmpty(x.id, 100) && nonEmpty(x.label, 200) &&
      known(x.format, format) && known(x.count, count) && known(x.points, points)) &&
    typeof o.created === "number" && typeof o.updated === "number";
}

// Workspace-level check used by storage validation and merge.
export function validateExamProfiles(w: Workspace) {
  const list = w.examProfiles;
  if (list === undefined) return;
  if (!Array.isArray(list) || !list.every(validExamProfile)) throw new Error("An exam profile in this workspace is damaged.");
  if (new Set(list.map((p) => p.id)).size !== list.length) throw new Error("Exam profile IDs repeat.");
  if (list.filter((p) => p.preset === "emt-nremt").length > 1) throw new Error("Only one EMT exam profile can be saved.");
  // A profile whose course was later deleted stays valid and reads as having no course.
}

// XR6: an exam profile's window locks its course's guides, like a window set in the
// course policy (GL4). Dates are local. A date-only end runs through that whole day.
// A window with no end (DECISION for Weibao to confirm, December 5): if the start has a
// time and the duration is known, the lock ends at start + duration; otherwise it runs
// through the end of the start's day. The lock is always bounded, never open-ended, and
// editing or removing the profile lifts it. The aids text is not parsed: an open-book
// profile with a window locks too, since a guide's worked answers are not the exam's aids.
export interface ProfileWindow { id: string; label: string; start: number; end: number; profileId: string }
const localTime = (v: string) => {
  const [d, t] = v.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [h, min] = t ? t.split(":").map(Number) : [0, 0];
  return new Date(y, m - 1, day, h, min).getTime();
};
const endOfDay = (v: string) => { const [y, m, d] = v.split("T")[0].split("-").map(Number); return new Date(y, m - 1, d + 1).getTime(); };
export function profileWindow(p: ExamProfile): ProfileWindow | undefined {
  if (!isKnown(p.window)) return undefined;
  const { start, end } = p.window.value;
  const s = localTime(start);
  let e: number;
  if (end) e = end.includes("T") ? localTime(end) : endOfDay(end);
  else if (start.includes("T") && isKnown(p.durationMinutes)) e = s + p.durationMinutes.value * 60_000;
  else e = endOfDay(start);
  return e > s ? { id: "profile:" + p.id, label: p.title, start: s, end: e, profileId: p.id } : undefined;
}
/** Windows from the learner's saved profiles for one course. */
export const profileWindows = (w: Workspace, courseId: string | undefined): ProfileWindow[] =>
  courseId ? (w.examProfiles || []).filter((p) => p.courseId === courseId).flatMap((p) => profileWindow(p) ?? []) : [];

import type { ChoiceFormat, ChoiceItem, RunPart } from "./assessment";
import { buildMock, historyOf, keepCases, MOCK_MAX, pool, type Built, type Placed, type Rng } from "./emt";
import { isKnown, type ExamPart, type ExamProfile } from "./exam-profile";
import { matchingPractice } from "./quiz-practice";
import type { Workspace } from "./model";

// Rehearsal builder (docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md, XR2). Pure: it reads
// the workspace and returns a Built the quiz runner already consumes. It never
// invents a format, count or point value; a part it cannot run is listed with the
// reason and contributes nothing.

export type RehearsalPart = {
  partId: string;
  label: string;
  wanted: number | "unknown";
  drawn: number;
  /** The profile's points for this part, recorded as stated and never scaled. */
  points?: number;
  /** Why the part contributes nothing. */
  skipped?: string;
};
export type Rehearsal = { built: Built; parts: RehearsalPart[]; notes: string[] };
export type RehearsalOptions = { now?: number; seed?: number };

// Small deterministic generator (mulberry32) so a seed reproduces a rehearsal.
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The runner formats a part can draw from. Short answers are self-marked
// against their rubric after the rehearsal is submitted; essay and translation
// parts use the same path.
const PART_FORMATS: Record<string, ChoiceFormat[]> = {
  "single-choice": ["single-choice"],
  "multiple-response": ["multiple-response"],
  "mixed-choice": ["single-choice", "multiple-response"],
  "short-answer": ["short-answer"],
  // There is no stored essay or translation question format. The only written,
  // rubric-marked format is short-answer, so long written parts draw from it and
  // the learner marks them against the rubric after submitting.
  essay: ["short-answer"],
  translation: ["short-answer"],
};
const NOT_RUNNABLE: Record<string, string> = {
  other: "Other formats are not run by the choice runner",
};

// S3 adds `guideRef` to choice items. Until then no item carries it and nothing
// is excluded; once present, an item linked to a collected guide item stays out.
type GuideRef = { guideId: string; itemId: string };
const guideRefOf = (q: ChoiceItem): GuideRef | undefined =>
  (q.meta as { guideRef?: GuideRef } | undefined)?.guideRef;
export function linkedToCollected(w: Workspace, q: ChoiceItem): boolean {
  const ref = guideRefOf(q);
  if (!ref) return false;
  if ((w.coursePolicies || []).some((p) => p.collected.includes(`${ref.guideId}/${ref.itemId}`))) return true;
  const guide = (w.guides || []).find((g) => g.id === ref.guideId);
  return !!guide?.revisions.some((r) => r.sheet.questions.some((x) => x.id === ref.itemId && x.collected === true));
}

const shuffled = <T,>(xs: T[], rng: Rng): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// The reviewed questions a non-EMT profile can draw from: its course's questions (or all
// reviewed questions when it has no course), minus any linked to a collected guide item.
// Shared by the rehearsal builder and the profile views so both count the same pool.
export function profileQuestions(w: Workspace, profile: ExamProfile): { available: Placed[]; notes: string[] } {
  const notes: string[] = [];
  let available: Placed[];
  if (profile.courseId) {
    if (!w.courses.some((c) => c.id === profile.courseId)) {
      available = [];
      notes.push("The profile's course is no longer in this workspace, so no questions are available.");
    } else available = matchingPractice(w, { courseId: profile.courseId }, pool(w));
  } else available = pool(w);
  return { available: available.filter((p) => !linkedToCollected(w, p.q)), notes };
}

/** The question formats a part draws from; undefined when its format is unknown or not run. */
export const partFormats = (part: ExamPart): ChoiceFormat[] | undefined =>
  isKnown(part.format) ? PART_FORMATS[part.format.value] : undefined;

function skipReason(part: ExamPart): string | undefined {
  if (!isKnown(part.format)) return "Format unknown";
  const format = part.format.value;
  if (!PART_FORMATS[format]) return NOT_RUNNABLE[format] ?? "Format not run by the choice runner";
  if (!isKnown(part.count)) return "Count unknown";
  return undefined;
}

export function buildRehearsal(w: Workspace, profile: ExamProfile, opts: RehearsalOptions = {}): Rehearsal {
  const now = opts.now ?? Date.now();
  const rng = opts.seed === undefined ? Math.random : seededRng(opts.seed);
  const knownPoints = (p: ExamPart) => (isKnown(p.points) ? { points: p.points.value } : {});

  // The EMT mock keeps its own blueprint-weighted builder, unchanged.
  if (profile.preset === "emt-nremt") {
    const part = profile.parts[0];
    const count = part && isKnown(part.count) ? part.count.value : MOCK_MAX;
    const built = buildMock(w, count, rng);
    return {
      built,
      notes: built.notes,
      parts: [{
        partId: part?.id ?? "cognitive",
        label: part?.label ?? "Cognitive exam",
        wanted: count,
        drawn: built.items.length,
        ...(part ? knownPoints(part) : {}),
      }],
    };
  }

  const { available, notes } = profileQuestions(w, profile);

  const used = new Set<string>();
  const drawnParts: RunPart[] = [];
  const drawn: Placed[] = [];
  const parts: RehearsalPart[] = [];
  for (const part of profile.parts) {
    const base = { partId: part.id, label: part.label, ...knownPoints(part) };
    const skipped = skipReason(part);
    if (skipped) {
      parts.push({ ...base, wanted: isKnown(part.count) ? part.count.value : "unknown", drawn: 0, skipped });
      continue;
    }
    const wanted = (part.count as { value: number }).value;
    const formats = PART_FORMATS[(part.format as { value: string }).value];
    const fits = available.filter((p) => !used.has(p.q.id) && formats.includes(p.q.format));
    const seen = fits.map((p) => ({ p, h: historyOf(w, p.q, now) }));
    // Unseen first, then last answered wrong, then everything else.
    const order = [
      ...shuffled(seen.filter((x) => x.h.attempts === 0), rng),
      ...shuffled(seen.filter((x) => x.h.attempts > 0 && x.h.lastCorrect === false), rng),
      ...shuffled(seen.filter((x) => x.h.attempts > 0 && x.h.lastCorrect !== false), rng),
    ].map((x) => x.p);
    const picked = order.slice(0, wanted);
    picked.forEach((p) => used.add(p.q.id));
    if (picked.length) drawnParts.push({ id: part.id, label: part.label, items: picked.map((p) => p.q.id) });
    drawn.push(...picked);
    parts.push({ ...base, wanted, drawn: picked.length });
    if (picked.length < wanted) notes.push(`${part.label}: ${picked.length} of ${wanted} available`);
  }

  for (const p of parts.filter((x) => x.skipped))
    notes.push(`${p.label}: skipped. ${p.skipped}.${p.points !== undefined ? ` Its ${p.points} points are not in this run.` : ""}`);
  if (!parts.some((p) => !p.skipped)) notes.push("No part of this profile can be rehearsed yet.");

  const items = keepCases(w, drawn);
  const finalIds = new Set(items.map((p) => p.q.id));
  const runParts = drawnParts
    .map((p) => ({ ...p, items: p.items.filter((id) => finalIds.has(id)) }))
    .filter((p) => p.items.length);
  const wantedTotal = parts.reduce((n, p) => n + (typeof p.wanted === "number" && !p.skipped ? p.wanted : 0), 0);
  return {
    parts,
    notes,
    built: {
      items,
      short: Math.max(0, wantedTotal - items.length),
      notes,
      profile: {
        kind: "custom",
        scored: false,
        reviewedFallbacks: items.filter((p) => p.status !== "verified").length,
        note: `Rehearsal: ${profile.title}`,
        // Each drawn question keeps the part it was drawn for, so the runner can
        // move between parts and results can be read by part.
        ...(runParts.length ? { parts: runParts } : {}),
      },
    },
  };
}

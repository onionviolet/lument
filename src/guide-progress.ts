import { currentAttempts, currentRevision, guideLock, itemStanding, itemView, policyFor, progressFor, sectionStanding, type SectionStanding, type StudyGuide } from "./guide";
import type { Workspace } from "./model";

// Study guide standing for the Progress page. Derived from the guideAttempts that count
// for each guide's current revision with the same itemStanding rule the guide itself uses
// (SG6), so the two never disagree. Nothing is stored.
export interface GuideRow extends SectionStanding {
  guide: StudyGuide;
  title: string;
  courseTitle?: string;
  /** First missed item in sheet order, so the link lands where work is owed. */
  firstMissed?: string;
  /** Latest scored attempt that counts for the current revision. */
  last: number;
  /** Missed items in sheet order, each with its own latest scored attempt. */
  misses: { id: string; last: number }[];
}

export function guideRows(w: Workspace): GuideRow[] {
  const rows: GuideRow[] = [];
  for (const guide of w.guides || []) {
    const rev = currentRevision(guide);
    if (!rev) continue;
    const attempts = currentAttempts(w, guide);
    const scored = attempts.filter((a) => a.scored && a.correct !== null);
    if (!scored.length) continue;
    const policy = policyFor(w, guide);
    const progress = progressFor(w, guide);
    const standings = rev.sheet.questions.map((q) => {
      const v = itemView(guide, rev.id, q, policy, progress);
      return { id: q.id, s: itemStanding(v, attempts, rev.id) };
    });
    const misses = standings.filter((x) => x.s === "missed").map(({ id }) =>
      ({ id, last: Math.max(...scored.filter((a) => a.itemId === id).map((a) => a.time)) }));
    rows.push({
      ...sectionStanding(standings.map((x) => x.s)),
      guide,
      title: rev.sheet.title,
      courseTitle: w.courses.find((c) => c.id === guide.courseId)?.title,
      firstMissed: misses[0]?.id,
      last: Math.max(...scored.map((a) => a.time)),
      misses,
    });
  }
  return rows.sort((a, b) => b.missed - a.missed || b.last - a.last);
}

/** Guides to return to on Today: some item's latest checked answer is a miss from before today, so
 *  a return is a spaced retry rather than the same sitting. Practicing other items does not hide it.
 *  The row's misses and dates cover only those items. A guide locked by an exam window is left out. */
export function guideReturns(w: Workspace, now: number): GuideRow[] {
  const d = new Date(now);
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return guideRows(w).flatMap((r) => {
    const due = r.misses.filter((m) => m.last < dayStart);
    return due.length && !guideLock(w, r.guide, now) ? [{ ...r, missed: due.length, firstMissed: due[0].id, last: Math.max(...due.map((m) => m.last)), misses: due }] : [];
  });
}

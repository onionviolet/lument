import { currentRevision, examLock, itemStanding, itemView, policyFor, progressFor, sectionStanding, type SectionStanding, type StudyGuide } from "./guide";
import type { Workspace } from "./model";

// Study guide standing for the Progress page. Derived from guideAttempts on each
// guide's current revision with the same itemStanding rule the guide itself uses
// (SG6), so the two never disagree. Nothing is stored.
export interface GuideRow extends SectionStanding {
  guide: StudyGuide;
  title: string;
  courseTitle?: string;
  /** First missed item in sheet order, so the link lands where work is owed. */
  firstMissed?: string;
  /** Latest scored attempt on the current revision. */
  last: number;
}

export function guideRows(w: Workspace): GuideRow[] {
  const rows: GuideRow[] = [];
  const all = w.guideAttempts || [];
  for (const guide of w.guides || []) {
    const rev = currentRevision(guide);
    if (!rev) continue;
    const attempts = all.filter((a) => a.guideId === guide.id);
    const scored = attempts.filter((a) => a.revisionId === rev.id && a.scored && a.correct !== null);
    if (!scored.length) continue;
    const policy = policyFor(w, guide);
    const progress = progressFor(w, guide);
    const standings = rev.sheet.questions.map((q) => {
      const v = itemView(guide, rev.id, q, policy, progress);
      return { id: q.id, s: itemStanding(v, attempts, rev.id) };
    });
    rows.push({
      ...sectionStanding(standings.map((x) => x.s)),
      guide,
      title: rev.sheet.title,
      courseTitle: w.courses.find((c) => c.id === guide.courseId)?.title,
      firstMissed: standings.find((x) => x.s === "missed")?.id,
      last: Math.max(...scored.map((a) => a.time)),
    });
  }
  return rows.sort((a, b) => b.missed - a.missed || b.last - a.last);
}

/** Guides to return to on Today: some item's latest checked answer is a miss, and the guide
 *  was last practiced before today, so a return is a spaced retry rather than the same sitting.
 *  A guide locked by an exam window is left out. */
export function guideReturns(w: Workspace, now: number): GuideRow[] {
  const d = new Date(now);
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return guideRows(w).filter((r) => r.missed > 0 && r.last < dayStart && !examLock(policyFor(w, r.guide), now));
}

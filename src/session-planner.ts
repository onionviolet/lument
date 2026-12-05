import { historyOf, pool } from "./emt";
import { isKnown, profileWindow, type ExamProfile } from "./exam-profile";
import { guideRows } from "./guide-progress";
import type { Workspace } from "./model";
import { matchingPractice } from "./quiz-practice";
import { linkedToCollected } from "./rehearsal";

// XR5 session planner. For each saved exam profile with a known date still ahead, propose
// a session, ordered by how soon the exam is, then how much is missed or unseen, then the
// exam's weight in points, across courses. Each proposal says why it was picked. This is a
// suggestion list only: no readiness number, nothing stored, so removing or editing a
// profile changes its proposals at once.
export interface PlannedSession {
  profile: ExamProfile;
  courseTitle?: string;
  /** Whole local days until the exam starts; 1 is tomorrow. */
  daysLeft: number;
  missed: number;
  unseen: number;
  guideMisses: number;
  firstGuideMiss?: { guideId: string; courseId?: string; block: string };
  points?: number;
  why: string;
}

const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export function planSessions(w: Workspace, now: number): PlannedSession[] {
  const plans: PlannedSession[] = [];
  const all = pool(w);
  const guides = guideRows(w);
  for (const profile of w.examProfiles || []) {
    const win = profileWindow(profile);
    if (!win || win.start <= now) continue;
    const course = profile.courseId ? w.courses.find((c) => c.id === profile.courseId) : undefined;
    if (profile.courseId && !course) continue;
    const items = (profile.courseId ? matchingPractice(w, { courseId: profile.courseId }, all) : all).filter((p) => !linkedToCollected(w, p.q));
    let missed = 0, unseen = 0;
    for (const p of items) {
      const h = historyOf(w, p.q, now);
      if (h.attempts === 0) unseen++;
      else if (h.lastCorrect === false) missed++;
    }
    const courseGuides = profile.courseId ? guides.filter((g) => g.guide.courseId === profile.courseId) : [];
    const guideMisses = courseGuides.reduce((n, g) => n + g.missed, 0);
    const withMiss = courseGuides.find((g) => g.firstMissed);
    if (!missed && !unseen && !guideMisses) continue;
    const knownPoints = profile.parts.filter((p) => isKnown(p.points)).map((p) => (p.points as { value: number }).value);
    const points = knownPoints.length ? knownPoints.reduce((a, b) => a + b, 0) : undefined;
    const daysLeft = Math.round((day(win.start) - day(now)) / 86_400_000);
    const when = daysLeft <= 0 ? "later today" : daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
    const owed = [
      missed && plural(missed, "missed question"),
      unseen && plural(unseen, "question") + " not tried yet",
      guideMisses && plural(guideMisses, "missed guide item"),
    ].filter(Boolean).join(", ");
    plans.push({
      profile, courseTitle: course?.title, daysLeft, missed, unseen, guideMisses, points,
      ...(withMiss ? { firstGuideMiss: { guideId: withMiss.guide.id, courseId: withMiss.guide.courseId, block: withMiss.firstMissed! } } : {}),
      why: `Exam ${when}. ${owed[0].toUpperCase()}${owed.slice(1)}${points !== undefined ? `; the profile lists ${plural(points, "point")}` : ""}.`,
    });
  }
  return plans.sort((a, b) =>
    a.daysLeft - b.daysLeft ||
    (b.missed + b.guideMisses + b.unseen) - (a.missed + a.guideMisses + a.unseen) ||
    (b.points ?? 0) - (a.points ?? 0));
}

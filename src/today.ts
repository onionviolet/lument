// What the Today page shows: today's readings and the next class days from
// every course's reading schedule, and cards whose review has come due.
// Read-only over the workspace; nothing here is stored.
import { activeReviewRows, cardRevisionKey } from "./engine";
import type { Course, SetData, Source, Workspace } from "./model";
import {
  isStudyAid,
  localClassDate,
  type ReadingDay,
  type ReadingItem,
} from "./reading-schedule";

export interface TodayReading {
  course: Course;
  day: ReadingDay;
  item: ReadingItem;
  // Assigned on an earlier class day and still unread.
  overdue: boolean;
  // For a class day that hasn't come yet.
  later?: boolean;
}
export interface Today {
  date: string;
  readings: TodayReading[];
  upcoming: { course: Course; day: ReadingDay }[];
  due: { set: SetData; count: number }[];
  dueCount: number;
  // When the next review comes due, if none is due now.
  nextDue?: number;
  headline: string;
}

const plural = (n: number, one: string, many = one + "s") =>
  `${n} ${n === 1 ? one : many}`;

export function todayOf(w: Workspace, now = new Date()): Today {
  const date = localClassDate(now);
  const readings: TodayReading[] = [];
  const upcoming: Today["upcoming"] = [];
  for (const course of w.courses) {
    for (const day of course.readingSchedule ?? []) {
      if (!day.date) continue;
      if (day.date > date) upcoming.push({ course, day });
      else
        day.items.forEach((item) => {
          if (isStudyAid(item)) return;
          const overdue = day.date < date;
          // Earlier days only count while something is still unread.
          if (overdue && item.done) return;
          readings.push({ course, day, item, overdue });
        });
    }
  }
  readings.sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      a.day.date.localeCompare(b.day.date) ||
      a.course.title.localeCompare(b.course.title),
  );
  upcoming.sort(
    (a, b) =>
      a.day.date.localeCompare(b.day.date) || a.course.title.localeCompare(b.course.title),
  );

  const time = now.getTime();
  const reviews = activeReviewRows(w);
  const dueCards = new Set(reviews.filter((r) => r.due <= time).map((r) => cardRevisionKey(r.cardId, r.revision)));
  const due = w.sets
    .filter((s) => !s.archived)
    .map((set) => ({
      set,
      // Same cards a "due" study session would draw.
      count: set.cards.filter(
        (c) => dueCards.has(cardRevisionKey(c.id, c.revision)),
      ).length,
    }))
    .filter((x) => x.count)
    .sort((a, b) => b.count - a.count || a.set.title.localeCompare(b.set.title));
  const dueCount = due.reduce((n, x) => n + x.count, 0);

  const left = readings.filter((r) => !r.item.done).length;
  const parts = [
    left ? plural(left, "reading") : "",
    dueCount ? plural(dueCount, "card") + " to review" : "",
  ].filter(Boolean);
  const headline = parts.length
    ? `${parts.join(" and ")} left today.`
    : readings.length
      ? "Today's readings are done."
      : "Nothing scheduled for today.";
  const nextDue = dueCount
    ? undefined
    : reviews.reduce<number | undefined>(
        (soonest, r) => (r.due > time && (soonest === undefined || r.due < soonest) ? r.due : soonest),
        undefined,
      );
  return { date, readings, upcoming: upcoming.slice(0, 6), due, dueCount, nextDue, headline };
}

// "Wed, Nov 18" for a YYYY-MM-DD class date, in local time.
export function classDayLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// Hover peeks: a title line, then what you would otherwise have to open the thing to learn.
export function peeks(w: Workspace, now?: Date): ReturnType<typeof peeksAt> {
  // A list asks once for every row. The answer is the same for all of them, so it is worked out once.
  if (now) return peeksAt(w, now);
  if (kept?.w !== w || Date.now() - kept.at > 30_000) kept = { w, at: Date.now(), is: peeksAt(w, new Date()) };
  return kept.is;
}
let kept: { w: Workspace; at: number; is: ReturnType<typeof peeksAt> } | undefined;
function peeksAt(w: Workspace, now: Date) {
  const today = todayOf(w, now), notes = new Map<string, number>();
  for (const n of w.notes) if (n.sourceId) notes.set(n.sourceId, (notes.get(n.sourceId) ?? 0) + 1);
  const due = new Map(today.due.map((d) => [d.set.id, d.count]));
  return {
    set: (s: SetData) =>
      [
        s.title,
        `${plural(s.cards.length, "card")} · ${due.has(s.id) ? due.get(s.id) + " due now" : "nothing due"}`,
      ].join("\n"),
    course(c: Course) {
      const unread = today.readings.filter((r) => r.course.id === c.id && !r.item.done).length;
      const next = today.upcoming.find((u) => u.course.id === c.id);
      return [
        c.title,
        unread ? `${plural(unread, "reading")} to do` : "",
        next ? `Next class ${classDayLabel(next.day.date)}` : "",
        !unread && !next ? "No readings scheduled" : "",
      ]
        .filter(Boolean)
        .join("\n");
    },
    source(s: Source) {
      const count = notes.get(s.id);
      return [s.title, `${s.kind} · ${count ? plural(count, "note") : "no notes yet"}`].join("\n");
    },
  };
}

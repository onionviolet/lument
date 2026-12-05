import type { Attempt } from "./model";

// True retention, after Anki's statistic: of the checked card answers that came back
// on a later day than the previous checked answer to the same card revision, how many
// were right. First answers and same-day re-drills are left out, because they measure
// short-term recall, not whether a spaced review held. A gap of 21 days or more counts
// as mature, the same line Anki uses. Derived from attempts; nothing is stored.
export const MATURE_DAYS = 21;
export const RETENTION_PERIODS = [7, 30, "all"] as const;
export type RetentionPeriod = (typeof RETENTION_PERIODS)[number];
export interface RetentionCell { right: number; total: number }
export interface RetentionRow { period: RetentionPeriod; young: RetentionCell; mature: RetentionCell; all: RetentionCell }

const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
/** Whole local calendar days between two times (DST-safe by rounding). */
const daysBetween = (a: number, b: number) => Math.round((day(b) - day(a)) / 86_400_000);

export interface SpacedReview { time: number; gap: number; correct: boolean }
export function spacedReviews(attempts: Attempt[]): SpacedReview[] {
  const byCard = new Map<string, Attempt[]>();
  for (const a of attempts) {
    if (a.correct === null) continue;
    const k = a.cardId + ":" + a.revision;
    (byCard.get(k) ?? byCard.set(k, []).get(k)!).push(a);
  }
  const out: SpacedReview[] = [];
  for (const list of byCard.values()) {
    list.sort((x, y) => x.time - y.time);
    for (let i = 1; i < list.length; i++) {
      const gap = daysBetween(list[i - 1].time, list[i].time);
      if (gap >= 1) out.push({ time: list[i].time, gap, correct: list[i].correct === true || !!list[i].override });
    }
  }
  return out;
}

export function retentionTable(attempts: Attempt[], now: number): RetentionRow[] {
  const reviews = spacedReviews(attempts);
  return RETENTION_PERIODS.map((period) => {
    const from = period === "all" ? -Infinity : day(now) - (period - 1) * 86_400_000;
    const row: RetentionRow = { period, young: { right: 0, total: 0 }, mature: { right: 0, total: 0 }, all: { right: 0, total: 0 } };
    for (const r of reviews) {
      if (r.time < from || r.time > now) continue;
      for (const cell of [r.gap >= MATURE_DAYS ? row.mature : row.young, row.all]) {
        cell.total++;
        if (r.correct) cell.right++;
      }
    }
    return row;
  });
}

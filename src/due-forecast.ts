import type { Workspace } from "./model";

// Coming up: how many card reviews fall due today and on each of the next 6 local
// days, after Anki's Future Due chart. Derived and read-only from Review.due for
// cards in non-archived sets at their current revision. Overdue reviews are folded
// into today. Lumen shows no readiness score; this is only a count of scheduled work.
export const FORECAST_DAYS = 7;

export interface ForecastDay {
  start: number; // local midnight, ms
  count: number;
}

export interface DueForecast {
  days: ForecastDay[];
  total: number;
}

export function dueForecast(w: Workspace, now: number): DueForecast {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  // Build each boundary with setDate so DST days of 23 or 25 hours stay correct.
  const starts = Array.from({ length: FORECAST_DAYS + 1 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    return d.getTime();
  });
  const live = new Set<string>();
  for (const set of w.sets) {
    if (set.archived) continue;
    for (const card of set.cards) live.add(card.id + ":" + card.revision);
  }
  const counts = new Array<number>(FORECAST_DAYS).fill(0);
  for (const r of w.reviews) {
    if (!live.has(r.cardId + ":" + r.revision)) continue;
    if (r.due >= starts[FORECAST_DAYS]) continue;
    let i = 0;
    while (i < FORECAST_DAYS - 1 && r.due >= starts[i + 1]) i++;
    counts[i]++;
  }
  const days = counts.map((count, i) => ({ start: starts[i], count }));
  return { days, total: counts.reduce((a, b) => a + b, 0) };
}

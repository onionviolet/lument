// Finds room for a new card. A card goes beside what it came from, level with the words it came from, and never on top of another.
import type { Place } from "./model";

export const GAP = 28;
const meets = (a: Place, b: Place, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
/** The nearest free place at or below `want`. After `reach` it starts a new column to the right. */
export function freePlace(taken: readonly Place[], want: Place, { gap = GAP, reach = 1400 }: { gap?: number; reach?: number } = {}): Place {
  let at = { ...want };
  for (let column = 0; column < 12; column++) {
    for (let tries = 0; tries <= taken.length; tries++) {
      const hit = taken.filter((t) => meets(at, t, gap - 0.5));
      if (!hit.length) return at;
      at = { ...at, y: Math.max(...hit.map((t) => t.y + t.h)) + gap };
      if (at.y > want.y + reach) break;
    }
    at = { ...want, x: want.x + (column + 1) * (want.w + gap) };
  }
  return at;
}
/** Beside a card: to its right, `level` down from its top. */
export const beside = (from: Place, level: number, size: { w: number; h: number }, taken: readonly Place[]) =>
  freePlace(taken, { x: from.x + from.w + GAP * 2, y: from.y + Math.max(0, level), ...size });

export function around(places: readonly Place[]): Place | undefined {
  if (!places.length) return undefined;
  const x = Math.min(...places.map((p) => p.x)), y = Math.min(...places.map((p) => p.y));
  return { x, y, w: Math.max(...places.map((p) => p.x + p.w)) - x, h: Math.max(...places.map((p) => p.y + p.h)) - y };
}

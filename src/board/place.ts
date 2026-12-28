// Finds room for a new card. A card goes beside what it came from, level with the words it came from, and never on top of another.
import type { Card, CardKind, Place } from "./model";

/** How big a new card is taken to be until it is drawn. */
export const SIZE: Record<CardKind, { w: number; h: number }> = { reading: { w: 640, h: 500 }, note: { w: 260, h: 80 }, question: { w: 300, h: 150 }, word: { w: 190, h: 110 }, picture: { w: 480, h: 360 }, draft: { w: 560, h: 420 }, answer: { w: 320, h: 180 }, label: { w: 420, h: 60 }, sketch: { w: 200, h: 120 }, ink: { w: 1, h: 1 } };
/** About where a card lies, without drawing it. The board keeps no heights, as they follow from the text. */
export function roughly(c: Card): Place {
  const { x, y, w } = c.place, text = c.text ?? "", big = c.kind === "reading" || c.kind === "draft", wide = [...text.slice(0, 20_000)].reduce((n, l) => n + (l > "\u2e80" ? 21 : 8.4), 0);
  const h = c.kind === "picture" && c.picture ? (w * c.picture.height) / c.picture.width : text ? (wide / Math.max(80, w - (big ? 104 : 30))) * (big ? 32 : 24) + (big ? 150 : 40) : SIZE[c.kind].h;
  return { x, y, w, h: Math.max(big ? 200 : 50, Math.min(h, w * 4)) };
}

export const GAP = 28;
const meets = (a: Place, b: Place, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
export type Side = "right" | "left";
/** The nearest free place at or below `want`, in its column or in one further out. A column further out counts as `step` down. */
export function freePlace(taken: readonly Place[], want: Place, { gap = GAP, step = 240, side = "right" }: { gap?: number; step?: number; side?: Side } = {}): Place {
  let best: Place | undefined, cost = Infinity;
  for (let column = 0; column < 8 && column * step < cost; column++) {
    const at = { ...want, x: want.x + column * (want.w + gap) * (side === "right" ? 1 : -1) };
    for (let tries = 0; tries <= taken.length; tries++) {
      const hit = taken.filter((t) => meets(at, t, gap - 0.5));
      if (!hit.length) break;
      at.y = Math.max(...hit.map((t) => t.y + t.h)) + gap;
    }
    if (at.y - want.y + column * step < cost) { best = at; cost = at.y - want.y + column * step; }
  }
  return best!;
}
/** Beside a card, `level` down from its top. */
export const beside = (from: Place, level: number, size: { w: number; h: number }, taken: readonly Place[], side: Side = "right") =>
  freePlace(taken, { x: side === "right" ? from.x + from.w + GAP * 2 : from.x - GAP * 2 - size.w, y: from.y + Math.max(0, level), ...size }, { side });
/** The cards to move down when one has grown over them, and how far. */
export function pushDown(places: ReadonlyMap<string, Place>, grown: string, was: number, gap = GAP / 2): Map<string, number> {
  const moved = new Map<string, number>(), now = new Map(places), queue: [string, number][] = [[grown, was]];
  for (let n = 0; queue.length && n < 200; n++) {
    const [id, before] = queue.shift()!, a = now.get(id)!;
    for (const [other, b] of now) {
      if (other === id || b.x >= a.x + a.w || b.x + b.w <= a.x || b.y < a.y + before - 1 || b.y >= a.y + a.h + gap) continue;
      const y = a.y + a.h + gap;
      now.set(other, { ...b, y });
      moved.set(other, y);
      // What was below the moved card may now be under it.
      queue.push([other, b.h - (y - b.y)]);
    }
  }
  return moved;
}

export function around(places: readonly Place[]): Place | undefined {
  if (!places.length) return undefined;
  const x = Math.min(...places.map((p) => p.x)), y = Math.min(...places.map((p) => p.y));
  return { x, y, w: Math.max(...places.map((p) => p.x + p.w)) - x, h: Math.max(...places.map((p) => p.y + p.h)) - y };
}

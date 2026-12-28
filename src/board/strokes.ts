// Lines drawn by hand, as plain lists of x and y. Nothing here knows about the screen.
import type { Place } from "./model";

/** Leaves out points that lie on the line between their neighbours, so a stroke takes little room and still looks the same. */
export function thin(p: readonly number[], slack = 0.5): number[] {
  const last = p.length / 2 - 1, keep = new Set([0, last]), todo: [number, number][] = [[0, last]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    let far = -1, most = slack;
    for (let i = a + 1; i < b; i++) { const d = away(p[2 * i], p[2 * i + 1], p[2 * a], p[2 * a + 1], p[2 * b], p[2 * b + 1]); if (d > most) { most = d; far = i; } }
    if (far > 0) { keep.add(far); todo.push([a, far], [far, b]); }
  }
  return [...keep].sort((a, b) => a - b).flatMap((i) => [p[2 * i], p[2 * i + 1]]);
}
/** How far a point is from a piece of a line. */
export function away(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy, t = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
/** Whether a stroke passes within `reach` of a point. */
export function touches(p: readonly number[], x: number, y: number, reach: number): boolean {
  if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= reach;
  for (let i = 2; i < p.length; i += 2) if (away(x, y, p[i - 2], p[i - 1], p[i], p[i + 1]) <= reach) return true;
  return false;
}
const n = (v: number) => Math.round(v * 10) / 10;
/** A smooth line through every point, for an SVG path. */
export function pathOf(p: readonly number[]): string {
  let d = `M${n(p[0])},${n(p[1])}`;
  if (p.length === 2) return d + "h0.01";
  if (p.length === 4) return d + `L${n(p[2])},${n(p[3])}`;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x0 = p[i - 2] ?? p[i], y0 = p[i - 1] ?? p[i + 1], x1 = p[i], y1 = p[i + 1], x2 = p[i + 2], y2 = p[i + 3], x3 = p[i + 4] ?? x2, y3 = p[i + 5] ?? y2;
    d += `C${n(x1 + (x2 - x0) / 6)},${n(y1 + (y2 - y0) / 6)} ${n(x2 - (x3 - x1) / 6)},${n(y2 - (y3 - y1) / 6)} ${n(x2)},${n(y2)}`;
  }
  return d;
}
export function boxOf(p: readonly number[]): Place {
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x = Math.min(x, p[i]); r = Math.max(r, p[i]); y = Math.min(y, p[i + 1]); b = Math.max(b, p[i + 1]); }
  return { x, y, w: r - x, h: b - y };
}
/** The gap between two boxes. None when they meet. */
export const apart = (a: Place, b: Place) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));
/** What a stroke keeps: where its corner is, and its points from there, to a tenth. */
export function packed(p: readonly number[], slack?: number): { x: number; y: number; w: number; h: number; points: number[] } {
  const few = thin(p, slack), box = boxOf(few), x = n(box.x), y = n(box.y);
  return { x, y, w: Math.max(1, n(box.w)), h: n(box.h), points: few.map((v, i) => n(v - (i % 2 ? y : x))) };
}

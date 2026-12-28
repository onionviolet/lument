// The pen: ink lying on a card, and the sheet over the board that takes the pen while it is on.
import { memo, useLayoutEffect, useRef, useState, type PointerEvent as Press } from "react";
import { Check, Eraser } from "lucide-react";
import { quoteAt } from "./anchor";
import { characterAt, drawn } from "./dom";
import { pathOf } from "./strokes";
import type { Card, From, InkData, Place } from "./model";
import { inOwnText, pagesOnScreen, rangeOf, textOnScreen } from "./Threads";

export type Pen = InkData["color"] | "eraser";
export const PENS: { pen: Pen; name: string; key: string; size: number }[] = [
  { pen: "black", name: "Black pen", key: "1", size: 2.6 }, { pen: "red", name: "Red pen", key: "2", size: 2.6 }, { pen: "blue", name: "Blue pen", key: "3", size: 2.6 },
  { pen: "marker", name: "Highlighter", key: "4", size: 18 }, { pen: "eraser", name: "Eraser", key: "E", size: 0 },
];

// ---- Where ink stands ----
type Spot = readonly [x: number, y: number, size: number];
/** Where the words or the picture under a stroke stand now, measured on the card, and how tall the words or how wide the picture. */
function anchorNow(node: Element, card: Card, from: From): Spot | undefined {
  const r = node.getBoundingClientRect(), zoom = r.width / (node as HTMLElement).offsetWidth || 1;
  const picture = card.kind === "picture", b = picture ? node.querySelector("[data-card-picture]")?.getBoundingClientRect() : rangeOf(from)?.getClientRects()[0];
  return b?.width ? [(b.left - r.left) / zoom, (b.top - r.top) / zoom, (picture ? b.width : b.height) / zoom] : undefined;
}
/** What to tie a stroke to on a card: the nearest words, the picture, or just the card. */
export function tie(node: Element, card: Card, x: number, y: number): { from: From; at: InkData["at"] } {
  const plain = { from: { card: card.id }, at: [0, 0, 0] as InkData["at"] };
  if (card.kind === "picture") { const a = anchorNow(node, card, plain.from); return a ? { ...plain, at: [...a] } : plain; }
  const el = pagesOnScreen(card.id) ?? textOnScreen(card.id);
  if (!el) return plain;
  const d = drawn(el);
  for (const dy of [0, -10, 10, -22, 22, -40, 40]) for (const dx of [0, -14, 14, -40, 40, -100, 100, -240, 240]) {
    const c = characterAt(x + dx, y + dy), piece = c && d.pieces.find((p) => p.node === c.node);
    if (!piece) continue;
    let i = piece.start + c!.offset;
    while (/[^\S\n]/.test(d.text[i] ?? "")) i++;
    const line = d.text.indexOf("\n", i), end = Math.min(i + 8, line < 0 ? d.text.length : line);
    if (end <= i) continue;
    const from = { card: card.id, ...inOwnText(card.id, quoteAt(d.text, i, end)) }, a = anchorNow(node, card, from);
    if (a) return { from, at: [...a] };
  }
  return plain;
}

const lines = new WeakMap<InkData, string>();
const lineOf = (ink: InkData) => { let d = lines.get(ink); if (!d) lines.set(ink, (d = pathOf(ink.points))); return d; };
/** The ink on one card. It is measured again when the card changes size, so a line under a word stays under that word however the text wraps. */
export const InkLayer = memo(function InkLayer({ card, strokes, off }: { card: Card; strokes: Card[]; off?: { x: number; y: number } }) {
  const svg = useRef<SVGSVGElement>(null), [spots, setSpots] = useState<ReadonlyMap<string, Spot>>(new Map());
  useLayoutEffect(() => {
    if (card.kind === "sketch") return;
    const node = svg.current!.closest(".react-flow__node")!;
    const measure = () => {
      const seen = new Map<string, Spot | undefined>();
      setSpots((old) => {
        const next = new Map(strokes.map((s): [string, Spot] => {
          const [ax, ay, size] = s.ink!.at, f = s.from![0], key = JSON.stringify([f.quote, f.before, f.after]);
          if (!seen.has(key)) seen.set(key, size ? anchorNow(node, card, f) : undefined);
          // Words that were rewritten can't be found. Their ink stays where it was drawn.
          const a = seen.get(key) ?? [ax, ay, size], k = size ? a[2] / size : 1;
          return [s.id, [a[0] + (s.place.x - ax) * k, a[1] + (s.place.y - ay) * k, k]];
        }));
        return old.size === next.size && [...next].every(([id, b]) => { const a = old.get(id); return a && Math.abs(a[0] - b[0]) < 0.3 && Math.abs(a[1] - b[1]) < 0.3 && Math.abs(a[2] - b[2]) < 0.002; }) ? old : next;
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  }, [card, strokes]);
  return <svg ref={svg} className="bd-ink" aria-hidden width="1" height="1" style={off && { left: -off.x, top: -off.y }}>
    {strokes.map((s) => { const [x, y, k] = spots.get(s.id) ?? [s.place.x, s.place.y, 1], shape = { d: lineOf(s.ink!), transform: `translate(${x} ${y}) scale(${k})` };
      return <g key={s.id}>{card.kind === "sketch" && <path className="bd-ink-grab" {...shape} strokeWidth={s.ink!.size + 14} />}<path data-ink={s.id} data-color={s.ink!.color} {...shape} strokeWidth={s.ink!.size} /></g>; })}
  </svg>;
});
/** The room a sketch takes, measured from its place. */
export function roomOf(strokes: readonly Card[]): Place {
  const pad = 10, x = Math.min(...strokes.map((s) => s.place.x)) - pad, y = Math.min(...strokes.map((s) => s.place.y)) - pad;
  return { x, y, w: Math.max(...strokes.map((s) => s.place.x + s.place.w)) + pad - x, h: Math.max(...strokes.map((s) => s.place.y + s.place.h)) + pad - y };
}

// ---- Drawing ----
export interface Sheet { draw(line: number[], began: number): void; rub(from: [number, number], to: [number, number], key: string): void; move(from: [number, number], to: [number, number], times: number): void }
/** Takes the mouse, a finger or a stylus. Two fingers move the board. Once a stylus has been used, one finger does too, so a resting hand draws nothing. */
export function PenSheet({ pen, zoom, sheet }: { pen: Pen; zoom: number; sheet: Sheet }) {
  const line = useRef<SVGPathElement>(null), down = useRef(new Map<number, [number, number]>()), stylus = useRef(false);
  const now = useRef<{ id: number; points: number[]; began: number } | null>(null);
  const clear = () => { now.current = null; line.current?.setAttribute("d", ""); };
  const middle = () => { const all = [...down.current.values()], a = all[0], b = all[1] ?? a; return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number], gap: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
  const start = (e: Press<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
    if (e.pointerType === "pen") stylus.current = true;
    if (e.pointerType === "touch") { down.current.set(e.pointerId, [e.clientX, e.clientY]); if (down.current.size > 1 || stylus.current) return clear(); }
    now.current = { id: e.pointerId, points: [e.clientX, e.clientY], began: Date.now() };
    if (pen === "eraser") sheet.rub([e.clientX, e.clientY], [e.clientX, e.clientY], String(now.current.began)); else line.current!.setAttribute("d", pathOf(now.current.points));
  };
  const go = (e: Press<SVGSVGElement>) => {
    if (e.pointerType === "touch" && down.current.has(e.pointerId) && (down.current.size > 1 || stylus.current)) {
      const was = middle(); down.current.set(e.pointerId, [e.clientX, e.clientY]); const is = middle();
      return sheet.move(was.at, is.at, was.gap > 20 ? is.gap / was.gap : 1);
    }
    if (e.pointerType === "touch") down.current.set(e.pointerId, [e.clientX, e.clientY]);
    const s = now.current;
    if (s?.id !== e.pointerId) return;
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const p of all.length ? all : [e.nativeEvent]) {
      const x = p.clientX, y = p.clientY, n = s.points.length;
      if (Math.hypot(x - s.points[n - 2], y - s.points[n - 1]) < 1) continue;
      if (pen === "eraser") sheet.rub([s.points[n - 2], s.points[n - 1]], [x, y], String(s.began));
      s.points.push(x, y);
    }
    if (pen !== "eraser") line.current!.setAttribute("d", pathOf(s.points));
  };
  const end = (e: Press<SVGSVGElement>) => {
    down.current.delete(e.pointerId);
    const s = now.current;
    if (s?.id !== e.pointerId) return;
    clear();
    if (e.type === "pointerup" && pen !== "eraser") sheet.draw(s.points, s.began);
  };
  return <svg className="bd-pen-sheet" data-pen={pen} aria-hidden onPointerDown={start} onPointerMove={go} onPointerUp={end} onPointerCancel={end}>
    <path ref={line} data-color={pen} strokeWidth={PENS.find((p) => p.pen === pen)!.size * zoom} />
  </svg>;
}
export function PenBar({ pen, pick, done }: { pen: Pen; pick: (pen: Pen) => void; done: () => void }) {
  return <div className="bd-bar" data-at="bottom" role="toolbar" aria-label="Pen">
    {PENS.map((p) => <button key={p.pen} className="bd-icon bd-pen" aria-label={p.name} data-keys={p.key} aria-pressed={pen === p.pen} onClick={() => pick(p.pen)}>{p.pen === "eraser" ? <Eraser size={18} aria-hidden /> : <i data-color={p.pen} aria-hidden />}</button>)}
    <button className="bd-go" data-keys="Esc" onClick={done}><Check size={15} aria-hidden /> Done</button>
  </div>;
}

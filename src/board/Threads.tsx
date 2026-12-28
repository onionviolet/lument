// Lines from a card to the exact words it came from, and the coloured marks on those words.
import { useLayoutEffect, useMemo, useState } from "react";
import { useReactFlow, useStore, ViewportPortal, type Node } from "@xyflow/react";
import { findLike, findQuote, quoteAt, type Quote } from "./anchor";
import type { Point } from "./context";
import { coveredBy, drawn, mark, rangeAt } from "./dom";
import type { By, Card, From, Place } from "./model";

export const textOnScreen = (id: string) => document.querySelector<HTMLElement>(`[data-card-text="${CSS.escape(id)}"]`);
/** The printed pages of a reading, while it shows them. */
export const pagesOnScreen = (id: string) => document.querySelector<HTMLElement>(`[data-card-pages="${CSS.escape(id)}"]`);
export function rangeOf(from: Point | From): Range | undefined {
  const pages = from.quote ? pagesOnScreen(from.card) : null, el = pages ?? (from.quote ? textOnScreen(from.card) : null);
  if (!el) return undefined;
  const d = drawn(el), q = { quote: from.quote!, before: from.before, after: from.after }, at = (pages ? undefined : findQuote(d.text, q)) ?? findLike(d.text, q);
  return at && rangeAt(d, at.start, at.end);
}
/** Words picked on a printed page, as the card's own text has them, so they are found again in either view. */
export function inOwnText(id: string, q: Quote): Quote {
  const el = pagesOnScreen(id) && textOnScreen(id), text = el ? drawn(el).text : "", at = el ? findLike(text, q) : undefined;
  return at ? quoteAt(text, at.start, at.end) : q;
}
/** The card and the words in it that a selection covers. */
export function wordsPicked(range: Range): ({ card: string } & Quote) | undefined {
  const near = (n: globalThis.Node) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>("[data-card-text], [data-card-pages]"), el = near(range.startContainer) ?? near(range.endContainer);
  const d = el && drawn(el), at = d && coveredBy(d, range), card = el?.dataset.cardText ?? el?.dataset.cardPages;
  return card && at ? { card, ...inOwnText(card, quoteAt(d.text, at.start, at.end)) } : undefined;
}
export interface Thread { id: string; from: From[]; by: By; proposed: boolean; word: boolean }
interface Level { top: number; height: number }
const NAMES = ["bd-you", "bd-ai", "bd-word", "bd-lit", "bd-point", "bd-hide"];

export function Threads({ threads, nodes, lit, points, hide, texts }: { threads: Thread[]; nodes: Node[]; lit: ReadonlySet<string>; points: Point[]; hide?: From; texts: string }) {
  const { getZoom } = useReactFlow(), [levels, setLevels] = useState<ReadonlyMap<string, Level>>(new Map());
  // Sizes change when text wraps anew, so the marked words may sit elsewhere in the card.
  const sizes = useStore((s) => nodes.map((n) => { const m = s.nodeLookup.get(n.id)?.measured; return `${m?.width ?? 0}x${m?.height ?? 0}`; }).join());
  const places = new Map<string, Place>(nodes.map((n) => [n.id, { x: n.position.x, y: n.position.y, w: n.measured?.width ?? (n.width as number) ?? 200, h: n.measured?.height ?? 80 }]));
  useLayoutEffect(() => {
    const zoom = getZoom(), found = new Map<string, Level>(), groups: Record<string, Range[]> = Object.fromEntries(NAMES.map((n) => [n, []]));
    for (const t of threads) t.from.forEach((f, i) => {
      const range = rangeOf(f), box = range?.getClientRects()[0], card = range && textOnScreen(f.card)?.closest(".react-flow__node")?.getBoundingClientRect();
      if (!range || !box || !card) return;
      found.set(`${t.id} ${i}`, { top: (box.top - card.top) / zoom, height: box.height / zoom });
      groups[t.word ? "bd-word" : t.by === "you" ? "bd-you" : "bd-ai"].push(range);
      if (lit.has(t.id)) groups["bd-lit"].push(range.cloneRange());
    });
    for (const p of points) { const range = rangeOf(p); if (range) groups["bd-point"].push(range); }
    const hidden = hide && rangeOf(hide);
    if (hidden) groups["bd-hide"].push(hidden);
    for (const name of NAMES) mark(name, groups[name]);
    setLevels((old) => (old.size === found.size && [...found].every(([k, v]) => { const o = old.get(k); return o && Math.abs(o.top - v.top) < 0.5; }) ? old : found));
  }, [threads, sizes, lit, points, hide, texts]);
  useLayoutEffect(() => () => { for (const name of NAMES) mark(name, []); }, []);
  const lines = useMemo(() => threads.flatMap((t) => t.from.flatMap((f, i) => {
    const a = places.get(f.card), b = places.get(t.id);
    if (!a || !b) return [];
    const level = levels.get(`${t.id} ${i}`), y1 = a.y + (level ? level.top + level.height / 2 : Math.min(28, a.h / 2)), y2 = b.y + Math.min(24, b.h / 2);
    const right = b.x >= a.x + a.w - 4, left = b.x + b.w <= a.x + 4;
    let d: string, dot: [number, number];
    if (right || left) {
      const x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w, bend = Math.max(18, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
      d = `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`; dot = [x1, y1];
    } else {
      const down = b.y >= a.y, x1 = Math.max(a.x + 16, Math.min(a.x + a.w - 16, b.x + b.w / 2)), x2 = b.x + b.w / 2, s = down ? a.y + a.h : a.y, e = down ? b.y : b.y + b.h, bend = (e - s) / 2;
      d = `M${x1},${s} C${x1},${s + bend} ${x2},${e - bend} ${x2},${e}`; dot = [x1, s];
    }
    return [{ key: `${t.id} ${i}`, id: t.id, d, dot, by: t.by, proposed: t.proposed, quote: !!f.quote }];
  })), [threads, levels, [...places].map(([k, p]) => `${k}${p.x},${p.y},${p.w},${p.h}`).join()]);
  return <ViewportPortal><svg className="bd-threads" aria-hidden width="1" height="1">
    {lines.map((l) => <g key={l.key} data-by={l.by} data-proposed={l.proposed || undefined} data-lit={lit.has(l.id) || undefined}><path d={l.d} />{l.quote && <circle cx={l.dot[0]} cy={l.dot[1]} r="3.5" />}</g>)}
  </svg></ViewportPortal>;
}

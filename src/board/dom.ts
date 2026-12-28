// Text as it is drawn on a card, and the ways to point into it: a selection, the character under the pointer, coloured marks.
import type { MouseEvent } from "react";
// A click in text points into it. Only a card's edge and its name pick up the card. Links still get their click.
export const inText = (e: MouseEvent) => { if (!(e.target as Element).closest("a")) e.stopPropagation(); };
const SKIP = ".katex-mathml, button, input, textarea, svg, [data-not-text]";
const BLOCKS = new Set(["P", "DIV", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "TR", "PRE", "TABLE", "HR", "SECTION"]);
export interface Drawn { text: string; pieces: { node: Text; start: number }[] }

export function drawn(root: Element, skip = SKIP): Drawn {
  let text = "";
  const pieces: Drawn["pieces"] = [];
  const line = () => { if (text && !text.endsWith("\n")) text += "\n"; };
  (function visit(el: Node) {
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) { pieces.push({ node: child as Text, start: text.length }); text += (child as Text).data; continue; }
      if (child.nodeType !== Node.ELEMENT_NODE || (child as Element).matches(skip)) continue;
      const tag = (child as Element).tagName;
      if (tag === "BR") { line(); continue; }
      if (tag === "TD" || tag === "TH") { if (text && !/\s$/.test(text)) text += "\t"; visit(child); continue; }
      if (BLOCKS.has(tag)) { line(); visit(child); line(); } else visit(child);
    }
  })(root);
  return { text, pieces };
}
export function rangeAt({ pieces }: Drawn, start: number, end: number): Range | undefined {
  const inside = pieces.filter((p) => p.start < end && p.start + p.node.length > start);
  if (!inside.length) return undefined;
  const range = document.createRange(), first = inside[0], last = inside[inside.length - 1];
  range.setStart(first.node, Math.max(0, start - first.start));
  range.setEnd(last.node, Math.min(last.node.length, end - last.start));
  return range;
}
/** Which part of the drawn text a selection covers, without the space at its ends. */
export function coveredBy({ text, pieces }: Drawn, range: Range): { start: number; end: number } | undefined {
  let start = -1, end = -1;
  for (const { node, start: at } of pieces) {
    if (!range.intersectsNode(node)) continue;
    const a = node === range.startContainer ? range.startOffset : 0, b = node === range.endContainer ? range.endOffset : node.length;
    if (b <= a) continue;
    if (start < 0) start = at + a;
    end = at + b;
  }
  while (start >= 0 && start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return start >= 0 && end > start ? { start, end } : undefined;
}
/** The character under a point on the screen. WebKit and Chromium name this differently, and both answer with the nearest gap. */
export function characterAt(x: number, y: number): { node: Text; offset: number } | undefined {
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const p = d.caretPositionFromPoint?.(x, y), r = p ? undefined : d.caretRangeFromPoint?.(x, y);
  const node = p?.offsetNode ?? r?.startContainer, gap = p?.offset ?? r?.startOffset ?? 0;
  if (!node || node.nodeType !== Node.TEXT_NODE) return undefined;
  const range = document.createRange();
  for (const offset of [gap, gap - 1]) {
    if (offset < 0 || offset >= (node as Text).length) continue;
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    for (const box of range.getClientRects()) if (x >= box.left - 0.5 && x <= box.right + 0.5 && y >= box.top - 1 && y <= box.bottom + 1) return { node: node as Text, offset };
  }
  return undefined;
}

// Coloured marks over text without touching it (the CSS Custom Highlight API). Without support the threads still show the place.
type Marks = { set(name: string, value: unknown): void; delete(name: string): void };
const registry = (): Marks | undefined => (globalThis.CSS as unknown as { highlights?: Marks } | undefined)?.highlights;
export function mark(name: string, ranges: Range[]) {
  const marks = registry(), Kind = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!marks || !Kind) return;
  if (ranges.length) marks.set(name, new Kind(...ranges)); else marks.delete(name);
}

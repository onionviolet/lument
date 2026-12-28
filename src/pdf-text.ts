// Turns the printed lines of a PDF into text that reads like text. `pdf-layout` says which lines stand together. Here the
// lines of a paragraph are joined, once, when the file comes in, so what is shown, quoted, searched and saved is one text.
import { edges, headsOf, linesOf, printedNumber } from "./page-edges";
import type { DocumentExtraction, SourceRevision } from "./model";
import { asCharacters } from "./radicals";

/** Marks page text whose paragraphs are whole. Older imports keep their printed lines, as quotes point into them. */
export const JOINED = "+joined";
type Page = { number: number; text: string };

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;
// Words that often stand before a hyphen of their own, as in "well-known": "read- / only" is two words, "care- / fully" is one.
const solid = /^(?:with|how|when|where|there|then|any|some|every|under|over|out|after|for|fore|may|can|not|news|hand|house|work|land|water|rail|foot|sun|air|book|back|down|time|day|night|the|her|him|them|your|our|one|per|pro|con|sea|man|men|port|car|part|import|so|all|end|age|form|act|but|pass|set|mis|dis|sub)$/i;
/** The words a text uses, without the halves of words broken at the end of a line. */
export const wordsOf = (text: string): ReadonlySet<string> =>
  new Set(text.toLowerCase().replace(/\p{L}+[-\u00ad\u2010]\n\s*\p{L}+/gu, " ").replace(/\u2010/g, "-").match(/\p{L}+(?:-\p{L}+)*/gu) ?? []);

/** Two lines of one paragraph as one, with a word broken between them closed up again. */
function joined(above: string, below: string, words: ReadonlySet<string>): string {
  const top = above.trimEnd(), next = below.trimStart(), broken = /(\p{L}+)[-\u00ad\u2010]$/u.exec(top.slice(-60)), head = /^\p{Ll}+/u.exec(next)?.[0];
  if (broken && head) {
    const stem = broken[1], one = (stem + head).toLowerCase(), known = words.has(one);
    const two = !known && (words.has(`${stem}-${head}`.toLowerCase()) || (stem.length > 2 && head.length > 2 && words.has(stem.toLowerCase()) && words.has(head) && !solid.test(stem)));
    return (known || (!two && stem.length > 1 && head.length > 1) ? top.slice(0, -1) : top) + next;
  }
  // Chinese and Japanese run on from line to line without a space.
  const tight = /\p{L}[-\u2010–]$/u.test(top) || (cjk.test(top.at(-1) ?? "") && cjk.test(next[0] ?? ""));
  return top + (tight ? "" : " ") + next;
}
/** The text of each page with its paragraphs whole. The rows of a table keep a line each. */
export function joinPages(printed: readonly string[]): string[] {
  const laid = printed.map(asCharacters), words = wordsOf(laid.join("\n\n"));
  return laid.map((page) => page.split(/\n{2,}/).map((group) => {
    const lines = group.split("\n").filter((l) => l.trim());
    return group.includes("\t") ? lines.join("\n") : lines.map((l) => l.trim().replace(/ {2,}/g, " ")).reduce((all, l) => (all ? joined(all, l, words) : l), "");
  }).filter(Boolean).join("\n\n"));
}

const note = /^(?:\d{1,3}(?![.\d),%–—-])|[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[*∗†‡§])\s*\S/;
const ends = /[.!?。！？…:：;；][”"’'」』)\]]*[\d⁰¹²³⁴-⁹]*\s*$/;
const isHeading = (text: string) => /\p{L}/u.test(text) && !/[\t\n]/.test(text) && text.length <= (cjk.test(text) ? 30 : 110) && /^[\p{Lu}\p{Lo}\d“"「《]/u.test(text) && !/[.,;:!。，；：！”"]$/.test(text) && !(note.test(text) && !/^\d+\s+\p{Lu}/u.test(text));
/** Keeps signs from being read as Markdown, so the words show as printed. */
const literal = (text: string) => text.replace(/[\\`*_[\]<$~]/g, "\\$&").replace(/^(\s*)([#>+-])(?=\s|#|$)/, "$1\\$2").replace(/^(\s*\d+)([.)])(?=\s)/, "$1\\$2");

/** A whole PDF as one text to read: without the lines repeated on every page, and with sentences that run over a page joined. */
export function readingText(pages: readonly Page[]): string {
  const lines = pages.map((p) => linesOf(p.text)), heads = headsOf(lines), words = wordsOf(pages.map((p) => p.text).join("\n\n"));
  const out: { text: string; kind: "text" | "heading" | "note" | "rows" }[] = [];
  let open: (typeof out)[number] | undefined;
  pages.forEach((page, n) => {
    const sides = edges(lines[n]);
    // The first page may say its title where later pages repeat it. There only the page number goes.
    const kept = lines[n].map((l) => (sides.has(l) && heads.isHead(l, sides.get(l)!, n) && (n > 0 || (printedNumber(l) && !/\p{L}{3}/u.test(l.text))) ? "" : l.text)).join("\n");
    const groups = kept.split(/\n{2,}/).map((g) => g.replace(/^\n+|\n+$/g, "")).filter((g) => g.trim());
    let foot = groups.length;
    while (foot > 1 && note.test(groups[foot - 1]) && !groups[foot - 1].includes("\t")) foot--;
    let first = true;
    groups.forEach((text, i) => {
      const kind = i >= foot ? "note" : text.includes("\t") ? "rows" : isHeading(text) ? "heading" : "text";
      const runsOn = first && open && kind !== "rows" && !ends.test(open.text) && (/^\p{Ll}/u.test(text) || (cjk.test(text[0]) && cjk.test(open.text.at(-1)!) && open.text.length > 40));
      if (kind !== "note") first = false;
      // What goes on over the page was no heading, however short it looked.
      if (runsOn && kind !== "note") { open!.text = joined(open!.text, text, words); open!.kind = "text"; return; }
      out.push({ text, kind });
      if (kind !== "note") open = kind === "rows" ? undefined : out[out.length - 1];
    });
  });
  return out.map(({ text, kind }, i) => kind === "heading" ? `${i ? "##" : "#"} ${literal(text)}` : kind === "rows" ? text.split("\n").map((r) => literal(r).replace(/\t+/g, "\u2003")).join("  \n") : literal(text)).join("\n\n");
}
/** What a saved source reads like on a board. */
export const readingOf = (r: Pick<SourceRevision, "text"> & { extraction?: DocumentExtraction }) =>
  r.extraction?.pages && r.extraction.version.includes(JOINED) ? readingText(r.extraction.pages) : r.text;

// Names that programs write into a file by themselves.
const junk = /^(?:about:blank|untitled.*|(?:new )?document ?\d*|microsoft (?:word|powerpoint) - .*|powerpoint presentation|slide \d+|.*\.(?:docx?|indd|qxd|tex|dvi|pdf|pptx?|rtf|html?|p65|fm)|https?:.*|[\d\p{P}\p{S}\s]+|pii:.*|doi:.*|[\x21-\x7e]{1,3})$/iu;
/** The name a PDF gives itself, when it is one. */
export const ownTitle = (title: unknown) => (typeof title === "string" && !junk.test(title.trim()) ? title.trim().replace(/\s+/g, " ") : "");

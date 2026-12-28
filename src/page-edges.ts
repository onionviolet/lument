// The head and foot of each page: which printed lines belong to the paper and not to its text. The reader and the quote
// matcher both ask here, so a sentence that runs over a page is seen the same way by both.
type Page = { number: number; text: string };
export type Line = { at: number; text: string };

export const letters = /\p{L}/u;
export const squash = (line: string) => line.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
export function linesOf(text: string): Line[] {
  const lines: Line[] = [];
  let at = 0;
  for (const text_ of text.split("\n")) { lines.push({ at, text: text_ }); at += text_.length + 1; }
  return lines;
}

/** A page number by itself, or with only its own label. "5%", "$5" and "−5" are figures of the author's. */
const folio = /^\s*(?:[–—-]\s*\d+\s*[–—-]|[([|]?\s*(?:page|p\.)?\s*\d+(?:\s*(?:of|\/)\s*\d+)?\s*[)\]|.]?)\s*$/i;
/** A head and its page number can share a line or not. A line of figures alone is a table's. */
const rawParts = (line: Line) => letters.test(line.text) ? line.text.split("\t") : [line.text];
/** The two lines at the head and foot of a page, each with its place. A title under the head is not the head, though the next page's head may repeat it. */
export function edges(lines: Line[]): Map<Line, string> {
  const full = lines.filter(l => l.text.trim());
  const at = new Map<Line, string>();
  for (const [i, side] of [[0, "a"], [full.length - 1, "z"], [1, "b"], [full.length - 2, "y"]] as const) if (full[i] && !at.has(full[i])) at.set(full[i], side);
  return at;
}

type Seen = { page: number; numbers: string[] };
/** Running headers and footers: the same line, page numbers aside, at the very edge of several pages. Left and right pages often differ. Gives the pages each stands on. */
function furniture(pages: Line[][]) {
  const seen = new Map<string, Seen[]>();
  pages.forEach((page, n) => { for (const [line, side] of edges(page)) for (const raw of rawParts(line)) {
    const part = side + squash(raw), at = seen.get(part) ?? [];
    if (!letters.test(raw) && !folio.test(raw)) continue; // A row of figures is data.
    if (at.at(-1)?.page !== n) seen.set(part, [...at, { page: n, numbers: raw.match(/\d+/g) ?? [] }]);
  } });
  const least = pages.length < 6 ? 2 : 3, out = new Map<string, Set<number>>();
  for (const [part, at] of seen) {
    const line = part.slice(1);
    // "Table 3" at the top of three pages is three tables.
    if (/^(?:table|figure|fig\.?|chapter|part|section|appendix)(?:\s+#)?[.:]?$/i.test(line)) continue;
    // A head runs on, page after page or on every other one. "CHAPTER" tops many pages, but never neighbors.
    // Only its page number changes, unlike "Version 9.24 (2018)" at the top of one page of a list and the next. A figure alone has to count the pages.
    const follows = (a: Seen, b: Seen) => b.page - a.page <= 2 && (letters.test(line) ? b.numbers.filter((n, k) => n !== a.numbers[k]).length <= 1 : Number(b.numbers[0]) - Number(a.numbers[0]) === b.page - a.page);
    const runs: Seen[][] = [];
    for (const x of at) { const last = runs.at(-1); if (last && follows(last.at(-1)!, x)) last.push(x); else runs.push([x]); }
    const long = runs.filter(r => r.length >= least);
    if (long.length) out.set(part, new Set((letters.test(line) ? at : long.flat()).map(x => x.page)));
  }
  return out;
}

/** Whether the words of a line at the edge of page `n` are its head or foot. */
export type Heads = { isHead(line: Line, side: string, n: number): boolean; any: boolean };
export function headsOf(pages: Line[][]): Heads {
  const found = pages.length > 1 ? furniture(pages) : new Map<string, Set<number>>();
  return { any: found.size > 0, isHead: (line, side, n) => rawParts(line).every(p => found.get(side + squash(p))?.has(n)) };
}
/** What a head says besides its page number, where the number can be nothing else: by itself, or "3 / 40" beside the title. */
export const headWords = (l: Line) => rawParts(l).filter(t => !folio.test(t)).join(" ").replace(/^\s*\d+\s*\/\s*\d+\s+|\s+\d+\s*\/\s*\d+\s*$/g, "").replace(/\s+/g, " ").trim();
/** The number printed on the paper. */
export const printedNumber = (l: Line) => rawParts(l).filter(t => folio.test(t)).map(t => /\d+/.exec(t)![0])[0];

const bodies = new WeakMap<Page[], { from: number; to: number }[]>();
/** Where the text of each page starts and ends once its head and foot are set aside. */
export function bodiesOf(pages: Page[]) {
  const known = bodies.get(pages);
  if (known) return known;
  const lines = pages.map(p => linesOf(p.text)), heads = headsOf(lines);
  const made = pages.map((p, n) => {
    const full = lines[n].filter(l => l.text.trim()), sides = edges(lines[n]);
    let a = 0, z = full.length;
    while (a < z && sides.has(full[a]) && heads.isHead(full[a], sides.get(full[a])!, n)) a++;
    while (z > a && sides.has(full[z - 1]) && heads.isHead(full[z - 1], sides.get(full[z - 1])!, n)) z--;
    return a < z ? { from: full[a].at + full[a].text.search(/\S/), to: full[z - 1].at + full[z - 1].text.trimEnd().length } : { from: p.text.length, to: p.text.length };
  });
  bodies.set(pages, made);
  return made;
}

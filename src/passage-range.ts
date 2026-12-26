// Finds a quoted passage in a drawn source when it crosses bold words, links or paragraphs. The quote holds the source's
// own Markdown and the page doesn't, so only letters and digits are compared. No match, or more than one, finds nothing.

export type Place = { piece: number; offset: number };
const letter = /[\p{L}\p{N}]/u;
/** Letters of scripts that put spaces between words. Chinese and Japanese don't. */
const spaced = /(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}]/u;
/** The words of a quote as the page draws them: no picture, link address or list number. */
const drawn = (quote: string) => quote
  .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
  .replace(/\]\([^)]*\)/g, "] ")
  .replace(/^\s*\d+[.)]\s/gm, "");

/** Where the quote starts and ends in the page's pieces of text, when there is exactly one such place. The Chinese reading aid shows the text as written, Markdown included. */
export function onlyPlace(quote: string, pieces: string[], asWritten = false): { start: Place; end: Place } | undefined {
  const wanted = [...(asWritten ? quote : drawn(quote))].filter((c) => letter.test(c)).join("");
  if (wanted.length < 8) return undefined;
  let page = "";
  const places: Place[] = [];
  pieces.forEach((text, piece) => {
    let offset = 0;
    for (const c of text) {
      if (letter.test(c)) for (let i = 0; i < c.length; i++) places.push({ piece, offset: offset + i });
      if (letter.test(c)) page += c;
      offset += c.length;
    }
  });
  const from = page.indexOf(wanted);
  if (from < 0 || page.indexOf(wanted, from + 1) >= 0) return undefined;
  const start = places[from], last = places[from + wanted.length - 1], end = { piece: last.piece, offset: last.offset + 1 };
  // A match that begins or ends inside a longer word is some other text, even when formatting splits the word.
  const before = pieces.slice(0, start.piece).join("") + pieces[start.piece].slice(0, start.offset);
  const after = pieces[end.piece].slice(end.offset) + pieces.slice(end.piece + 1).join("");
  if (spaced.test([...before].at(-1) ?? "") || spaced.test(String.fromCodePoint(after.codePointAt(0) ?? 32))) return undefined;
  // Keep the full stop or closing quote mark that belongs to the passage. It can sit just outside bold words that end it.
  const signs = /[^\p{L}\p{N}\s]*$/u.exec(quote.trim())![0], tail = asWritten ? signs : signs.replace(/[*_`~]/g, "");
  if (tail && after.startsWith(tail)) {
    let left = tail.length;
    while (left > pieces[end.piece].length - end.offset) {
      left -= pieces[end.piece].length - end.offset;
      end.piece++;
      end.offset = 0;
    }
    end.offset += left;
  }
  return { start, end };
}

export function passageRange(root: HTMLElement, quote: string, asWritten = false): Range | undefined {
  // A line break ends a word. So does each piece of an original PDF page, as it does in the text Lumen took from it.
  const ends = (node: Node) => node.nodeName === "BR" || (node instanceof Element && node.matches(".textLayer span"));
  const nodes: Node[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (ends(node) || (node.nodeType === Node.TEXT_NODE && !node.parentElement?.closest("[role=tooltip], .katex"))) nodes.push(node);
  }
  const found = onlyPlace(quote, nodes.map((node) => node.nodeType === Node.TEXT_NODE ? (node as Text).data : "\n"), asWritten);
  if (!found) return undefined;
  const range = document.createRange();
  range.setStart(nodes[found.start.piece], found.start.offset);
  range.setEnd(nodes[found.end.piece], found.end.offset);
  return range;
}

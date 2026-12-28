// Points at exact words inside a card and finds them again. The words are kept with a little of what stands on each
// side, so the right one of two equal phrases is found, and a card still finds its sentence after the text around it changes.
export interface Quote { quote: string; before?: string; after?: string }
const SIDE = 32;

export function quoteAt(text: string, start: number, end: number): Quote {
  return { quote: text.slice(start, end), before: text.slice(Math.max(0, start - SIDE), start), after: text.slice(end, end + SIDE) };
}
const shared = (a: string, b: string, fromEnd: boolean) => {
  let n = 0;
  while (n < a.length && n < b.length && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n++;
  return n;
};
/** Where the quoted words are now, or nothing when they are gone. Of several, the one whose surroundings fit best. */
export function findQuote(text: string, { quote, before = "", after = "" }: Quote): { start: number; end: number } | undefined {
  if (!quote) return undefined;
  let best = -1, score = -1;
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    const fit = shared(text.slice(Math.max(0, i - SIDE), i), before, true) + shared(text.slice(i + quote.length, i + quote.length + SIDE), after, false);
    if (fit > score) { best = i; score = fit; }
  }
  return best < 0 ? undefined : { start: best, end: best + quote.length };
}

const letter = /[\p{L}\p{N}]/u;
/** Letters and digits only, each with its place in the text, so spacing, quote marks and Markdown signs don't matter. */
function letters(text: string) {
  let kept = "";
  const at: number[] = [];
  for (let i = 0; i < text.length;) {
    const c = String.fromCodePoint(text.codePointAt(i)!);
    if (letter.test(c)) { const low = c.toLowerCase().length === c.length ? c.toLowerCase() : c; for (let k = 0; k < c.length; k++) at.push(i + k); kept += low; }
    i += c.length;
  }
  return { kept, at };
}
/** Finds words that may be spaced or punctuated differently, such as a sentence an AI quoted. Only one possible place counts. */
export function findLoosely(text: string, quote: string): { start: number; end: number } | undefined {
  const exact = text.indexOf(quote);
  if (quote.trim() && exact >= 0 && text.indexOf(quote, exact + 1) < 0) return { start: exact, end: exact + quote.length };
  const page = letters(text), want = letters(quote).kept;
  if (want.length < 2) return undefined;
  const i = page.kept.indexOf(want);
  if (i < 0 || page.kept.indexOf(want, i + 1) >= 0) return undefined;
  let end = page.at[i + want.length - 1] + 1;
  if ((text.charCodeAt(end - 1) & 0xfc00) === 0xd800) end++;
  // The full stop that closes a sentence belongs to it.
  if (/[.。!！?？”"’』」]$/.test(quote.trim())) while (/[.。!！?？”"’』」]/.test(text[end] ?? "")) end++;
  return { start: page.at[i], end };
}

const STOP = /[。！？!?；;\n]|\.(?=\s|$)/;
/** The sentence around a place in the text, without the space at its ends. */
export function sentenceAt(text: string, at: number): { start: number; end: number } {
  let start = at, end = at;
  while (start > 0 && !STOP.test(text.slice(start - 1, start + 1).slice(0, text[start - 1] === "." ? 2 : 1))) start--;
  while (end < text.length && !STOP.test(text.slice(end, end + 2).slice(0, text[end] === "." ? 2 : 1))) end++;
  if (end < text.length && text[end] !== "\n") end++;
  while (/["”’』」]/.test(text[end] ?? "")) end++;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end };
}

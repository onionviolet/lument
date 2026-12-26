// What may differ between a typed answer and the accepted one without changing what was said.
// Used by quizzes, guides and cards. Exact output (code) never goes through here.

let old = false;
/** Marks the way Lumen did before December 23, 2026. Only for checking a mark that was saved then. */
export function markedBefore<T>(mark: () => T): T {
  old = true;
  try { return mark(); } finally { old = false; }
}

/** Curly quotes, long minus signs and the two forms of micro, as a plain keyboard types them. */
export const plainMarks = (s: string) => old ? s
  : s.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2212\u2010\u2011\u2013\uFF0D]/g, "-").replace(/\u00B5/g, "\u03BC");

// Units whose capitals make them another unit: millimolar and millimetre, megawatt and milliwatt. Left out are the ones people
// write in capitals and mean the same by: "5 ML", "5 MG", "24 H", "30 S", "64 kb".
const UNITS = new Set([["m", "fpnμmcdkM"], ["M", "fpnμmc"], ["g", "npμmkM"], ["s", "fpnμm"], ["L", "fpnμmcd"], ["l", "fpnμmcd"], ["W", "nμmkMG"], ["V", "nμmkM"], ["A", "npμmkM"], ["J", "μmkMG"], ["N", "μmkM"], ["Pa", "mkMG"], ["Hz", "mkMG"], ["eV", "mkMG"], ["Ω", "mkMG"]]
  .flatMap(([base, prefixes]) => [base, ...[...prefixes].map((p) => p + base)]).concat("nS", "μS", "mS", "Nm", "KB", "kB", "MB", "GB", "TB", "Kb", "Mb", "Gb", "Tb"));
/** A unit as it is written, or in small letters when it is no unit as written. Nothing when it is neither. */
const unitOf = (t: string) => { const u = UNITS.has(t) ? t : UNITS.has(t.toLowerCase()) ? t.toLowerCase() : undefined; return u?.replace(/l$/, "L").replace(/^K(?=[Bb]$)/, "k"); };
const AFTER_NUMBER = /([$£€¥]\s?)?\d[\d.,]*(?:\^?[+-]?\d+|[⁰¹²³⁴-⁹⁻]+)?\s*(\p{L}+(?:\s*[/·*]\s*\p{L}+)*)/gu;
const unitsIn = (s: string) => /^[pnμm][mM]$/.test(s) ? [s]
  : [...s.matchAll(AFTER_NUMBER)].flatMap(([, money, units]) => money ? [] : units.split(/\s*[/·*]\s*/));
/** False only when both name a unit and the capitals make it a different one. The words must already be the same but for capitals. */
export function sameUnits(a: string, b: string) {
  if (old) return true;
  const [x, y] = [a, b].map((s) => unitsIn(plainMarks(s.normalize("NFC")).trim()).map(unitOf));
  return x.length !== y.length || x.every((u, i) => u === undefined || y[i] === undefined || u === y[i]);
}

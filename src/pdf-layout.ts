// Turns the positioned text of a PDF page into lines in reading order. A PDF stores where each run of
// text is drawn, not what a paragraph, column or footnote is, so those are worked out from position and size.
// The result is plain text: a blank line ends a paragraph, a tab separates cells of a table row, and
// footnotes follow the body of their page. Words are never added, dropped or respelled.

export type PdfItem = { str: string; hasEOL?: boolean; width?: number; height?: number; transform?: number[]; fontName?: string; /** The table cell the file says it belongs to. */ cell?: TableCell } | { type: string; id?: string };
export type TableCell = { table: object; row: object };
/** Marks page text written here, where a blank line means a paragraph, from older imports that kept printed lines only. */
export const LAID_OUT = "+layout1";
/** Every tab of a row counts here, and rows stay together even at the head or foot of a page. */
export const GRID = "+grid";
/** New imports: a tab stands under a column the page itself shows, never one worked out from how the words read, and raised figures stay raised. */
export const PROVEN = "+cells2";
export const VERSION = PROVEN + GRID + LAID_OUT;
/** Kept with a reading, so the page itself can say which tables to compare with the original. */
export const tableCheck = (pages: number[]) => `Compare the ${pages.length === 1 ? "table on page" : "tables on pages"} ${pages.join(", ")} with the original. Lumen could not tell which column every entry belongs to there, so it left the lines as printed.`;
/** Pages with a raised or lowered sign that plain text can't show, such as an exponent with a letter in it. */
export const signCheck = (pages: number[]) => `Compare the raised or lowered signs on ${pages.length === 1 ? "page" : "pages"} ${pages.join(", ")} with the original. Plain text can't show them.`;
export const signsToCheck = (warnings: readonly string[] = []) => new Set(warnings.flatMap(w => /^Compare the raised or lowered signs on pages? ([\d, ]+) with the original\./.exec(w)?.[1].split(", ").map(Number) ?? []));
/** Tables whose rows the file doesn't mark, so each printed line stands alone. */
export const printedLinesOf = (pages: number[]) => `Table lines on ${pages.length === 1 ? "page" : "pages"} ${pages.join(", ")} are kept as printed, so one entry can take several.`;
export const tablesAsPrinted = (warnings: readonly string[] = []) => new Set(warnings.flatMap(w => /^Table lines on pages? ([\d, ]+) are kept as printed/.exec(w)?.[1].split(", ").map(Number) ?? []));
export const tablesToCheck = (warnings: readonly string[] = []) => new Set(warnings.flatMap(w => /^Compare the tables? on pages? ([\d, ]+) with the original\./.exec(w)?.[1].split(", ").map(Number) ?? []));

type Run = { str: string; x0: number; x1: number; y: number; size: number; font: string; cell?: TableCell };
type Seg = { runs: Run[]; text: string; x0: number; x1: number; y: number; size: number; grid?: true; /** In a table whose columns stayed unproven. */ loose?: true };
type Line = Seg & { col: number; cells: Seg[]; row: boolean; item: boolean; clear?: true; /** The rest of a printed line, which goes on below by itself. */ starts?: true; /** Right below an entry that may end in it. */ follows?: true };

const raised = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const marker = /^(?:\d{1,3}(?![.\d),%–—-])|[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[*∗†‡§])\s*\S/;
const bullet = /^(?:[•◦▪‣·–—*−-]|\(?(?:\d{1,3}|[a-z]|[ivx]{1,4})[.)])$/i;
const leader = /(?:\.\s?){5,}/;
// Joined letters. Some fonts keep "fi" and "fl" under private numbers no other font can draw.
const joined: Record<string, string> = { "\uf001": "fi", "\uf002": "fl", "\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\ufb05": "st", "\ufb06": "st" };
const median = (list: number[]) => list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : 0;
const letters = (s: string) => s.replace(/\s/g, "").length;

function sizeOfMost(runs: { size: number; str?: string; text?: string }[]) {
  const weight = new Map<number, number>();
  for (const r of runs) { const k = Math.round(r.size * 2) / 2; weight.set(k, (weight.get(k) ?? 0) + letters(r.str ?? r.text ?? "")); }
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}
type Placed = { y: number; size: number };
// A raised note number sits further off the line than two words of one size ever do.
const sameLine = (a: Placed, b: Placed) => Math.abs(a.y - b.y) < (Math.min(a.size, b.size) < 0.95 * Math.max(a.size, b.size) ? 0.7 : 0.45) * Math.max(a.size, b.size);

/** Where two columns of running text part, or undefined. A table or a list of terms does not count: both sides must be full lines. */
function gutterOf(runs: Run[], body: number): number | undefined {
  if (runs.length < 20) return undefined;
  const rows: Run[][] = [];
  for (const r of [...runs].sort((a, b) => b.y - a.y)) { const last = rows.at(-1); if (last && Math.abs(last[0].y - r.y) < 0.3 * body) last.push(r); else rows.push([r]); }
  const left = Math.min(...runs.map(r => r.x0)), right = Math.max(...runs.map(r => r.x1)), wide = right - left;
  let best: { x: number; score: number } | undefined;
  for (let x = left + wide * 0.3; x <= left + wide * 0.7; x += 2) {
    let l = 0, r = 0, cross = 0;
    for (const row of rows) {
      let end = -Infinity, start = Infinity, before = 0, after = 0, count = 0;
      for (const p of row) {
        if (p.x1 <= x + 0.5) { before = before + p.x1 - p.x0; end = Math.max(end, p.x1); count++; }
        if (p.x0 >= x - 0.5) { after = after + p.x1 - p.x0; start = Math.min(start, p.x0); count++; }
      }
      if (count < row.length || start - end < 0.7 * body) { cross++; continue; }
      if (before > 0.6 * (x - left)) l++;
      if (after > 0.6 * (right - x)) r++;
    }
    if (l >= 5 && r >= 5 && cross < rows.length * 0.6) { const score = l + r - cross; if (!best || score > best.score) best = { x, score }; }
  }
  if (!best) return undefined;
  // The boundary sits just before the edge most lines of the right column start from.
  const starts = new Map<number, number>();
  for (const row of rows) for (const p of row) if (Math.abs(p.x0 - best.x) < 3 * body && !row.some(o => o !== p && o.x1 <= p.x0 + 1 && p.x0 - o.x1 < 0.7 * body)) starts.set(Math.round(p.x0), (starts.get(Math.round(p.x0)) ?? 0) + 1);
  const [edge, often] = [...starts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  return often >= 4 ? edge - 3 : best.x;
}

/** The run a line stands on. A long raised figure weighs more than the "2" under it, so the largest print goes first. */
const baseOf = (all: Run[]) => {
  const said = all.filter(r => /[\p{L}\p{N}]/u.test(r.str)), most = Math.max(...said.map(r => r.size)), low = said.filter(r => r.size > 0.92 * most);
  return heaviest(low.length && low.every(r => r.y < heaviest(all).y - 0.12 * r.size) ? low : all);
};
const heaviest = (runs: Run[]) => runs.reduce((a, b) => letters(b.str) * b.size > letters(a.str) * a.size ? b : a, runs[0]);
/** A figure printed above the line, whatever its size. Plain text has raised figures of its own for it. */
const isUp = (r: Run, base: Run) => r.size <= 1.02 * base.size && r.y > base.y + (r.size < 0.92 * base.size ? 0.12 : 0.25) * base.size && /^\s*(?:[-−–+]?\d{1,3}|[-−–+])\s*$/.test(r.str);
/** Whether a line has a raised or lowered sign that plain text runs into the figure or letter before it: "2" and a raised "x+1" would read "2x+1". */
function hidesSigns(s: Seg) {
  const base = baseOf(s.runs);
  return s.runs.some((r, i) => {
    const before = s.runs[i - 1], off = r.y - base.y;
    if (!before || Math.abs(off) <= 0.12 * base.size || r.size > 1.02 * base.size || isUp(r, base) || r.x0 - before.x1 > 0.3 * base.size) return false;
    const figure = /[\d)\]]\s*$/.test(before.str), letter = /(?:^|[^\p{L}])\p{L}\s*$/u.test(before.str);
    return off > 0 ? (figure || letter) && !/^\s*(?:st|nd|rd|th|[°ºo]|[®™*∗†‡§,.;:'"’”]+)\s*$/i.test(r.str) : figure && /^\s*\d/.test(r.str) || letter && /[^\p{L}\d\s,]/u.test(r.str);
  });
}
function read(runs: Run[]): string {
  let text = "", last: Run | undefined;
  const base = baseOf(runs);
  for (const r of runs) {
    const up = isUp(r, base);
    const str = up ? [...r.str.trim()].map(c => c === "+" ? "⁺" : /\d/.test(c) ? raised[+c] : "⁻").join("") : r.str;
    if (last && !/\s$/.test(text) && !/^\s/.test(str) && (up ? false : r.x0 - last.x1 > 0.12 * Math.min(r.size, last.size) || raised.includes(text.at(-1)!) && runs[0] === last)) text += " ";
    text += str; last = r;
  }
  return text.replace(/\s+/g, " ").trim();
}
function seg(runs: Run[]): Seg {
  const base = baseOf(runs);
  return { runs, text: read(runs), x0: Math.min(...runs.map(r => r.x0)), x1: Math.max(...runs.map(r => r.x1)), y: base.y, size: sizeOfMost(runs) || base.size };
}

function segments(runs: Run[], gutter: number | undefined): Seg[] {
  const out: Run[][] = [];
  for (const r of runs) {
    const cur = out.at(-1), last = cur?.at(-1);
    if (cur && last && sameLine(cur.reduce((a, b) => b.size > a.size ? b : a), r)) {
      if (r.str === last.str && Math.abs(r.x0 - last.x0) < 1.5 && Math.abs(r.y - last.y) < 1.5) continue; // Bold drawn as two prints.
      const gap = r.x0 - last.x1, size = Math.max(r.size, last.size);
      const across = gutter !== undefined && last.x1 <= gutter + 1 && r.x0 >= gutter - 1 && gap > 0.6 * size;
      if (gap > -0.6 * size && gap < 1.9 * size && !across && r.cell === last.cell) { cur.push(r); continue; }
    }
    out.push([r]);
  }
  return out.map(seg);
}

const width = (s: Seg) => s.x1 - s.x0;
type Entry = { segs: Seg[]; x0: number; x1: number };
/** One row to place: a printed line, or a row the file itself marks as one. */
type Row = { cells: Entry[]; y: number; size: number };
const entry = (segs: Seg[]): Entry => ({ segs, x0: Math.min(...segs.map(s => s.x0)), x1: Math.max(...segs.map(s => s.x1)) });

/** The columns whose entries a clear white strip parts from the next, all the way down these rows. */
function strips(rows: Row[], size: number) {
  const cols: { x0: number; x1: number }[] = [];
  for (const c of rows.flatMap(r => r.cells).sort((a, b) => a.x0 - b.x0)) {
    const last = cols.at(-1);
    if (last && c.x0 < last.x1 + 0.4 * size) last.x1 = Math.max(last.x1, c.x1); else cols.push({ x0: c.x0, x1: c.x1 });
  }
  return cols;
}
const words = (c: Entry) => c.segs.map(s => s.text).join(" ");
/** Each row as text with its blanks, where its place proves them. The strips have to run past every row, two rows or more have to have something in
 * all the columns, or every column something in three rows, and no row two entries in one. Anything else stays unplaced. In a table the file marks, only the rows with most cells make the
 * columns, and a row that doesn't fit them, such as a heading over several, keeps its cells without a place. */
function columnsOf(rows: Row[], marked = false, unsure = () => {}): string[] | undefined {
  const size = Math.max(...rows.map(r => r.size)), most = Math.max(...rows.map(r => r.cells.length)), cols = strips(marked ? rows.filter(r => r.cells.length === most) : rows, size);
  // Some gap has to be wider than the spaces of a stretched line ever are.
  if (cols.length < (marked ? 2 : 3) || !marked && !cols.slice(1).some((c, i) => c.x0 - cols[i].x1 >= 1.9 * size)) return;
  const placed = rows.map(r => {
    const row = cols.map(() => "");
    let before: Entry | undefined, at = -1;
    for (const c of r.cells) {
      const met = cols.flatMap((col, k) => c.x1 > col.x0 && c.x0 < col.x1 ? [k] : []), own = met.length === 1 ? met[0] : -1;
      if (own < 0 || own < at || own === at && (marked || c.x0 - before!.x1 > 1.3 * r.size)) return;
      if (own === at) row[own] += " " + words(c); // Words of one entry, stretched apart.
      else row[at = own] = words(c);
      before = c;
    }
    return row;
  });
  // A heading set off to one side of its column would make a column of its own, with nothing below it.
  if (placed.filter(row => row?.every(Boolean)).length < 2 && !cols.every((_, k) => placed.filter(row => row?.[k]).length > 2) || !marked && placed.some(row => !row)) return;
  const first = placed.findIndex(row => row?.every(Boolean));
  if (placed.some((row, i) => !row && i > first && rows[i].cells.length > 1)) unsure();
  return placed.map((row, i) => (row ?? rows[i].cells.map(words)).join("\t"));
}

/** Whether the file goes back and forth across every gap between these rows' entries, as it does when it stores a table. Columns of prose are stored one after another. */
function acrossRows(rows: Row[], stored: Map<Seg, number>) {
  const all = rows.flatMap(r => r.cells.flatMap(c => c.segs)).sort((a, b) => stored.get(a)! - stored.get(b)!), need = Math.max(2, rows.length / 8);
  const most = rows.reduce((a, b) => b.cells.length > a.cells.length ? b : a).cells, clear = strips(rows, Math.max(...rows.map(r => r.size)));
  const cols = clear.length > 2 ? clear : most;
  return cols.slice(1).every((c, i) => {
    const middle = (cols[i].x1 + c.x0) / 2;
    return all.filter((s, k) => k && all[k - 1].x0 >= middle && s.x1 <= middle).length >= need;
  });
}

/** Finds rows with three entries or more, and sets each printed line under the columns its run of lines proves. Lines are never joined into one
 * row unless the file marks them as one. Calls `unsure` for a table whose columns stay unproven. */
function tables(segs: Seg[], gutter: number | undefined, unsure: () => void): Seg[] {
  const split = new Map<Seg, Seg[]>();
  for (const s of segs) if (s.runs.length > 1) { const parts = cellsOf(s); if (parts.length > 1) split.set(s, parts.map(seg)); }
  const parts = segs.flatMap(s => split.get(s) ?? s), stored = new Map(parts.map((s, i) => [s, i]));
  const taken = new Set<Seg>(), rows = new Map<Seg, Seg>(), open = new Set<Row>();
  const place = (run: Row[], marked = false) => {
    const texts = columnsOf(run, marked, unsure);
    if (!texts) return false;
    run.forEach((r, i) => {
      const all = r.cells.flatMap(c => c.segs);
      for (const s of all) taken.add(s);
      rows.set(all.reduce((a, b) => stored.get(b)! < stored.get(a)! ? b : a), { runs: all.flatMap(s => s.runs), size: r.size, y: r.y, x0: Math.min(...all.map(s => s.x0)), x1: Math.max(...all.map(s => s.x1)), text: texts[i], grid: true });
    });
    return true;
  };
  const marked = new Map<object, Map<object, Map<object, Seg[]>>>(), within = <K, V>(map: Map<K, V>, key: K, make: () => V) => map.get(key) ?? map.set(key, make()).get(key)!;
  for (const s of parts) { const c = s.runs[0].cell; if (c) within(within(within(marked, c.table, () => new Map()), c.row, () => new Map()), c, () => [] as Seg[]).push(s); }
  for (const table of marked.values()) place([...table.values()].map(row => {
    const cells = [...row.values()].map(entry).sort((a, b) => a.x0 - b.x0), all = cells.flatMap(c => c.segs);
    return { cells, y: Math.max(...all.map(s => s.y)), size: sizeOfMost(all) };
  }), true);
  const prove = (run: Row[]): void => {
    while (run.length && run[0].cells.length < 2) run = run.slice(1);
    while (run.length && run.at(-1)!.cells.length < 2) run = run.slice(0, -1);
    if (run.length < 3) return;
    if (!run.some(r => r.cells.length > 2)) {
      // Three columns and never more than two of them on a line: "10" may be under "Before" or under "After".
      if (run.filter(r => r.cells.length === 2).length > 2 && strips(run, Math.max(...run.map(r => r.size))).length > 2) unsure();
      return;
    }
    if (!acrossRows(run, stored)) {
      // Stored column by column. Short entries are a table read down its columns, where a blank hides which row lacks it. Long ones are prose.
      const all = run.flatMap(r => r.cells.map(c => letters(words(c)) + (words(c).match(/\d/g)?.length ?? 0)));
      if (median(all) < 18) unsure();
      return;
    }
    // Where the file stores an entry several lines deep before the next column, those lines stay together, as it has them. Laid out line by line the entry would be cut up.
    const inOrder = run.flatMap(r => r.cells.flatMap(c => c.segs)).sort((a, b) => stored.get(a)! - stored.get(b)!), after = new Map(inOrder.map((s, i) => [s, inOrder[i + 1]]));
    if (run.some(r => r.cells.some((c, k) => { const a = c.segs[0], b = after.get(a); return k < r.cells.length - 1 && !!b && b.y < a.y && a.y - b.y < 1.62 * a.size && under(a, b); }))) { run.forEach(r => open.add(r)); return; }
    // Headings over several columns, or beside a blank corner, may stand above the first line that has them all.
    const most = Math.max(...run.map(r => r.cells.length)), first = run.findIndex(r => r.cells.length === most);
    for (let from = 0; from <= first; from++) if (run.length - from > 2 && place(run.slice(from))) { run.slice(from).forEach(r => open.delete(r)); return; }
    const steps = run.slice(1).map((r, i) => run[i].y - r.y), widest = Math.max(...steps), at = steps.indexOf(widest) + 1;
    run.forEach(r => open.add(r));
    if (widest > 1.4 * median(steps)) { prove(run.slice(0, at)); prove(run.slice(at)); }
  };
  const scan = (page: Seg[]) => {
    let run: Row[] = [];
    for (const line of printedLines(page.filter(s => !taken.has(s)).sort((a, b) => b.y - a.y))) {
      const row = { cells: line.map(s => entry([s])), y: Math.max(...line.map(s => s.y)), size: sizeOfMost(line) }, last = run.at(-1);
      const belongs = line.length > 1 ? line.length > 2 || !bullet.test(line[0].text) : letters(line[0].text) <= 24 || !!last && line[0].x0 > Math.min(...run.map(r => r.cells[0].x0)) + 3 * row.size;
      if (last && !(belongs && last.y - row.y <= 4 * row.size && Math.abs(row.size - last.size) <= 0.18 * row.size)) { prove(run); run = []; }
      if (belongs) run.push(row);
    }
    prove(run);
  };
  scan(parts);
  if (gutter !== undefined) for (const col of [1, 2]) scan(parts.filter(s => columnOf(s, gutter) === col));
  const left = new Set([...open].flatMap(r => r.cells.flatMap(c => c.segs)).filter(s => !taken.has(s)));
  if (left.size) unsure();
  for (const s of segs) if ((split.get(s) ?? [s]).some(p => left.has(p))) s.loose = true;
  if (!rows.size) return segs;
  // Replace just the pieces we used, leaving everything else in file order.
  return segs.flatMap(s => {
    const own = split.get(s) ?? [s];
    return own.some(p => taken.has(p)) ? own.flatMap(p => rows.get(p) ?? (taken.has(p) ? [] : [p])) : [s];
  });
}

/** Columns: 0 spans the page, 1 is left, 2 is right. */
function columnOf(s: { x0: number; x1: number }, gutter: number | undefined) {
  return gutter === undefined ? 0 : s.x1 <= gutter + 2 ? 1 : s.x0 >= gutter - 2 ? 2 : 0;
}

function printedLines(down: Seg[]): Seg[][] {
  const rows: Seg[][] = [];
  for (const s of down) { const last = rows.at(-1); if (last && sameLine(last[0], s)) last.push(s); else rows.push([s]); }
  rows.forEach(r => r.sort((a, b) => a.x0 - b.x0));
  return rows;
}

function byPlace(segs: Seg[], gutter: number | undefined): Seg[] {
  const rows = printedLines([...segs].sort((a, b) => b.y - a.y));
  if (gutter === undefined) return rows.flat();
  const left = Math.min(...segs.map(s => s.x0)), right = Math.max(...segs.map(s => s.x1));
  const cells = rows.map(r => r.length >= 3 && r.every(s => s.x1 - s.x0 < 0.5 * (columnOf(s, gutter) === 1 ? gutter - left : right - gutter)) && r.some(s => columnOf(s, gutter) === 1) && r.some(s => columnOf(s, gutter) === 2));
  const out: Seg[] = [];
  let one: Seg[] = [], two: Seg[] = [];
  const flush = () => { out.push(...one, ...two); one = []; two = []; };
  rows.forEach((r, i) => {
    // A table across both columns reads row by row.
    if (cells[i] && (cells[i - 1] || cells[i + 1]) || r.some(s => columnOf(s, gutter) === 0)) { flush(); out.push(...r); return; }
    for (const s of r) (columnOf(s, gutter) === 1 ? one : two).push(s);
  });
  flush();
  return out;
}

/** Whether one piece stands above or below the other, and not beside it. */
const over = (a: Seg, b: Seg) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0);

/** How often the file goes back up over text it has passed, or swaps columns in the middle of a line. A margin note or a table cell goes up too, but beside the text. */
function leaps(order: Seg[], gutter: number | undefined) {
  const wide = (s: Seg, col: number) => { const own = order.filter(o => columnOf(o, gutter) === col); return s.x1 - s.x0 > 0.5 * (Math.max(...own.map(o => o.x1)) - Math.min(...own.map(o => o.x0))); };
  let n = 0;
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1], b = order[i], from = columnOf(a, gutter), to = columnOf(b, gutter);
    // Collapsing a tall row can hide the jumps into the opposite column.
    if (from && to && from !== to && (a.grid || b.grid)) n++;
    else if (sameLine(a, b)) { if (b.x0 < a.x0 || from !== to && from && to && wide(a, from) && wide(b, to)) n++; }
    else if (b.y > a.y && over(a, b)) n++;
  }
  return n;
}

/** Whether two columns set at different heights are stored down the page together, a line of one and then a line of the other.
 * The cells of a table can be staggered too, but they are short or soon stop, so it takes a long run of lines that fill their columns. */
function woven(order: Seg[], gutter: number | undefined) {
  const cols = [1, 2].map(col => order.filter(s => columnOf(s, gutter) === col)), room = cols.map(own => Math.max(...own.map(s => s.x1)) - Math.min(...own.map(s => s.x0)));
  const full = (s: Seg) => !s.grid && width(s) > 0.6 * room[columnOf(s, gutter) - 1];
  // Prose has sentences. They run on from line to line, or each fills a line of its own. The cells of a table rarely end like that, however they open.
  const prose = cols.some(own => {
    const lines = own.filter(full), on = lines.filter(s => /^\p{Ll}/u.test(s.text)).length, ends = lines.filter(s => /\p{L}{2}[.!?]["”’)]?(?:\s|$)/u.test(s.text)).length;
    return on >= 0.4 * lines.length && ends > 0 || ends >= 0.6 * lines.length;
  });
  let run = 0;
  return prose && order.some((b, i) => {
    const [a, m] = [order[i - 2], order[i - 1]], col = columnOf(b, gutter);
    const between = a && col && columnOf(a, gutter) === col && columnOf(m, gutter) === 3 - col && (a.y > m.y || sameLine(a, m)) && (m.y > b.y || sameLine(m, b)) && a.y > b.y &&
      a.y - b.y < 2 * b.size && Math.abs(a.x0 - b.x0) < 1.5 && full(a) && full(m) && full(b);
    run = between ? run + 1 : 0;
    return run > 4;
  });
}

/** Nobody reads the right column and then climbs to the top of the left one. */
const climbs = (order: Seg[], gutter: number | undefined) =>
  order.filter((b, i) => i && columnOf(order[i - 1], gutter) === 2 && columnOf(b, gutter) === 1 && b.y > order[i - 1].y).length;

/** Running heads and page numbers are often stored after the text they sit above. What stands clear of the rest at the top or foot is set aside first. */
function edgesOf(segs: Seg[]) {
  const strip = (from: Seg[]) => {
    const n = from.findIndex(s => !sameLine(s, from[0]));
    if (n < 1 || Math.abs(from[0].y - from[n].y) <= 1.9 * Math.max(from[0].size, from[n].size)) return [];
    const edge = from.slice(0, n);
    return edge.some(s => s.grid) ? [] : edge.sort((a, b) => a.x0 - b.x0);
  };
  const down = [...segs].sort((a, b) => b.y - a.y), top = strip(down), foot = strip([...down].reverse()).filter(s => !top.includes(s));
  // What is printed on one line there is one line, whichever columns it sits over.
  const whole = (cells: Seg[]): Line[] => cells.length ? [{ ...cells[0], runs: cells.flatMap(s => s.runs), cells, text: cells.map(s => s.text).join("\t"),
    x1: cells.at(-1)!.x1, col: 0, row: cells.length > 1, item: false, clear: true }] : [];
  return { top: whole(top), foot: whole(foot), rest: segs.filter(s => !top.includes(s) && !foot.includes(s)) };
}

/** A page stored in a few large pieces, some out of turn, is put back piece by piece. What stays together in the file stays together. */
function inTurn(order: Seg[]): Seg[] {
  const parts: Seg[][] = [];
  for (const s of order) {
    const open = parts.at(-1), back = open?.some(a => s.y > a.y && !sameLine(a, s) && over(a, s));
    const last = open?.at(-1), drop = last && last.y - s.y > 6 * s.size; // Room left for a piece that is stored later.
    if (open && !back && !drop) open.push(s); else parts.push([s]);
  }
  const reach = parts.map(p => ({ p, top: Math.max(...p.map(s => s.y)), low: Math.min(...p.map(s => s.y)) })).sort((a, b) => b.top - a.top);
  return parts.length < 9 && reach.every((x, i) => !i || reach[i - 1].low >= x.top) ? reach.flatMap(x => x.p) : order;
}

/** Whether a line stands on the same edge or middle as the one above it. */
const under = (a: Seg, b: Seg) => Math.min(Math.abs(a.x0 - b.x0), Math.abs(a.x1 - b.x1), Math.abs(a.x0 + a.x1 - b.x0 - b.x1) / 2) < 1.5;

function linesFrom(order: Seg[], gutter: number | undefined, unsure: () => void): Line[] {
  const lines: Line[] = [];
  let prev: Seg | undefined;
  // In a table across both columns, a cell sits beside another without either filling its column.
  const across = new Set<Seg>(), left = Math.min(...order.map(o => o.x0)), right = Math.max(...order.map(o => o.x1));
  if (gutter !== undefined) order.forEach((s, i) => { const a = order[i - 1]; if (a && sameLine(a, s) && a.x1 - a.x0 < 0.5 * (gutter - left) && s.x1 - s.x0 < 0.5 * (right - gutter)) across.add(s); });
  for (const s of order) {
    const line = lines.at(-1), col = columnOf(s, gutter);
    if (line && prev && !prev.grid && !s.grid && sameLine(prev, s) && s.x0 >= prev.x1 - 1 && (line.col === col || line.cells.length > 1 || across.has(s))) {
      line.cells.push(s); line.x1 = s.x1; line.runs = [...line.runs, ...s.runs];
      if (line.col !== col) line.col = 0;
    } else lines.push({ ...s, col, cells: [s], row: false, item: false });
    prev = s;
  }
  // The short last line of a full-width note or abstract ends inside the left column. It still belongs to the full width.
  lines.forEach((b, i) => { const a = lines[i - 1]; if (a && b.col === 1 && a.col === 0 && a.cells.length === 1 && b.cells.length === 1 && Math.abs(a.size - b.size) < 0.3 && Math.abs(a.x0 - b.x0) < 2 * b.size && a.y > b.y && a.y - b.y < 1.5 * b.size) b.col = 0; });
  // Two such lines in a row, on the same two edges, can be one term and one meaning that both run over. They stay as printed.
  const pair = (a?: Line, b?: Line) => !!a && !!b && !a.grid && !b.grid && a.cells.length === 2 && b.cells.length === 2 && !bullet.test(a.cells[0].text) && !bullet.test(b.cells[0].text) &&
    a.y > b.y && a.y - b.y < 1.62 * a.size && Math.abs(a.cells[0].x0 - b.cells[0].x0) < 1.5 && Math.abs(a.cells[1].x0 - b.cells[1].x0) < 1.5;
  for (const [i, l] of lines.entries()) {
    if (l.grid) { l.row = true; continue; }
    const [first, second] = l.cells, words = first.text.split(" ");
    if (l.cells.length === 1) { l.item = words.length > 1 && bullet.test(words[0]); continue; }
    // "-i   If the option is present…" is a term and its meaning. A row of short cells is a table.
    if (l.cells.length === 2 && (bullet.test(first.text) || letters(second.text) > 34 && letters(first.text) < 24 && !pair(lines[i - 1], l) && !pair(l, lines[i + 1]))) {
      l.item = true; l.text = first.text + " " + second.text; l.size = second.size;
    } else { l.row = true; l.text = l.cells.flatMap(cellsOf).map(read).join("\t"); }
  }
  // Where the file goes straight on below the last entry of a row, that entry is several lines deep. It is kept whole, on lines of its own.
  const goesOn = (a: Seg, b: Seg) => under(a, b) && a.y > b.y && a.y - b.y < 1.62 * a.size && Math.abs(a.size - b.size) < 0.3;
  const some = (l: Line, cells: Seg[]): Line => { const texts = cells.flatMap(cellsOf).map(read);
    return { ...l, cells, runs: cells.flatMap(c => c.runs), x0: cells[0].x0, x1: cells.at(-1)!.x1, y: cells[0].y, text: texts.join("\t"), row: texts.length > 1, item: false }; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], before = lines[i - 1], next = lines[i + 1], first = l.cells[0], last = l.cells.at(-1)!;
    if (!l.row || l.grid || l.cells.length < 2) continue;
    const top = !!before && before.cells.length === 1 && !before.grid && !!before.cells[0].loose && !!first.loose && before.cells[0].x1 < l.cells[1].x0 && goesOn(before.cells[0], first), clear = l.cells.at(-2)!.x1, foot = !!next && next.cells.length === 1 && !next.grid && next.cells[0].x0 > clear && goesOn(last, next.cells[0]);
    // The first entry can be the end of the one above it or an entry of its own. Either way the printed line stays whole, straight after the other.
    if (top) { l.follows = true; unsure(); }
    if (!foot) continue;
    if (!last.loose) {
      // Below a row with a place for each entry, every further line of the last one stands under it, as printed.
      const blanks = "\t".repeat(l.text.split("\t").length - 1);
      for (let above = last; lines[i + 1]?.cells.length === 1 && !lines[i + 1].grid && lines[i + 1].cells[0].x0 > clear && goesOn(above, lines[i + 1].cells[0]); above = lines[++i].cells[0]) { lines[i + 1].text = blanks + lines[i + 1].text; lines[i + 1].row = true; }
      continue;
    }
    unsure();
    lines.splice(i++, 1, some(l, l.cells.slice(0, -1)), { ...some(l, [last]), starts: true, follows: undefined });
  }
  return lines;
}

/** Whether a row has fewer entries than the one above it, so a value may stand under the wrong heading. */
function uneven(lines: Line[]): boolean {
  const rows = lines.flatMap(l => l.row && l.text.includes("\t") ? [{ l, n: l.text.split("\t").length }] : []);
  return rows.some(({ l, n }, i) => i && n !== rows[i - 1].n && Math.max(n, rows[i - 1].n) > 2 && (n < rows[i - 1].n || l.grid !== rows[i - 1].l.grid) && rows[i - 1].l.y > l.y && rows[i - 1].l.y - l.y < 12 * l.size);
}

/** Within a table row even a modest gap parts two cells. */
function cellsOf(s: Seg): Run[][] {
  const parts: Run[][] = [[s.runs[0]]];
  for (const run of s.runs.slice(1)) { const last = parts.at(-1)!.at(-1)!; if (run.x0 - last.x1 > 0.75 * s.size) parts.push([run]); else parts.at(-1)!.push(run); }
  return parts;
}

/** The font of a line set wholly in one, which is how headings of the body's own size stand out. */
function fontOf(l: Seg) {
  const all = letters(l.runs.map(r => r.str).join("")), by = new Map<string, number>();
  for (const r of l.runs) by.set(r.font, (by.get(r.font) ?? 0) + letters(r.str));
  return [...by].find(([, n]) => n >= 0.95 * all)?.[0];
}

/** Footnotes at the foot of a column go after the page's body, so a sentence can run on to the next column. */
function notesLast(lines: Line[], body: number): { lines: Line[]; from: number } {
  const notes = new Set<Line>();
  for (const col of new Set(lines.map(l => l.col))) {
    const down = lines.filter(l => l.col === col).sort((a, b) => a.y - b.y);
    let at = down.findIndex(l => letters(l.text) > 14 && l.size <= 0.93 * body);
    if (at < 0 || at > 2) continue;
    const found: Line[] = [];
    for (; at < down.length && down[at].size <= 0.93 * body && !down[at].row; at++) found.push(down[at]);
    while (found.length && !marker.test(found.at(-1)!.text)) found.pop();
    if (at < down.length) found.forEach(l => notes.add(l));
  }
  if (!notes.size) return { lines, from: lines.length };
  const under = (l: Line) => { const own = [...notes].filter(n => n.col === l.col); return own.length > 0 && l.y < Math.min(...own.map(n => n.y)); };
  const rest = lines.filter(l => !notes.has(l)), foot = rest.filter(under), main = rest.filter(l => !under(l));
  return { lines: [...main, ...lines.filter(l => notes.has(l)), ...foot], from: main.length };
}

/** Fonts whose every letter is as wide as the next, which is how programs are printed. */
function fixedWidth(lines: Line[]) {
  const wide = new Map<string, number[]>();
  for (const l of lines) for (const r of l.runs) if (r.str.length > 2 && r.font) wide.set(r.font, [...wide.get(r.font) ?? [], (r.x1 - r.x0) / r.size / r.str.length]);
  return new Set([...wide].filter(([, w]) => w.length > 2 && Math.max(...w) - Math.min(...w) < 0.012 && w[0] > 0.45).map(([font]) => font));
}

function breaks(lines: Line[], body: number): boolean[] {
  const cols = new Map<number, { left: number }>();
  for (const col of new Set(lines.map(l => l.col))) {
    const own = lines.filter(l => l.col === col && !l.row && Math.abs(l.size - body) < 0.12 * body), at = new Map<number, number>();
    for (const l of own) at.set(Math.round(l.x0 / 3), (at.get(Math.round(l.x0 / 3)) ?? 0) + 1);
    const usualLeft = [...at].filter(([, n]) => n >= Math.max(2, own.length * 0.15)).map(([x]) => x * 3);
    cols.set(col, { left: usualLeft.length ? Math.min(...usualLeft) : Math.min(...(own.length ? own : lines).map(l => l.x0)) });
  }
  // Line spacing differs between the body, its notes and an introduction, so each size is measured on its own.
  const spacing = new Map<number, number[]>(), bucket = (l: Line) => Math.round(l.size * 2) / 2;
  lines.forEach((b, i) => { const a = lines[i - 1], g = a ? (a.y - b.y) / b.size : 0; if (a && a.col === b.col && !a.row && !b.row && bucket(a) === bucket(b) && g > 0.8 && g < 1.9) spacing.set(bucket(b), [...spacing.get(bucket(b)) ?? [], g]); });
  const common = median(spacing.get(Math.round(body * 2) / 2) ?? []) || 1.2;
  const leading = new Map([...spacing].map(([size, own]) => [size, own.length > 8 ? median(own) : Math.max(common, Math.min(...own))]));
  const leadOf = (l: Line) => leading.get(bucket(l)) ?? common;
  // Where a full line of this size ends. References and notes are often set narrower than the body.
  const edges = new Map<string, number>();
  const edge = (l: Line) => {
    const key = l.col + "/" + l.size, known = edges.get(key);
    if (known !== undefined) return known;
    const ends = lines.filter(o => o.col === l.col && !o.row && Math.abs(o.size - l.size) < 0.3).map(o => o.x1).sort((a, b) => a - b);
    if (ends.length <= 2) return Math.max(...lines.filter(o => o.col === l.col && !o.row).map(o => o.x1), l.x1);
    const right = ends[Math.floor(ends.length * 0.9)];
    edges.set(key, right);
    return right;
  };
  const weight = new Map<string, number>();
  for (const l of lines) for (const run of l.runs) weight.set(run.font, (weight.get(run.font) ?? 0) + letters(run.str));
  const usual = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0], fonts = lines.map(fontOf);
  const code = fixedWidth(lines), parted: boolean[] = [];
  // Where a line starts again after a wide gap, as a meaning does beside its term.
  const stops = (l: Line, wide: number) => l.runs.flatMap((run, k) => k && run.x0 - l.runs[k - 1].x1 > wide * l.size ? [run.x0] : []);
  // How the open paragraph began: "hang" lines continue further in, "indent" lines continue further out.
  let began = 0, shape: "" | "indent" | "hang" = "";
  const first = (i: number) => began === i - 1;
  const part = (i: number): boolean => {
    const a = lines[i - 1], b = lines[i], c = lines[i + 1];
    if (!a) return true;
    if (b.follows) return false;
    if (a.clear || b.clear || b.starts) return true;
    if (a.row || b.row) return !(a.row && b.row);
    if (b.item || leader.test(a.text) || leader.test(b.text)) return true;
    const size = Math.max(a.size, b.size), { left } = cols.get(b.col)!, step = 0.7 * b.size, right = edge(b), room = edge(a);
    if (Math.abs(a.size - b.size) > 0.1 * size) return true;
    const ended = /[.!?:;”"’)\]⁰¹²³⁴⁵⁶⁷⁸⁹]$/.test(a.text), below = c && c.col === b.col && c.y < b.y ? c : undefined;
    if (a.col !== b.col || b.y > a.y) {
      if (a.col !== b.col && b.y > a.y - 0.5 * size && b.y < a.y + 3 * size) return true; // Beside it. A column goes on at its top.
      if (!a.col && !b.col && !over(a, b)) return true; // The next cell, or a note in the margin.
      if (!a.col || !b.col) return true;
      return b.x0 - left > step && !(below && Math.abs(below.x0 - b.x0) < step) || ended && a.x1 < room - 1.5 * size;
    }
    const gap = a.y - b.y;
    if (fonts[i] && fonts[i - 1] && code.has(fonts[i]!) && code.has(fonts[i - 1]!) && fonts[i] !== usual) return true; // A line of a program is a line.
    if (!ended && !a.item && /^\p{Ll}/u.test(b.text) && gap < 1.28 * leadOf(b) * b.size && Math.abs(a.size - b.size) < 0.3 && a.x1 > right - 8 * size && (!fonts[i - 1] || fonts[i - 1] === fonts[i] || fonts[i - 1] === usual)) {
      if (first(i) && Math.abs(b.x0 - a.x0) > step) shape = b.x0 > a.x0 ? "hang" : "indent";
      return false;
    }
    // A sentence that breaks off and goes on in small letters is one paragraph, however loose its lines.
    if (!ended && !a.item && /^\p{Ll}/u.test(b.text) && Math.abs(b.x0 - a.x0) < step && gap < 2.1 * b.size && a.x1 > right - 8 * size && fonts[i - 1] === fonts[i]) return false;
    if (gap > Math.max(1.28 * leadOf(b) * b.size, size > 1.1 * body ? 1.45 * size : 0)) return true;
    if (fonts[i - 1] !== fonts[i] && (fonts[i - 1] && fonts[i - 1] !== usual && a.x1 < room - 2 * size && began === i - 1 || fonts[i] && fonts[i] !== usual && b.x1 < right - 2 * size && ended)) return true;
    if (b.size <= 0.93 * body && marker.test(b.text) && raised.includes(b.text[0])) return true;
    if (!ended && Math.abs(a.x0 + a.x1 - b.x0 - b.x1) < 6 && Math.abs(a.x0 - b.x0) > 3) return false; // Centred.
    const d = b.x0 - a.x0;
    if (d > step && stops(a, 0.35).some(x => Math.abs(x - b.x0) < 1.5)) { shape = "hang"; return false; }
    if (Math.abs(d) < 1.5 && stops(a, 0.9).some(x => stops(b, 0.9).some(y => Math.abs(x - y) < 1.5))) return true;
    if (d > step) {
      if (first(i) && !ended && a.x1 > right - 6 * size && (!fonts[i - 1] || fonts[i - 1] === fonts[i])) { shape = "hang"; return false; } // A reference: its first line runs full, the rest hang.
      if (first(i) && (a.item || !below || Math.abs(below.x0 - b.x0) < step) && !(ended && a.x1 < right - 4 * size)) { shape = "hang"; return false; }
      return true;
    }
    if (d < -step) {
      if (first(i) && !a.item && (a.x1 > right - 5 * size || !ended)) { shape = "indent"; return false; }
      return true;
    }
    return ended && shape !== "hang" && a.x1 < left + 0.72 * (right - left);
  };
  for (let i = 0; i < lines.length; i++) { parted[i] = part(i); if (parted[i]) { began = i; shape = ""; } }
  return parted;
}

type Tagged = { role?: string; children?: Tagged[]; type?: string; id?: string };
/** Notes on each piece of text which cell of which table the file says it is in. Word processors and browsers often write this into a PDF. */
export function markCells(items: readonly PdfItem[], tree: Tagged | null | undefined): PdfItem[] {
  const cells = new Map<string, TableCell>(), walk = (node: Tagged, table?: object, row?: object, cell?: TableCell) => {
    if (node.role === "Table") { table = node; row = cell = undefined; }
    else if (node.role === "TR" && table) { row = node; cell = undefined; }
    else if ((node.role === "TD" || node.role === "TH") && table && row) cell = { table, row };
    if (node.id && cell) cells.set(node.id, cell);
    node.children?.forEach(child => walk(child, table, row, cell));
  };
  if (tree) walk(tree);
  if (!cells.size) return [...items];
  const within: (TableCell | undefined)[] = [];
  return items.map(i => {
    if ("str" in i) { const cell = within.at(-1); return cell ? { ...i, cell } : i; }
    if (i.type.startsWith("beginMarkedContent")) within.push((i.id && cells.get(i.id)) || within.at(-1)); else if (i.type === "endMarkedContent") within.pop();
    return i;
  });
}

/** `items` and `view` come from pdf.js. All text on the page is kept. Text placed outside its edges cannot be seen in the PDF, so it is left out. */
export function layoutPage(items: readonly PdfItem[], view?: readonly number[], unclear?: () => void, printed?: () => void, signs?: () => void): string {
  const runs: Run[] = [], turned: string[] = [];
  for (const i of items) {
    if (!("str" in i) || !i.str.trim() || !i.transform) continue;
    const [a, b, c, d, x, y] = i.transform, size = Math.hypot(c, d) || i.height || 10;
    if (view && (x >= view[2] || x + (i.width ?? 0) <= view[0] && x < view[0] || y >= view[3] || y + size <= view[1])) continue;
    if (Math.abs(b) > 0.3 * Math.abs(a)) { turned.push(i.str.trim()); continue; }
    runs.push({ str: i.str.replace(/[\uf001\uf002\ufb00-\ufb06]/g, c => joined[c]), x0: x, x1: x + (i.width ?? 0), y, size, font: i.fontName ?? "", ...(i.cell ? { cell: i.cell } : {}) });
  }
  if (!runs.length) return turned.join(" ");
  const body = sizeOfMost(runs);
  // A drop capital belongs to the word it opens.
  for (const cap of runs) {
    if (cap.size < 1.8 * body || !/^[“"‘']?\p{Lu}$/u.test(cap.str.trim())) continue;
    const rest = runs.filter(r => r !== cap && r.size < 1.3 * body && r.x0 > cap.x1 - 0.3 * cap.size && r.x0 - cap.x1 < 1.2 * body && r.y > cap.y - 0.3 * body && r.y < cap.y + cap.size).sort((a, b) => b.y - a.y || a.x0 - b.x0)[0];
    if (rest && /^\p{L}/u.test(rest.str)) { rest.str = cap.str.trim() + rest.str; rest.x0 = cap.x0; cap.str = ""; }
  }
  for (let i = runs.length - 1; i >= 0; i--) if (!runs[i].str) runs.splice(i, 1);
  let doubt = false;
  const gutter = gutterOf(runs, body), segs = segments(runs, gutter);
  if (segs.some(hidesSigns)) signs?.();
  const { top, foot, rest } = edgesOf(tables(segs, gutter, () => { doubt = true; }));
  const stored = gutter === undefined ? inTurn(rest) : rest, placed = byPlace(stored, gutter);
  // The file's own order is usually the writer's. Leave it only when it plainly jumps about.
  const order = climbs(stored, gutter) > climbs(placed, gutter) || woven(stored, gutter) && !woven(placed, gutter) || leaps(stored, gutter) > leaps(placed, gutter) + Math.max(3, stored.length * 0.08) ? placed : stored;
  const main = notesLast(linesFrom(order, gutter, () => { doubt = true; }), body), lines = [...top, ...main.lines, ...foot], from = top.length + main.from;
  if (doubt || uneven(lines)) unclear?.();
  // One entry can take several lines where a row starts blank, in small letters or with nothing beside it. A full row or a missing value is as it should be.
  const cut = (l: Line) => { const cells = l.text.split("\t"); return !cells[0].trim() || /^\p{Ll}/u.test(cells[0]) || cells.filter(c => c.trim()).length < 2; };
  if (lines.some((l, i) => { const next = lines[i + 1]; return l.row && l.text.includes("\t") && next?.row && !(l.runs[0].cell && next.runs[0].cell) && (!l.grid || !next.grid || cut(next)); })) printed?.();
  const parted = breaks(lines, body);
  const text = lines.map((l, i) => (i ? parted[i] || i === from ? "\n\n" : "\n" : "") + l.text).join("");
  return turned.length ? text + "\n\n" + turned.join(" ") : text;
}

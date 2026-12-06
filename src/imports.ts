import type { Card } from "./model";
import { checkedCard, checkedCount } from "./set-import";
export function parseDelimited(text: string, separator: string) {
  if (!separator) throw new Error("Choose a separator.");
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && text.slice(i, i + separator.length) === separator) {
      row.push(cell);
      cell = "";
      i += separator.length - 1;
    } else if (!quoted && (c === "\n" || c === "\r")) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (quoted)
    throw new Error(
      "An opening quote has no closing quote. Fix the text before importing.",
    );
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
export function importCards(
  text: string,
  separator: string,
  header: boolean,
): Card[] {
  let rows = parseDelimited(text, separator);
  if (header) rows = rows.slice(1);
  checkedCount(rows.length);
  return rows.map((row, i) => {
    const line = i + 1 + (header ? 1 : 0);
    if (row.length > 2)
      throw new Error(
        `Row ${line} has extra columns. Quote separators inside fields or choose another separator.`,
      );
    return checkedCard(line, row[0] ?? "", row[1] ?? "");
  });
}
export const csv = (cards: Card[]) =>
  [["term", "definition"], ...cards.map((c) => [c.term, c.definition])]
    .map((r) => r.map((v) => '"' + v.replace(/"/g, '""') + '"').join(","))
    .join("\r\n");

// The import preview lists this many cards; the note says so when more are ready.
export const IMPORT_PREVIEW_LIMIT = 50;
export function importPreviewNote(total: number, limit = IMPORT_PREVIEW_LIMIT): string {
  return total > limit ? `Showing ${limit} of ${total} cards. All ${total} will be added.` : "";
}

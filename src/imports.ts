import { newCard, type Card } from "./model";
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
  if (!rows.length) throw new Error("No cards found.");
  if (rows.length > 20000)
    throw new Error("Import at most 20,000 cards at a time.");
  return rows.map((row, i) => {
    if (row.length < 2 || !row[0].trim() || !row[1].trim())
      throw new Error(
        `Row ${i + 1 + (header ? 1 : 0)} needs a term and definition.`,
      );
    if (row.length > 2)
      throw new Error(
        `Row ${i + 1} has extra columns. Quote separators inside fields or choose another separator.`,
      );
    return { ...newCard(), term: row[0].trim(), definition: row[1].trim() };
  });
}
export const csv = (cards: Card[]) =>
  [["term", "definition"], ...cards.map((c) => [c.term, c.definition])]
    .map((r) => r.map((v) => '"' + v.replace(/"/g, '""') + '"').join(","))
    .join("\r\n");

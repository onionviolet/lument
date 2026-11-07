import type { Card, SetData } from "./model";
import { protectCurrency } from "./note-links";

// Export one set as an Anki text-import file (Anki 2.1.54+ header directives, see
// https://docs.ankiweb.net/importing/text-files.html). Each Lumen card ID is the note GUID, so
// importing a later export of the same set updates the notes instead of duplicating them.
// This is export only: nothing reads an Anki collection, and review history stays in Anki.
//
// Limits, all reported to the learner or listed in the delivery note:
// - Cards with images are skipped (a text file cannot carry Lumen's stored images).
// - Markdown is not converted; text is escaped and line breaks become <br>.
// - `$...$` and `$$...$$` become Anki's `\(...\)` and `\[...\]`. Math containing `<`, `>` or
//   `&` is HTML-escaped like the rest of the field; how Anki renders that is unverified.
// - The note type is named "Basic", which exists in a default English Anki profile.

export interface AnkiExport {
  text: string;
  exported: number;
  skipped: { cardId: string; reason: string }[];
}

const hasImage = (c: Card) =>
  !!c.termImage || !!c.definitionImage || /lumen-blob:/.test(c.term + c.definition + c.explanation);

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Display math first, then inline; `\$` (a protected price) goes back to a plain dollar.
export function mathToAnki(text: string): string {
  // Protected prices and any escaped dollar become a placeholder so they cannot pair up.
  const PLACE = "\uE000";
  const safe = protectCurrency(text).replace(/\\\$/g, PLACE);
  const display = safe.replace(/\$\$([\s\S]+?)\$\$/g, (_m, x) => `\\[${x}\\]`);
  const inline = display.replace(/\$([^$\n]+?)\$/g, (_m, x) => `\\(${x}\\)`);
  return inline.replace(new RegExp(PLACE, "g"), "$");
}

// Math is converted before escaping, so the delimiters survive and the content is escaped.
const field = (s: string) =>
  `"${escapeHtml(mathToAnki(s)).replace(/\r?\n/g, "<br>").replace(/\t/g, " ").replace(/"/g, '""')}"`;

const tagsOf = (raw: string) =>
  [
    "lumen",
    ...raw
      .split(/[\s,;]+/)
      .map((t) => t.trim().replace(/[#"]/g, ""))
      .filter(Boolean),
  ]
    .filter((t, i, all) => all.indexOf(t) === i)
    .join(" ");

const oneLine = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();

export function ankiExport(set: SetData): AnkiExport {
  const skipped: AnkiExport["skipped"] = [];
  const rows: string[] = [];
  for (const c of set.cards) {
    if (hasImage(c)) {
      skipped.push({ cardId: c.id, reason: "has an image" });
      continue;
    }
    if (!c.term.trim() || !c.definition.trim()) {
      skipped.push({ cardId: c.id, reason: "empty front or back" });
      continue;
    }
    const back = c.explanation.trim()
      ? `${c.definition}\n\n${c.explanation}`
      : c.definition;
    rows.push(
      [field(c.id), field(c.term), field(back), field(tagsOf(c.tags))].join("\t"),
    );
  }
  const head = [
    "#separator:Tab",
    "#html:true",
    "#guid column:1",
    "#notetype:Basic",
    `#deck:${oneLine(set.title) || "Lumen"}`,
    "#tags column:4",
  ];
  return {
    text: [...head, ...rows].join("\n") + "\n",
    exported: rows.length,
    skipped,
  };
}

export const ankiFileName = (set: SetData) =>
  `${set.title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "lumen-set"}.anki.txt`;

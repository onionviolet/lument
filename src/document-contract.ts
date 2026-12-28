import type { DocumentExtraction } from "./model";

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_DOCUMENT_TEXT = 2_000_000;
export const MAX_PDF_PAGES = 500;
/** Said when a PDF holds only pictures of pages. A board can still show those pages. */
export const SCAN = "This PDF is a scan: pictures of pages, with no text to read or quote. Nothing was added. Run it through a text recognition (OCR) app and add the copy that makes, or put it on a board to see its pages.";
export const sourceFileAccept =
  ".md,.txt,.markdown,.py,.js,.ts,.csv,.tsv,.pdf,.docx";
export const supportedSourceFile = (name: string) =>
  /\.(md|txt|markdown|py|js|ts|csv|tsv|pdf|docx)$/i.test(name);
/** A stamp is short. A page with more than this on it has text, even when other pages say the same, as forms do. */
const STAMP = 400;
/** Pages with nothing to read: empty, or holding only the stamp a library or scanner prints on every page. */
export function pagesWithoutText(pages: { number: number; text: string }[]) {
  const plain = (line: string) => line.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const seen = new Map<string, number>();
  const lines = pages.map((p) => [...new Set(p.text.split("\n").map(plain).filter(Boolean))]);
  for (const line of lines.flat()) seen.set(line, (seen.get(line) ?? 0) + 1);
  const stamped = (line: string) => pages.length > 1 && seen.get(line)! >= Math.max(2, pages.length * 0.6);
  return pages.filter((p, i) => (p.text.match(/\p{L}/gu)?.length ?? 0) <= STAMP && lines[i].every((line) => stamped(line) || !/\p{L}{2}/u.test(line))).map((p) => p.number);
}
export const pageText = (pages: { number: number; text: string }[]) =>
  pages.map((p) => `Page ${p.number}\n${p.text}`).join("\n\n");
export const validSourcePage = (p: unknown) =>
  p === undefined ||
  (typeof p === "number" && Number.isInteger(p) && p > 0 && p <= MAX_PDF_PAGES);

export function validExtraction(
  value: unknown,
  text: string,
): value is DocumentExtraction {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const x = value as DocumentExtraction;
  if (
    Object.keys(x).some(
      (k) => !["adapter", "version", "warnings", "pages"].includes(k),
    ) ||
    !["pdfjs", "mammoth"].includes(x.adapter) ||
    typeof x.version !== "string" ||
    !Array.isArray(x.warnings) ||
    !x.warnings.every((w) => typeof w === "string") ||
    text.length > MAX_DOCUMENT_TEXT ||
    !text.trim()
  )
    return false;
  if (x.adapter === "mammoth") return x.pages === undefined;
  return (
    Array.isArray(x.pages) &&
    x.pages.length > 0 &&
    x.pages.length <= MAX_PDF_PAGES &&
    x.pages.every(
      (p, i) =>
        p &&
        Object.keys(p).every((k) => ["number", "text"].includes(k)) &&
        p.number === i + 1 &&
        typeof p.text === "string",
    ) &&
    pageText(x.pages) === text
  );
}

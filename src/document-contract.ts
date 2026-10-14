import type { DocumentExtraction } from "./model";

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_DOCUMENT_TEXT = 2_000_000;
export const MAX_PDF_PAGES = 500;
export const sourceFileAccept =
  ".md,.txt,.markdown,.py,.js,.ts,.csv,.tsv,.pdf,.docx";
export const supportedSourceFile = (name: string) =>
  /\.(md|txt|markdown|py|js|ts|csv|tsv|pdf|docx)$/i.test(name);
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

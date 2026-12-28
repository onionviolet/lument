import { OPS, version as pdfVersion, type PDFDocumentProxy } from "pdfjs-dist";
import mammoth from "mammoth/mammoth.browser";
import mammothPackage from "mammoth/package.json";
import {
  MAX_DOCUMENT_TEXT,
  MAX_PDF_PAGES,
  pagesWithoutText,
  pageText,
  SCAN,
} from "./document-contract";
import { layoutPage, markCells, printedLinesOf, signCheck, tableCheck, VERSION } from "./pdf-layout";
import { openPdf } from "./pdf-open";
import { JOINED, joinPages, ownTitle } from "./pdf-text";
import type { DocumentExtraction } from "./model";

const PICTURES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup]);
async function drawsPicture(doc: PDFDocumentProxy) {
  for (let n = 1; n <= Math.min(3, doc.numPages); n++) if ((await (await doc.getPage(n)).getOperatorList()).fnArray.some((op) => PICTURES.has(op))) return true;
  return false;
}
self.onmessage = async (
  event: MessageEvent<{ buffer: ArrayBuffer; format: "pdf" | "docx" }>,
) => {
  try {
    const { buffer, format } = event.data;
    let text: string,
      extraction: DocumentExtraction,
      title = "",
      author = "";
    if (format === "pdf") {
      const task = openPdf(new Uint8Array(buffer));
      try {
        const doc = await task.promise;
        if (doc.numPages > MAX_PDF_PAGES)
          throw new Error(
            `PDFs can contain up to ${MAX_PDF_PAGES} pages. Split this document first.`,
          );
        const laid: string[] = [];
        const unclear: number[] = [], printed: number[] = [], signs: number[] = [];
        let total = 0;
        for (let number = 1; number <= doc.numPages; number++) {
          const page = await doc.getPage(number);
          const content = await page.getTextContent({ includeMarkedContent: true });
          const cells = markCells(content.items, await page.getStructTree().catch(() => null));
          const pageContent = layoutPage(cells, page.view, () => unclear.push(number), () => printed.push(number), () => signs.push(number));
          total += pageContent.length + 20;
          if (total > MAX_DOCUMENT_TEXT)
            throw new Error(
              "Extracted text exceeds two million characters. Split this document first.",
            );
          laid.push(pageContent);
          page.cleanup();
          self.postMessage({
            progress: `Reading PDF page ${number} of ${doc.numPages}…`,
          });
        }
        const pages = joinPages(laid).map((text, i) => ({ number: i + 1, text }));
        let empty = pagesWithoutText(pages);
        // The same few words on every page are a scanner's stamp when there is a picture under them, and a short document when there isn't.
        if (empty.length === pages.length) {
          if (!pages.some((p) => p.text.trim()) || (await drawsPicture(doc))) throw new Error(SCAN);
          empty = pages.filter((p) => !p.text.trim()).map((p) => p.number);
        }
        text = pageText(pages);
        extraction = {
          adapter: "pdfjs",
          version: pdfVersion + JOINED + VERSION,
          pages,
          warnings: [
            "Lumen worked this text out from the printed page. Pictures and handwriting are only on the page itself, and tables and formulas can come out wrong, so check there before you rely on a passage.",
            ...(empty.length ? [`No text on ${empty.length === 1 ? "page" : "pages"} ${empty.join(", ")}: blank, or a scanned picture. Read ${empty.length === 1 ? "it" : "them"} on the original page.`] : []),
            ...(unclear.length ? [tableCheck(unclear)] : []),
            ...(signs.length ? [signCheck(signs)] : []),
            ...(printed.length ? [printedLinesOf(printed)] : []),
          ],
        };
        const metadata = await doc.getMetadata();
        const info = metadata.info as { Title?: unknown; Author?: unknown };
        title = ownTitle(info.Title);
        author = typeof info.Author === "string" ? info.Author : "";
      } finally {
        await task.destroy();
      }
    } else {
      self.postMessage({ progress: "Reading Word document…" });
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      text = result.value.trim();
      if (!text)
        throw new Error(
          "No readable Word text was found. Image-only content needs OCR. Nothing was imported.",
        );
      extraction = {
        adapter: "mammoth",
        version: mammothPackage.version,
        warnings: [
          "Word text only: images, layout, formulas and formatting are not reproduced. Word pagination depends on layout, so no page numbers are assigned. Check the original for missing content.",
          ...result.messages.map((m) => m.message),
        ],
      };
    }
    if (text.length > MAX_DOCUMENT_TEXT)
      throw new Error(
        "Extracted text exceeds two million characters. Split this document first.",
      );
    self.postMessage({ result: { text, extraction, title, author } });
  } catch (e) {
    const name = (e as Error).name;
    self.postMessage({
      error:
        name === "PasswordException" ||
        /password|destroyed/i.test((e as Error).message)
          ? "Password-protected PDFs are not supported. Choose an unlocked copy. Nothing was imported."
          : (e as Error).message ||
            "This document could not be read. Nothing was imported.",
    });
  }
};

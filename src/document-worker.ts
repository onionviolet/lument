import {
  getDocument,
  GlobalWorkerOptions,
  version as pdfVersion,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth/mammoth.browser";
import mammothPackage from "mammoth/package.json";
import {
  MAX_DOCUMENT_TEXT,
  MAX_PDF_PAGES,
  pageText,
} from "./document-contract";
import type { DocumentExtraction } from "./model";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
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
      const task = getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
      });
      task.onPassword = () => {
        void task.destroy();
      };
      try {
        const doc = await task.promise;
        if (doc.numPages > MAX_PDF_PAGES)
          throw new Error(
            `PDFs can contain up to ${MAX_PDF_PAGES} pages. Split this document first.`,
          );
        const pages: { number: number; text: string }[] = [];
        let total = 0;
        for (let number = 1; number <= doc.numPages; number++) {
          const page = await doc.getPage(number);
          const content = await page.getTextContent();
          const pageContent = content.items
            .map((item) =>
              "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "",
            )
            .join("")
            .trim();
          total += pageContent.length + 20;
          if (total > MAX_DOCUMENT_TEXT)
            throw new Error(
              "Extracted text exceeds two million characters. Split this document first.",
            );
          pages.push({ number, text: pageContent });
          page.cleanup();
          self.postMessage({
            progress: `Reading PDF page ${number} of ${doc.numPages}…`,
          });
        }
        if (!pages.some((p) => p.text.trim()))
          throw new Error(
            "No readable PDF text was found. Scanned pages need OCR, which Lumen does not provide. Nothing was imported.",
          );
        text = pageText(pages);
        const empty = pages.filter((p) => !p.text.trim()).map((p) => p.number);
        extraction = {
          adapter: "pdfjs",
          version: pdfVersion,
          pages,
          warnings: [
            "Text extraction can change reading order, tables and formulas. Images and handwriting are not extracted. Check the downloaded original before relying on a passage.",
            ...(empty.length
              ? [
                  `No text found on pages ${empty.join(", ")}. These pages may be blank or need OCR.`,
                ]
              : []),
          ],
        };
        const metadata = await doc.getMetadata();
        const info = metadata.info as { Title?: unknown; Author?: unknown };
        title = typeof info.Title === "string" ? info.Title : "";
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

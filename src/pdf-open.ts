// Opens a PDF, on a page or in a worker. Chinese and Japanese files often name a font's code table instead of holding
// it, and scans often use picture formats a browser can't draw, so both come along with Lumen (see vite.config.ts).
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const beside = (folder: string) => new URL(`/pdfjs/${folder}/`, self.location.href).href;
export function openPdf(data: Uint8Array) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = getDocument({ data, useSystemFonts: true, useWorkerFetch: true, cMapUrl: beside("cmaps"), cMapPacked: true, standardFontDataUrl: beside("standard_fonts"), wasmUrl: beside("wasm") });
  // Lumen doesn't ask for passwords, so a locked file ends as one that can't be opened.
  task.onPassword = () => { void task.destroy(); };
  return task;
}

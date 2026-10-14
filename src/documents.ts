import type { DocumentExtraction } from "./model";
import { MAX_DOCUMENT_BYTES, supportedSourceFile } from "./document-contract";

export interface ImportedDocument {
  text: string;
  original: string;
  name: string;
  modified: number;
  extraction?: DocumentExtraction;
  title?: string;
  author?: string;
}

export async function readSourceFile(
  file: File,
  signal: AbortSignal,
  progress: (text: string) => void,
): Promise<ImportedDocument> {
  if (!supportedSourceFile(file.name))
    throw new Error(
      "Choose PDF, Word (.docx), Markdown, text, code or CSV / TSV. Legacy .doc and slides need a PDF or text export.",
    );
  if (file.size > MAX_DOCUMENT_BYTES)
    throw new Error(
      "Source files can be up to 20 MB. Split this document first.",
    );
  if (!file.size) throw new Error("This file is empty. Nothing was imported.");
  signal.throwIfAborted();
  progress("Reading selected file on this device…");
  const original = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => {
      reader.abort();
      reject(new DOMException("Import cancelled", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(
        new Error("The selected file could not be read. Choose it again."),
      );
    reader.onloadend = () => signal.removeEventListener("abort", abort);
    reader.readAsDataURL(file);
  });
  const base = { original, name: file.name, modified: file.lastModified };
  if (!/\.(pdf|docx)$/i.test(file.name)) {
    const text = await file.text();
    signal.throwIfAborted();
    if (!text.trim())
      throw new Error("This file has no readable text. Nothing was imported.");
    return { ...base, text };
  }
  const buffer = await file.arrayBuffer();
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./document-worker.ts", import.meta.url),
      { type: "module" },
    );
    const finish = (error?: Error, result?: ImportedDocument) => {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(result!);
    };
    const abort = () =>
      finish(new DOMException("Import cancelled", "AbortError"));
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            "Document reading took longer than 60 seconds. Nothing was imported. Try a smaller document.",
          ),
        ),
      60_000,
    );
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () =>
      finish(
        new Error(
          "Document reading failed. Nothing was imported. Try again or use a text export.",
        ),
      );
    worker.onmessage = (event) => {
      if (event.data.progress) progress(event.data.progress);
      else if (event.data.error) finish(new Error(event.data.error));
      else if (event.data.result)
        finish(undefined, { ...base, ...event.data.result });
    };
    worker.postMessage(
      { buffer, format: /\.pdf$/i.test(file.name) ? "pdf" : "docx" },
      [buffer],
    );
  });
}

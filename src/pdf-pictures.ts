// The pages of a scanned PDF as pictures, for a board.
import { openPdf } from "./pdf-open";

export const MOST_PAGES = 30;
export interface PagePicture { blob: Blob; number: number; width: number; height: number }
export async function pdfPictures(buffer: ArrayBuffer, progress: (text: string) => void): Promise<{ pictures: PagePicture[]; of: number }> {
  const task = openPdf(new Uint8Array(buffer));
  try {
    const doc = await task.promise, of = Math.min(doc.numPages, MOST_PAGES), pictures: PagePicture[] = [];
    for (let number = 1; number <= of; number++) {
      progress(`Taking page ${number} of ${of}`);
      const page = await doc.getPage(number), one = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(1600 / one.width, 2200 / one.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("A page could not be drawn."))), "image/jpeg", 0.85));
      pictures.push({ blob, number, width: canvas.width, height: canvas.height });
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
    return { pictures, of: doc.numPages };
  } finally { await task.destroy(); }
}

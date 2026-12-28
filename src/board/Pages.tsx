// The printed pages of a PDF on its card: the page as it looks, with its words laid over it so they can be pointed at.
// A page is drawn when it comes near the screen and let go when it is far away, so a whole book opens at once.
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { originalBytes } from "../pdf-original";
import { useActions } from "./context";
import { inText } from "./dom";

type Size = [width: number, height: number];
/** Sharp up to one and a half times its size, and never more than a large screen's worth of dots. */
const DOTS = 1.5, MOST = 5_000_000;

function Page({ doc, number, size: [w, h], width }: { doc: PDFDocumentProxy; number: number; size: Size; width: number }) {
  const { drew } = useActions(), box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false), worded = useRef(false);
  useEffect(() => {
    const seen = new IntersectionObserver((all) => setNear(all[all.length - 1].isIntersecting), { rootMargin: "80% 40%" });
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (!near || !width) return;
    let gone = false, task: RenderTask | undefined;
    void (async () => {
      const page = await doc.getPage(number), sheet = canvas.current;
      if (gone || !sheet) return;
      if (!worded.current) {
        worded.current = true;
        // The words come first, so words that are being asked about are covered before they can be read.
        const { TextLayerBuilder } = await import("pdfjs-dist/web/pdf_viewer.mjs");
        const words = new TextLayerBuilder({ pdfPage: page, onAppend: (div: HTMLDivElement) => { div.tabIndex = -1; box.current?.append(div); } });
        await words.render({ viewport: page.getViewport({ scale: 1 }) } as Parameters<typeof words.render>[0]);
        if (gone) return;
        drew();
      }
      const scale = Math.min((width / w) * devicePixelRatio * DOTS, Math.sqrt(MOST / (w * h))), viewport = page.getViewport({ scale });
      sheet.width = Math.round(viewport.width); sheet.height = Math.round(viewport.height);
      task = page.render({ canvas: sheet, viewport });
      await task.promise;
    })().catch((e) => { if ((e as Error)?.name !== "RenderingCancelledException") console.warn("A PDF page could not be drawn.", e); });
    return () => { gone = true; task?.cancel(); if (canvas.current) canvas.current.width = canvas.current.height = 0; };
  }, [near, width, doc]);
  return <div ref={box} className="bd-page" data-page={number} style={{ aspectRatio: `${w} / ${h}`, "--total-scale-factor": width / w } as CSSProperties}><canvas ref={canvas} role="img" aria-label={`Page ${number}`} /></div>;
}

export default memo(function Pages({ id, original, failed }: { id: string; original: string; failed: (why: string) => void }) {
  const box = useRef<HTMLDivElement>(null), [open, setOpen] = useState<{ doc: PDFDocumentProxy; sizes: Size[] }>(), [width, setWidth] = useState(0);
  useEffect(() => {
    let gone = false, close: (() => unknown) | undefined;
    void (async () => {
      const [{ openPdf }, bytes] = await Promise.all([import("../pdf-open"), originalBytes(original)]);
      if (gone) return;
      const task = openPdf(bytes);
      close = () => task.destroy();
      const doc = await task.promise, sizes = await Promise.all(Array.from({ length: doc.numPages }, async (_, i): Promise<Size> => { const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 }); return [v.width, v.height]; }));
      if (!gone) setOpen({ doc, sizes });
    })().catch((e) => { if (!gone) failed(`The page could not be shown, so here is its text. ${(e as Error)?.message ?? e}`); });
    return () => { gone = true; void close?.(); };
  }, [original]);
  useEffect(() => {
    const el = box.current!, sized = new ResizeObserver(([e]) => setWidth((old) => (Math.abs(old - e.contentRect.width) < 1 ? old : e.contentRect.width)));
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  return <div ref={box} className="bd-pages nodrag" data-card-pages={id} onClick={inText}>
    {open ? open.sizes.map((size, i) => <Page key={i} doc={open.doc} number={i + 1} size={size} width={width} />) : <p className="bd-quiet bd-pulse" data-not-text>Opening the PDF</p>}
  </div>;
});

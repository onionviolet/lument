import { useEffect, useRef, useState } from "react";
import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { getBlob } from "./db";
import { dataUrlBytes, isDataUrl, isRef, refHash } from "./media";
import { bindPdfGestures, PDF_MAX_ZOOM, PDF_MIN_ZOOM } from "./pdf-gestures";
import { readPdfZoom, writePdfZoom } from "./pdf-resume";
import { nextZoom, useReaderZoom } from "./reader-zoom";
import { dismissOnOutside } from "./dismiss-details";
import { PdfRenderStatus } from "./PdfRenderStatus";
import { passageRange } from "./passage-range";
import {
  emptyPdfRender,
  pdfRenderPhase,
  renderFinished,
  renderSettled,
  renderStarted,
  resumeRendering,
  retryPage,
  stopRendering,
} from "./pdf-render-state";

// A page that draws faster than this is not worth announcing or interrupting.
// RenderingStates.FINISHED in pdf.js.
const RENDER_FINISHED = 3;
const SLOW_PAGE_MS = 400;
// With no new page for this long, the viewer's queue counts as idle.
const SETTLE_MS = 300;

const zoomLevels = Array.from(
  { length: (PDF_MAX_ZOOM - PDF_MIN_ZOOM) / 0.25 + 1 },
  (_, index) => PDF_MIN_ZOOM + index * 0.25,
);

async function originalBytes(original: string) {
  if (isRef(original)) {
    const stored = await getBlob(refHash(original));
    if (stored) return new Uint8Array(await stored.blob.arrayBuffer());
  } else if (isDataUrl(original)) {
    return dataUrlBytes(original).bytes;
  }
  throw new Error("The saved PDF could not be found.");
}

export function PdfOriginal({
  original,
  page,
  onPage,
  passage,
  hasText = false,
  onReadText,
}: {
  original: string;
  page: number;
  onPage: (page: number) => void;
  /** A quoted passage to mark on its page and bring on screen once. */
  passage?: { page: number; quote: string };
  /** Whether the saved source has extracted text to offer as a fallback. */
  hasText?: boolean;
  onReadText?: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const viewerElement = useRef<HTMLDivElement>(null);
  const current = useRef<PDFViewer | null>(null);
  const directionModes = useRef<{
    VERTICAL: number;
    HORIZONTAL: number;
  } | null>(null);
  const lastReported = useRef(page);
  const initialPage = useRef(page);
  const onPageRef = useRef(onPage);
  onPageRef.current = onPage;
  const [ready, setReady] = useState(false);
  // Counts the page texts drawn. Zooming draws a page again, which drops its mark.
  const [textDrawn, setTextDrawn] = useState(0);
  const passageShown = useRef(false);
  const [error, setError] = useState("");
  const [horizontal, setHorizontal] = useState(false);
  const [scale, setScale] = useState("page-width");
  const [render, setRender] = useState(() => emptyPdfRender());
  const [slow, setSlow] = useState(false);
  // Stop holds back new pages without ending the viewer, so drawn pages stay.
  const stopped = useRef(false);
  const activePage = useRef<number | null>(null);
  // A page reset by Stop must not report itself drawn if its task resolves late.
  const abandoned = useRef<number | null>(null);
  const phase = pdfRenderPhase(render);
  activePage.current = render.active;

  useEffect(() => {
    if (phase !== "rendering") {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_PAGE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let destroy: (() => Promise<void>) | undefined;
    let viewer: PDFViewer | undefined;
    let observer: ResizeObserver | undefined;
    async function load() {
      try {
        // The viewer module reads the PDF.js API from the global set by this import.
        const pdfjs = await import("pdfjs-dist");
        const { EventBus, PDFLinkService, PDFViewer, ScrollMode } =
          await import("pdfjs-dist/web/pdf_viewer.mjs");
        const data = await originalBytes(original);
        if (signal.aborted || !container.current || !viewerElement.current)
          return;
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        const task = pdfjs.getDocument({ data, useSystemFonts: true });
        destroy = () => task.destroy();
        task.onPassword = () => {
          void task.destroy();
        };
        const doc = await task.promise;
        if (signal.aborted) return;
        const eventBus = new EventBus();
        const linkService = new PDFLinkService({ eventBus });
        linkService.externalLinkEnabled = false;
        const options = {
          container: container.current,
          viewer: viewerElement.current,
          eventBus,
          linkService,
          abortSignal: signal,
          annotationMode: pdfjs.AnnotationMode.ENABLE,
          annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
          maxCanvasPixels: 4_194_304,
        };
        viewer = new PDFViewer(options);
        stopped.current = false;
        setRender(emptyPdfRender(doc.numPages));
        const gated = viewer as unknown as {
          forceRendering: (visible?: unknown) => boolean;
        };
        // forceRendering is pdf.js internal; if a later pdf.js renames it, the
        // viewer keeps working and only Stop loses its effect.
        if (typeof gated.forceRendering === "function") {
          const forceRendering = gated.forceRendering.bind(viewer);
          gated.forceRendering = (visible) =>
            stopped.current ? false : forceRendering(visible);
        }
        let settle: ReturnType<typeof setTimeout> | undefined;
        signal.addEventListener("abort", () => clearTimeout(settle), { once: true });
        eventBus.on(
          "pagerender",
          ({ pageNumber, isDetailView }: { pageNumber: number; isDetailView?: boolean }) => {
            if (isDetailView) return;
            clearTimeout(settle);
            setRender((state) => renderStarted(state, pageNumber));
          },
          { signal },
        );
        eventBus.on(
          "pagerendered",
          ({
            pageNumber,
            isDetailView,
            error,
          }: {
            pageNumber: number;
            isDetailView?: boolean;
            error?: unknown;
          }) => {
            if (isDetailView) return;
            if (abandoned.current === pageNumber) {
              abandoned.current = null;
              return;
            }
            clearTimeout(settle);
            settle = setTimeout(() => setRender(renderSettled), SETTLE_MS);
            setRender((state) =>
              renderFinished(
                state,
                pageNumber,
                error
                  ? error instanceof Error && error.message
                    ? error.message
                    : "The page could not be drawn."
                  : undefined,
              ),
            );
          },
          { signal },
        );
        eventBus.on("textlayerrendered", () => setTextDrawn((n) => n + 1), { signal });
        linkService.setViewer(viewer);
        linkService.setDocument(doc);
        directionModes.current = ScrollMode;
        eventBus.on(
          "pagesinit",
          () => {
            if (signal.aborted || !viewer) return;
            const initialized = viewer;
            // Data-URL originals have no short stable key, so they open at fit width.
            const remembered =
              (isRef(original) && readPdfZoom(original, PDF_MIN_ZOOM, PDF_MAX_ZOOM)) || "page-width";
            initialized.currentScaleValue = remembered;
            setScale(remembered);
            // The first layout can still contain estimated page heights.
            void initialized.pagesPromise.then(
              () => {
                if (signal.aborted) return;
                initialized.currentPageNumber = Math.min(
                  doc.numPages,
                  Math.max(1, initialPage.current),
                );
                current.current = initialized;
                if (container.current)
                  bindPdfGestures(
                    container.current,
                    initialized,
                    setScale,
                    signal,
                  );
                lastReported.current = initialized.currentPageNumber;
                onPageRef.current(initialized.currentPageNumber);
                setReady(true);
              },
              () => {
                /* The document load handler reports this error. */
              },
            );
          },
          { signal },
        );
        eventBus.on(
          "pagechanging",
          ({ pageNumber }: { pageNumber: number }) => {
            if (current.current !== viewer) return;
            lastReported.current = pageNumber;
            onPageRef.current(pageNumber);
          },
          { signal },
        );
        viewer.setDocument(doc);
        void viewer.pagesPromise?.catch(() => {
          if (!signal.aborted) setError("Couldn’t lay out the saved PDF.");
        });
        observer = new ResizeObserver(() => {
          if (!current.current) return;
          const fit = current.current.currentScaleValue;
          if (fit === "page-width" || fit === "page-fit")
            current.current.currentScaleValue = fit;
        });
        observer.observe(container.current);
      } catch {
        if (!signal.aborted)
          setError(
            "Couldn’t open the saved PDF. Try Reading text or download the original.",
          );
      }
    }
    void load();
    return () => {
      current.current = null;
      observer?.disconnect();
      viewer?.setDocument(null);
      controller.abort();
      void destroy?.().catch(() => {});
    };
  }, [original]);

  useEffect(() => {
    initialPage.current = page;
    const viewer = current.current;
    if (
      !viewer ||
      page === lastReported.current ||
      page === viewer.currentPageNumber
    )
      return;
    viewer.currentPageNumber = page;
  }, [page]);

  const passagePage = passage?.page, passageQuote = passage?.quote;
  useEffect(() => {
    passageShown.current = false;
    if (!passageQuote) return;
    // Moving the page yourself before the passage is drawn keeps you where you went.
    const moved = () => { passageShown.current = true; };
    const moves = ["wheel", "touchstart", "pointerdown", "keydown"];
    for (const move of moves) window.addEventListener(move, moved, { passive: true });
    return () => {
      for (const move of moves) window.removeEventListener(move, moved);
      CSS.highlights?.delete("cited-passage");
    };
  }, [passagePage, passageQuote]);
  useEffect(() => {
    const frame = container.current;
    if (!ready || !passageQuote || !frame) return;
    const layer = viewerElement.current?.querySelector<HTMLElement>(`.page[data-page-number="${passagePage}"] .textLayer`);
    const range = layer && passageRange(layer, passageQuote);
    if (!range) return;
    if (typeof Highlight === "function") CSS.highlights?.set("cited-passage", new Highlight(range));
    if (passageShown.current) return;
    passageShown.current = true;
    // First inside the PDF, then the window: in the middle when it fits, else from its first line, below the bar.
    const middle = (space: number) => Math.max(16, (space - range.getBoundingClientRect().height) / 2);
    frame.scrollTop += range.getBoundingClientRect().top - frame.getBoundingClientRect().top - middle(frame.clientHeight);
    const box = range.getBoundingClientRect();
    const bar = document.querySelector<HTMLElement>(".source-reading-controls")?.offsetHeight ?? 0;
    if (box.top < bar || box.bottom > innerHeight) window.scrollBy({ top: box.top - Math.max(bar + 16, middle(innerHeight)) });
  }, [ready, textDrawn, passagePage, passageQuote]);

  useEffect(() => {
    if (ready && isRef(original)) writePdfZoom(original, scale);
  }, [ready, original, scale]);

  function stopDrawing() {
    const viewer = current.current;
    stopped.current = true;
    const inFlight = activePage.current;
    // Abandon the page in flight; its half-built canvas would otherwise linger.
    // The active page may already be done; only a page still drawing is abandoned.
    const view = inFlight ? viewer?.getPageView(inFlight - 1) : undefined;
    if (view && view.renderingState !== RENDER_FINISHED) {
      abandoned.current = inFlight;
      view.reset();
    }
    setRender(stopRendering);
  }

  function drawTheRest() {
    stopped.current = false;
    abandoned.current = null;
    setRender(resumeRendering);
    current.current?.update();
  }

  function retry(failedPage: number) {
    const viewer = current.current;
    stopped.current = false;
    abandoned.current = null;
    setRender((state) => resumeRendering(retryPage(state, failedPage)));
    if (!viewer) return;
    viewer.getPageView(failedPage - 1)?.reset();
    viewer.currentPageNumber = failedPage;
    viewer.update();
  }

  function changeDirection(next: boolean) {
    const viewer = current.current;
    const modes = directionModes.current;
    if (!viewer || !modes) return;
    const activePage = viewer.currentPageNumber;
    viewer.scrollMode = next ? modes.HORIZONTAL : modes.VERTICAL;
    const nextScale = Number(scale) ? scale : next ? "page-fit" : "page-width";
    viewer.currentScaleValue = nextScale;
    viewer.currentPageNumber = activePage;
    setHorizontal(next);
    setScale(nextScale);
  }

  function changeZoom(next: string) {
    if (!current.current) return;
    current.current.currentScaleValue = next;
    setScale(next);
  }

  function stepZoom(direction: 1 | -1) {
    if (!current.current) return;
    changeZoom(String(nextZoom(zoomLevels, current.current.currentScale, direction, 1)));
  }
  const resetZoom = () => changeZoom(horizontal ? "page-fit" : "page-width");
  // Pinch is bound to the PDF viewport itself so it can keep the point under the pointer.
  useReaderZoom(container, (direction) => (direction ? stepZoom(direction) : resetZoom()), { pinch: false });

  function rotateClockwise() {
    const viewer = current.current;
    if (!viewer) return;
    const activePage = viewer.currentPageNumber;
    viewer.pagesRotation = (viewer.pagesRotation + 90) % 360;
    viewer.currentPageNumber = activePage;
  }

  return (
    <section className="pdf-original" aria-label="Original PDF">
      <div
        className="row wrap pdf-scroll-tools"
        role="group"
        aria-label="PDF zoom and layout"
      >
        <button
          disabled={
            !ready || (Number(scale) > 0 && Number(scale) <= PDF_MIN_ZOOM)
          }
          aria-label="Zoom out"
          onClick={() => stepZoom(-1)}
        >
          −
        </button>
        <label>
          Zoom
          <select
            aria-label="Zoom"
            disabled={!ready}
            value={scale}
            onChange={(event) => changeZoom(event.target.value)}
          >
            <option value="page-width">Fit width</option>
            <option value="page-fit">Fit page</option>
            {Number(scale) > 0 && !zoomLevels.includes(Number(scale)) && (
              <option value={scale}>{Math.round(Number(scale) * 100)}%</option>
            )}
            {zoomLevels.map((level) => (
              <option key={level} value={level}>
                {Math.round(level * 100)}%
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!ready || Number(scale) >= PDF_MAX_ZOOM}
          aria-label="Zoom in"
          onClick={() => stepZoom(1)}
        >
          +
        </button>
        <details className="reader-more" ref={dismissOnOutside}>
          <summary>Page layout</summary>
          <div className="row wrap">
        <button
          disabled={!ready}
          aria-pressed={!horizontal}
          onClick={() => changeDirection(false)}
        >
          Vertical scroll
        </button>
        <button
          disabled={!ready}
          aria-pressed={horizontal}
          onClick={() => changeDirection(true)}
        >
          Horizontal scroll
        </button>
        <button disabled={!ready} onClick={rotateClockwise}>
          Rotate
        </button>
          </div>
        </details>
      </div>
      <PdfRenderStatus
        state={render}
        slow={slow}
        hasText={hasText}
        onStop={stopDrawing}
        onResume={drawTheRest}
        onRetry={retry}
        onReadText={() => onReadText?.()}
      />
      {error && <p role="alert">{error}</p>}
      {!ready && !error && <p role="status">Opening original PDF…</p>}
      <div className="pdf-scroll-frame" hidden={!!error}>
        <div
          className="pdf-scroll-viewport"
          ref={container}
          tabIndex={0}
          aria-label="Scrollable PDF pages"
          aria-description="Pinch to zoom. Scroll in either direction to pan. Use plus and minus to zoom, or zero to reset; add Command or Control to use them from anywhere."
          onKeyDown={(event) => {
            if (
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.target !== event.currentTarget
            )
              return;
            if (event.key === "+" || event.key === "=") stepZoom(1);
            else if (event.key === "-") stepZoom(-1);
            else if (event.key === "0") resetZoom();
            else return;
            event.preventDefault();
          }}
        >
          <div ref={viewerElement} className="pdfViewer" />
        </div>
      </div>
    </section>
  );
}

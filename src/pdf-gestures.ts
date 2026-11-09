import type { PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";

export const PDF_MIN_ZOOM = 0.5;
export const PDF_MAX_ZOOM = 3;

type Point = [number, number];
type MagnifyEvent = MouseEvent & { scale: number };

const clampZoom = (scale: number) =>
  Math.min(PDF_MAX_ZOOM, Math.max(PDF_MIN_ZOOM, scale));

export function bindPdfGestures(
  viewport: HTMLElement,
  viewer: PDFViewer,
  reportScale: (scale: string) => void,
  signal: AbortSignal,
) {
  const options = { passive: false, signal };
  let gesture: { startScale: number; origin: Point } | undefined;
  let pending: { scale: number; origin: Point } | undefined;
  let wheelScale: number | undefined;
  let wheelTime = -Infinity;
  let wheelAppliedScale: number | undefined;
  let frame = 0;

  function apply() {
    frame = 0;
    if (!pending) return;
    const { scale, origin } = pending;
    pending = undefined;
    const previous = viewer.currentScale;
    const next = Math.round(clampZoom(scale) * 100) / 100;
    if (Math.abs(next - previous) < 0.005) return;

    const [x, y] = origin;
    const bounds = viewport.getBoundingClientRect();
    const pageAt = (px: number, py: number) => {
      const page = document
        .elementFromPoint(px, py)
        ?.closest(".pdfViewer .page");
      return page && viewport.contains(page) ? page : undefined;
    };
    // Use page coordinates when possible. A page that fits may be centered
    // before the zoom and flush left afterward, so viewport math alone drifts.
    const page = pageAt(x, y) ?? pageAt(bounds.x + bounds.width / 2, y);
    const before = page?.getBoundingClientRect();
    viewer.updateScale({
      scaleFactor: next / previous,
      drawingDelay: 100,
      origin: page ? undefined : origin,
    });
    if (page && before?.width && before.height) {
      const after = page.getBoundingClientRect();
      viewport.scrollBy({
        left: after.left + ((x - before.left) / before.width) * after.width - x,
        top: after.top + ((y - before.top) / before.height) * after.height - y,
        behavior: "instant",
      });
      viewer.update();
    }
    wheelAppliedScale = viewer.currentScale;
    reportScale(viewer.currentScaleValue);
  }

  function queue(scale: number, origin: Point) {
    if (!Number.isFinite(scale) || scale <= 0) return;
    pending = { scale, origin };
    if (!frame) frame = requestAnimationFrame(apply);
  }

  function clear() {
    gesture = pending = undefined;
    wheelScale = undefined;
    wheelTime = -Infinity;
    cancelAnimationFrame(frame);
    frame = 0;
  }

  viewport.addEventListener(
    "gesturestart",
    (event) => {
      const { clientX, clientY } = event as MagnifyEvent;
      const rect = viewport.getBoundingClientRect();
      const origin: Point =
        Number.isFinite(clientX) && Number.isFinite(clientY)
          ? [clientX, clientY]
          : [rect.x + rect.width / 2, rect.y + rect.height / 2];
      event.preventDefault();
      clear();
      gesture = { startScale: viewer.currentScale, origin };
    },
    options,
  );
  window.addEventListener(
    "gesturechange",
    (event) => {
      if (!gesture) return;
      event.preventDefault();
      queue(gesture.startScale * (event as MagnifyEvent).scale, gesture.origin);
    },
    options,
  );
  window.addEventListener(
    "gestureend",
    (event) => {
      if (!gesture) return;
      event.preventDefault();
      gesture = undefined;
    },
    options,
  );
  viewport.addEventListener(
    "wheel",
    (event) => {
      // Unmodified wheel events retain native momentum and both scroll axes.
      if (
        !event.ctrlKey ||
        event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL ||
        !event.deltaY ||
        event.deltaX ||
        !event.cancelable
      )
        return;
      event.preventDefault();
      if (gesture) return;
      if (
        wheelScale === undefined ||
        event.timeStamp - wheelTime > 160 ||
        (wheelAppliedScale !== undefined &&
          wheelAppliedScale !== viewer.currentScale)
      ) {
        wheelScale = viewer.currentScale;
        wheelAppliedScale = viewer.currentScale;
      }
      wheelTime = event.timeStamp;
      wheelScale = clampZoom(wheelScale * Math.exp(-event.deltaY / 100));
      queue(wheelScale, [event.clientX, event.clientY]);
    },
    options,
  );
  window.addEventListener("blur", clear, { signal });
  signal.addEventListener("abort", clear, { once: true });
}

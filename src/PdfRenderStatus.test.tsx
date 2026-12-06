import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PdfRenderStatus } from "./PdfRenderStatus";
import {
  emptyPdfRender,
  renderFinished,
  renderStarted,
  stopRendering,
} from "./pdf-render-state";

const noop = () => {};
const view = (state = emptyPdfRender(40), slow = true, hasText = true) =>
  renderToStaticMarkup(
    <PdfRenderStatus
      state={state}
      slow={slow}
      hasText={hasText}
      onStop={noop}
      onResume={noop}
      onRetry={noop}
      onReadText={noop}
    />,
  );

describe("PdfRenderStatus", () => {
  it("mounts the live region empty with no buttons when idle", () => {
    const html = view();
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toMatch(/<p[^>]*role="status"[^>]*><\/p>/);
    expect(html).not.toContain("<button");
  });

  it("shows progress and Stop while a slow page draws", () => {
    const html = view(renderStarted(emptyPdfRender(40), 3));
    expect(html).toContain("Rendering page 3 of 40.");
    expect(html).toContain("Stop rendering");
    expect(html).toContain("data-tip=");
  });

  it("offers no Stop for a quick page", () => {
    expect(view(renderStarted(emptyPdfRender(40), 3), false)).not.toContain("Stop rendering");
  });

  it("after Stop reports the drawn count and offers Render the rest and the text", () => {
    const stopped = stopRendering(renderFinished(emptyPdfRender(40), 1));
    const html = view(stopped);
    expect(html).toContain("Stopped. 1 of 40 pages drawn.");
    expect(html).toContain("Render the rest");
    expect(html).toContain("Read extracted text");
    expect(html).not.toContain("Stop rendering");
  });

  it("says so when no text exists", () => {
    const html = view(stopRendering(emptyPdfRender(40)), true, false);
    expect(html).toContain("no extracted text");
    expect(html).not.toContain("Read extracted text");
  });

  it("names a failed page with its own retry and keeps the rest", () => {
    const state = renderFinished(renderFinished(emptyPdfRender(40), 1), 7, "bad font");
    const html = view(state);
    expect(html).toContain("Page 7 could not be drawn.");
    expect(html).toContain("Retry page 7");
    expect(html).toContain("Read extracted text");
  });
});

import { describe, expect, it } from "vitest";
import {
  emptyPdfRender,
  failedPages,
  pdfRenderPhase,
  pdfRenderStatusText,
  renderFinished,
  renderSettled,
  renderStarted,
  resumeRendering,
  retryPage,
  stopRendering,
} from "./pdf-render-state";

describe("pdf render state", () => {
  it("is idle and silent before anything draws", () => {
    const state = emptyPdfRender(40);
    expect(pdfRenderPhase(state)).toBe("idle");
    expect(pdfRenderStatusText(state)).toBe("");
  });

  it("names the page in flight and keeps drawn pages sorted and unique", () => {
    let state = emptyPdfRender(40);
    state = renderStarted(state, 2);
    state = renderFinished(state, 2);
    state = renderStarted(state, 1);
    expect(pdfRenderStatusText(state)).toBe("Rendering page 1 of 40.");
    state = renderFinished(renderFinished(state, 1), 1);
    expect(state.drawn).toEqual([1, 2]);
    expect(pdfRenderPhase(state)).toBe("rendering");
    state = renderSettled(state);
    expect(state.active).toBeNull();
    expect(pdfRenderPhase(state)).toBe("idle");
  });

  it("stays quiet about a quick page until it is slow", () => {
    const state = renderStarted(emptyPdfRender(5), 3);
    expect(pdfRenderPhase(state)).toBe("rendering");
    expect(pdfRenderStatusText(state, false)).toBe("");
  });

  it("stop keeps drawn pages, drops the page in flight and ignores new starts", () => {
    let state = renderFinished(renderStarted(emptyPdfRender(40), 1), 1);
    state = renderStarted(state, 2);
    state = stopRendering(state);
    expect(state.drawn).toEqual([1]);
    expect(state.active).toBeNull();
    expect(pdfRenderStatusText(state)).toBe("Stopped. 1 of 40 pages drawn.");
    expect(renderStarted(state, 3)).toBe(state);
    expect(pdfRenderStatusText({ ...state, drawn: [] })).toBe("Stopped. 0 of 40 pages drawn.");
  });

  it("resume clears the stop and keeps what was drawn", () => {
    const stopped = stopRendering(renderFinished(emptyPdfRender(10), 4));
    const resumed = resumeRendering(stopped);
    expect(resumed.stopped).toBe(false);
    expect(resumed.drawn).toEqual([4]);
    expect(resumeRendering(resumed)).toBe(resumed);
  });

  it("a failed page is named, is not counted as drawn, and leaves the rest", () => {
    let state = renderFinished(emptyPdfRender(12), 1);
    state = renderFinished(renderStarted(state, 7), 7, "bad font");
    state = renderSettled(renderFinished(state, 8));
    expect(state.drawn).toEqual([1, 8]);
    expect(failedPages(state)).toEqual([7]);
    expect(pdfRenderStatusText(state)).toBe("Page 7 could not be drawn.");
    state = renderFinished(state, 3, "bad image");
    expect(pdfRenderStatusText(state)).toBe("Pages 3, 7 could not be drawn.");
  });

  it("retry clears that failure only, and a later success keeps it cleared", () => {
    let state = renderFinished(renderFinished(emptyPdfRender(12), 7, "x"), 9, "y");
    state = retryPage(state, 7);
    expect(failedPages(state)).toEqual([9]);
    state = renderFinished(renderStarted(state, 7), 7);
    expect(state.drawn).toEqual([7]);
    expect(retryPage(state, 5)).toBe(state);
  });

  it("ignores pages outside the document", () => {
    const state = emptyPdfRender(3);
    expect(renderStarted(state, 4)).toBe(state);
    expect(renderFinished(state, 0)).toBe(state);
  });

  it("says one page, not 1 pages", () => {
    expect(pdfRenderStatusText(stopRendering(emptyPdfRender(1)))).toBe("Stopped. 0 of 1 page drawn.");
  });
});

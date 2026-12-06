// Pure state for the original-PDF view. The viewer draws pages on demand, so this
// tracks which pages have been drawn, which one is in flight, whether the learner
// stopped drawing, and which pages failed. It stores nothing.

export type PdfRenderState = {
  total: number;
  /** Page numbers drawn so far, ascending and unique. */
  drawn: readonly number[];
  /** The page most recently started, until the queue settles. */
  active: number | null;
  stopped: boolean;
  /** Failed pages and the reason, by page number. */
  failed: Readonly<Record<number, string>>;
};

export type PdfRenderPhase = "idle" | "rendering" | "stopped";

export const emptyPdfRender = (total = 0): PdfRenderState => ({
  total,
  drawn: [],
  active: null,
  stopped: false,
  failed: {},
});

const inRange = (state: PdfRenderState, page: number) =>
  Number.isInteger(page) && page >= 1 && page <= state.total;

export function renderStarted(state: PdfRenderState, page: number): PdfRenderState {
  if (!inRange(state, page) || state.stopped) return state;
  const { [page]: _cleared, ...failed } = state.failed;
  return { ...state, active: page, failed };
}

export function renderFinished(
  state: PdfRenderState,
  page: number,
  error?: string,
): PdfRenderState {
  if (!inRange(state, page)) return state;
  // `active` stays until renderSettled, so the status does not flicker between pages.
  if (error) {
    return {
      ...state,
      drawn: state.drawn.filter((n) => n !== page),
      failed: { ...state.failed, [page]: error },
    };
  }
  const { [page]: _cleared, ...failed } = state.failed;
  const drawn = state.drawn.includes(page)
    ? state.drawn
    : [...state.drawn, page].sort((a, b) => a - b);
  return { ...state, drawn, failed };
}

/** Called once no page has started for a moment: the queue is idle. */
export const renderSettled = (state: PdfRenderState): PdfRenderState =>
  state.active === null ? state : { ...state, active: null };

/** Stop keeps drawn pages. The page in flight is abandoned, not counted. */
export const stopRendering = (state: PdfRenderState): PdfRenderState =>
  state.stopped ? state : { ...state, stopped: true, active: null };

export const resumeRendering = (state: PdfRenderState): PdfRenderState =>
  state.stopped ? { ...state, stopped: false } : state;

/** Clears one page's failure so it can be drawn again. */
export function retryPage(state: PdfRenderState, page: number): PdfRenderState {
  if (!(page in state.failed)) return state;
  const { [page]: _cleared, ...failed } = state.failed;
  return { ...state, failed };
}

export const failedPages = (state: PdfRenderState): number[] =>
  Object.keys(state.failed)
    .map(Number)
    .sort((a, b) => a - b);

export const pdfRenderPhase = (state: PdfRenderState): PdfRenderPhase =>
  state.stopped ? "stopped" : state.active !== null ? "rendering" : "idle";

const pages = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/** The sentence for the polite live region. Empty when there is nothing to say. */
export function pdfRenderStatusText(state: PdfRenderState, slow = true): string {
  const failed = failedPages(state);
  const lost = failed.length
    ? failed.length === 1
      ? `Page ${failed[0]} could not be drawn.`
      : `Pages ${failed.join(", ")} could not be drawn.`
    : "";
  const phase = pdfRenderPhase(state);
  if (phase === "stopped") {
    return `Stopped. ${state.drawn.length} of ${pages(state.total)} drawn. ${lost}`.trim();
  }
  if (phase === "rendering" && slow) {
    return `Rendering page ${state.active} of ${state.total}. ${lost}`.trim();
  }
  return lost;
}

import {
  failedPages,
  pdfRenderPhase,
  pdfRenderStatusText,
  type PdfRenderState,
} from "./pdf-render-state";

/**
 * Progress, Stop, Render the rest, page retries and the text fallback for the
 * original-PDF view. The status line is a polite live region that is always
 * mounted and empty until there is something to say.
 */
export function PdfRenderStatus({
  state,
  slow,
  hasText,
  onStop,
  onResume,
  onRetry,
  onReadText,
}: {
  state: PdfRenderState;
  /** True once a page has taken long enough to be worth announcing. */
  slow: boolean;
  /** Whether the saved source has extracted text to fall back to. */
  hasText: boolean;
  onStop: () => void;
  onResume: () => void;
  onRetry: (page: number) => void;
  onReadText: () => void;
}) {
  const phase = pdfRenderPhase(state);
  const failed = failedPages(state);
  const showStop = phase === "rendering" && slow;
  const showFallback = phase === "stopped" || failed.length > 0;
  return (
    <div className="pdf-render-status" data-phase={phase}>
      <p role="status" aria-live="polite" className="muted small">
        {pdfRenderStatusText(state, slow)}
      </p>
      {(showStop || phase === "stopped" || failed.length > 0) && (
        <div className="row wrap">
          {showStop && (
            <button
              data-tip="Stops drawing more pages. Pages already drawn stay."
              onClick={onStop}
            >
              Stop rendering
            </button>
          )}
          {phase === "stopped" && (
            <button
              data-tip="Draws the pages that were left undrawn, starting where you stopped."
              onClick={onResume}
            >
              Render the rest
            </button>
          )}
          {failed.map((page) => (
            <button
              key={page}
              data-tip={`Draws page ${page} again. ${state.failed[page]}`}
              onClick={() => onRetry(page)}
            >
              Retry page {page}
            </button>
          ))}
          {showFallback &&
            (hasText ? (
              <button
                data-tip="Switches to the text extracted from this PDF. The original stays saved."
                onClick={onReadText}
              >
                Read extracted text
              </button>
            ) : (
              <span className="muted small">
                This PDF has no extracted text to read instead.
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

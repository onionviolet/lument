import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  SLOW_MS,
  createExportJob,
  exportStatusText,
  isBusy,
  showCancel,
  type ExportJob,
} from "./export-job";

/** A job owned by one component. Shared jobs (the backup) are module-level instead. */
export function useExportJob(options?: Parameters<typeof createExportJob>[0]) {
  const [job] = useState(() => createExportJob(options));
  return job;
}

/** True while the job prepares or saves; the main button uses it for aria-disabled. */
export function useExportBusy(job: ExportJob) {
  return isBusy(useSyncExternalStore(job.subscribe, job.getState, job.getState));
}

/**
 * Progress, Cancel, and the failure path for one save-a-file job. The status line is a
 * polite live region that is always mounted and empty until there is something to say.
 * Cancel appears only for a job that supports it and has run past SLOW_MS. Failures and
 * cancels offer Try again; a failed desktop save can also offer Download instead.
 */
export function ExportStatus({
  job,
  label,
  cancellable = false,
  onRetry,
  onDownloadInstead,
  canDownloadInstead,
  doneForMs = 8000,
}: {
  job: ExportJob;
  /** What is being saved, for example "backup". Names the Cancel button. */
  label: string;
  cancellable?: boolean;
  /** Runs the same action as the main button with current data. Defaults to the last task. */
  onRetry?: () => void;
  onDownloadInstead?: () => void;
  canDownloadInstead?: () => boolean;
  /** A finished message clears itself after this long. */
  doneForMs?: number;
}) {
  const state = useSyncExternalStore(job.subscribe, job.getState, job.getState);
  const [, setTick] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!cancellable || state.phase !== "preparing") return;
    const wait = Math.max(0, SLOW_MS - (Date.now() - state.startedAt)) + 5;
    const timer = setTimeout(() => setTick((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [cancellable, state]);

  useEffect(() => {
    if (state.phase !== "done") return;
    const timer = setTimeout(() => job.dismiss(), doneForMs);
    return () => clearTimeout(timer);
  }, [job, state, doneForMs]);

  const cancel = showCancel(state, Date.now(), cancellable);
  const retry = state.phase === "failed" || state.phase === "cancelled";
  const instead = state.phase === "failed" && !!onDownloadInstead && !!canDownloadInstead?.();
  return (
    <div className="export-status" data-phase={state.phase} ref={box}>
      <p role="status" aria-live="polite" className="muted small">
        {exportStatusText(state, label)}
      </p>
      {(cancel || retry) && (
        <div className="row wrap">
          {cancel && (
            <button
              data-tip="Stops preparing the file. Nothing is saved."
              onClick={() => {
                job.cancel();
                requestAnimationFrame(() => box.current?.querySelector("button")?.focus());
              }}
            >
              Cancel {label}
            </button>
          )}
          {retry && (
            <button
              data-tip={`Runs the ${label} again from the start.`}
              onClick={() => (onRetry ? onRetry() : void job.retry())}
            >
              Try again
            </button>
          )}
          {instead && (
            <button
              data-tip="Saves the file through the browser's download instead of the save dialog."
              onClick={onDownloadInstead}
            >
              Download instead
            </button>
          )}
        </div>
      )}
    </div>
  );
}

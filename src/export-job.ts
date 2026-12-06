// In-app state for a save-a-file job (complete backup, progress report, Anki file, answer
// review CSV). The state is plain data; the controller owns one job at a time, ignores a
// second press while one runs, lets a slow job be cancelled and keeps a late result from an
// old run from overwriting a newer one. It stores nothing and touches no files itself.

export type ExportJobState =
  | { phase: "idle" }
  | { phase: "preparing"; startedAt: number; step?: string }
  | { phase: "saving"; startedAt: number }
  | { phase: "done"; message: string }
  | { phase: "failed"; message: string }
  | { phase: "cancelled"; message: string };

export type ExportOutcome =
  | { kind: "done"; message: string }
  | { kind: "cancelled"; message: string }
  | { kind: "failed"; message: string };

export interface ExportJobContext {
  /** Aborted when the learner cancels. Long steps check it between pieces of work. */
  signal: AbortSignal;
  /** Replaces the preparing text, for example "Packing 120 of 400 files". */
  step: (text: string) => void;
  /** Marks the hand-over to the save dialog or download. Cancel is no longer offered. */
  saving: () => void;
}

export type ExportTask = (ctx: ExportJobContext) => Promise<ExportOutcome>;

/** A job that finishes inside this window never shows Cancel. */
export const SLOW_MS = 300;

export const isBusy = (s: ExportJobState) => s.phase === "preparing" || s.phase === "saving";

/** Cancel is offered only for a cancellable job that is still preparing and has run past SLOW_MS. */
export const showCancel = (s: ExportJobState, now: number, cancellable: boolean) =>
  cancellable && s.phase === "preparing" && now - s.startedAt >= SLOW_MS;

export function exportStatusText(s: ExportJobState, label: string): string {
  switch (s.phase) {
    case "idle":
      return "";
    case "preparing":
      return s.step ?? `Preparing ${label}…`;
    case "saving":
      return `Saving ${label}…`;
    default:
      return s.message;
  }
}

export const isAbort = (e: unknown) =>
  !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";

/** Lets the "preparing" state paint before synchronous work starts. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 50);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(done, 0));
    else setTimeout(done, 0);
  });
}

export interface ExportJob {
  getState: () => ExportJobState;
  subscribe: (listener: () => void) => () => void;
  /** Starts the task. While a job runs this returns the running job's result instead. */
  run: (task: ExportTask) => Promise<ExportOutcome["kind"]>;
  /** Runs the last task again after a failure or cancel. Does nothing while a job runs. */
  retry: () => Promise<ExportOutcome["kind"] | undefined>;
  /** Aborts a job that is still preparing. A job that is saving cannot be cancelled. */
  cancel: () => void;
  /** Clears a finished message. Does nothing while a job runs. */
  dismiss: () => void;
}

export function createExportJob(options: {
  cancelledMessage?: string;
  now?: () => number;
} = {}): ExportJob {
  const now = options.now ?? Date.now;
  const cancelledMessage = options.cancelledMessage ?? "Cancelled. Nothing was saved.";
  let state: ExportJobState = { phase: "idle" };
  let runId = 0;
  let abort: AbortController | undefined;
  let running: Promise<ExportOutcome["kind"]> | undefined;
  let last: ExportTask | undefined;
  const listeners = new Set<() => void>();
  const set = (next: ExportJobState) => {
    state = next;
    for (const l of [...listeners]) l();
  };

  function run(task: ExportTask) {
    if (isBusy(state) && running) return running;
    const id = ++runId;
    const ac = new AbortController();
    abort = ac;
    last = task;
    const live = () => id === runId && !ac.signal.aborted;
    set({ phase: "preparing", startedAt: now() });
    const ctx: ExportJobContext = {
      signal: ac.signal,
      step: (text) => {
        if (live() && state.phase === "preparing") set({ ...state, step: text });
      },
      saving: () => {
        if (live() && state.phase === "preparing") set({ phase: "saving", startedAt: state.startedAt });
      },
    };
    const finish = (outcome: ExportOutcome) => {
      if (!live()) return "cancelled" as const; // a late result from a cancelled or replaced run
      set({ phase: outcome.kind, message: outcome.message });
      return outcome.kind;
    };
    const p: Promise<ExportOutcome["kind"]> = (async () => {
      try {
        await nextFrame();
        if (!live()) return "cancelled";
        return finish(await task(ctx));
      } catch (e) {
        if (isAbort(e) || ac.signal.aborted) return finish({ kind: "cancelled", message: cancelledMessage });
        return finish({ kind: "failed", message: (e as Error)?.message || "Something went wrong." });
      }
    })().finally(() => {
      if (running === p) running = undefined;
    });
    running = p;
    return p;
  }

  return {
    getState: () => state,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    run,
    retry: async () => (!isBusy(state) && last ? run(last) : undefined),
    cancel: () => {
      if (state.phase !== "preparing") return;
      runId++; // later results from this run are dropped
      abort?.abort();
      running = undefined;
      set({ phase: "cancelled", message: cancelledMessage });
    },
    dismiss: () => {
      if (!isBusy(state) && state.phase !== "idle") set({ phase: "idle" });
    },
  };
}

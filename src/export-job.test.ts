import { describe, expect, it } from "vitest";
import {
  SLOW_MS,
  createExportJob,
  exportStatusText,
  isBusy,
  showCancel,
  type ExportJobState,
  type ExportOutcome,
  type ExportTask,
} from "./export-job";

const gate = () => {
  let open!: (o?: ExportOutcome) => void;
  const promise = new Promise<ExportOutcome | undefined>((r) => (open = r));
  return { promise, open };
};
const done: ExportOutcome = { kind: "done", message: "Saved." };
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("status text", () => {
  it("is empty when idle so the live region mounts empty", () => {
    expect(exportStatusText({ phase: "idle" }, "backup")).toBe("");
  });
  it("names the step, then the save, then the outcome message", () => {
    expect(exportStatusText({ phase: "preparing", startedAt: 0 }, "backup")).toBe("Preparing backup…");
    expect(exportStatusText({ phase: "preparing", startedAt: 0, step: "Packing 120 of 400 files" }, "backup")).toBe("Packing 120 of 400 files");
    expect(exportStatusText({ phase: "saving", startedAt: 0 }, "backup")).toBe("Saving backup…");
    expect(exportStatusText({ phase: "failed", message: "Disk full." }, "backup")).toBe("Disk full.");
  });
});

describe("Cancel", () => {
  const preparing: ExportJobState = { phase: "preparing", startedAt: 1000 };
  it("is never shown for a quick job, a saving job or a job that is not cancellable", () => {
    expect(showCancel(preparing, 1000 + SLOW_MS - 1, true)).toBe(false);
    expect(showCancel(preparing, 1000 + SLOW_MS, true)).toBe(true);
    expect(showCancel(preparing, 5000, false)).toBe(false);
    expect(showCancel({ phase: "saving", startedAt: 1000 }, 5000, true)).toBe(false);
    expect(showCancel({ phase: "failed", message: "x" }, 5000, true)).toBe(false);
  });
});

describe("export job", () => {
  it("runs preparing, saving, done in order", async () => {
    const job = createExportJob();
    const seen: string[] = [];
    job.subscribe(() => seen.push(job.getState().phase));
    const g = gate();
    const p = job.run(async (ctx) => {
      ctx.step("Packing 1 of 2 files");
      ctx.saving();
      return (await g.promise) ?? done;
    });
    await tick();
    expect(job.getState()).toMatchObject({ phase: "saving" });
    g.open(done);
    expect(await p).toBe("done");
    expect(seen).toEqual(["preparing", "preparing", "saving", "done"]);
    expect(job.getState()).toEqual({ phase: "done", message: "Saved." });
  });

  it("ignores a second press while a job runs and returns the running job", async () => {
    const job = createExportJob();
    const g = gate();
    let starts = 0;
    const task: ExportTask = async () => {
      starts++;
      return (await g.promise) ?? done;
    };
    const first = job.run(task);
    const second = job.run(task);
    expect(isBusy(job.getState())).toBe(true);
    g.open(done);
    expect(await first).toBe("done");
    expect(await second).toBe("done");
    expect(starts).toBe(1);
  });

  it("turns a thrown error into a failed state with its message and can retry", async () => {
    const job = createExportJob();
    let n = 0;
    const task: ExportTask = async () => {
      if (n++ === 0) throw new Error("The disk is full.");
      return done;
    };
    expect(await job.run(task)).toBe("failed");
    expect(job.getState()).toEqual({ phase: "failed", message: "The disk is full." });
    expect(await job.retry()).toBe("done");
    expect(n).toBe(2);
  });

  it("reports a returned cancelled outcome (dismissed save dialog) as cancelled, not failed", async () => {
    const job = createExportJob();
    expect(await job.run(async () => ({ kind: "cancelled", message: "Save cancelled." }))).toBe("cancelled");
    expect(job.getState()).toEqual({ phase: "cancelled", message: "Save cancelled." });
  });

  it("cancel aborts the signal, shows cancelled at once and drops the late result", async () => {
    const job = createExportJob({ cancelledMessage: "Backup cancelled. Nothing was saved." });
    const g = gate();
    let aborted = false;
    const p = job.run(async (ctx) => {
      ctx.signal.addEventListener("abort", () => (aborted = true));
      return (await g.promise) ?? done;
    });
    await tick();
    job.cancel();
    expect(aborted).toBe(true);
    expect(job.getState()).toEqual({ phase: "cancelled", message: "Backup cancelled. Nothing was saved." });
    g.open(done); // the old task finishes anyway
    expect(await p).toBe("cancelled");
    expect(job.getState().phase).toBe("cancelled");
  });

  it("a cancelled run's late result cannot overwrite a newer run", async () => {
    const job = createExportJob();
    const oldGate = gate();
    const newGate = gate();
    const old = job.run(async () => (await oldGate.promise) ?? done);
    await tick();
    job.cancel();
    const fresh = job.run(async (ctx) => {
      ctx.step("Packing 3 of 9 files");
      return (await newGate.promise) ?? { kind: "done", message: "New run." };
    });
    await tick();
    oldGate.open({ kind: "failed", message: "Old run failed." });
    expect(await old).toBe("cancelled");
    expect(job.getState()).toMatchObject({ phase: "preparing", step: "Packing 3 of 9 files" });
    newGate.open();
    expect(await fresh).toBe("done");
    expect(job.getState()).toEqual({ phase: "done", message: "New run." });
  });

  it("an old run's step and saving calls are ignored after a cancel", async () => {
    const job = createExportJob();
    let late!: () => void;
    const g = gate();
    job.run(async (ctx) => {
      late = () => {
        ctx.step("stale step");
        ctx.saving();
      };
      return (await g.promise) ?? done;
    });
    await tick();
    job.cancel();
    late();
    expect(job.getState().phase).toBe("cancelled");
  });

  it("cannot cancel once saving, and dismiss clears only a finished message", async () => {
    const job = createExportJob();
    const g = gate();
    const p = job.run(async (ctx) => {
      ctx.saving();
      return (await g.promise) ?? done;
    });
    await tick();
    job.cancel();
    job.dismiss();
    expect(job.getState().phase).toBe("saving");
    g.open(done);
    await p;
    job.dismiss();
    expect(job.getState()).toEqual({ phase: "idle" });
  });

  it("starts a new job after a failure without a reload", async () => {
    const job = createExportJob();
    await job.run(async () => ({ kind: "failed", message: "No." }));
    expect(await job.run(async () => done)).toBe("done");
  });
});

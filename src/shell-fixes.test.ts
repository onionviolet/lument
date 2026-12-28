import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { blank } from "./model";
const demo = () => blank();
import { backupJob, canDownloadBackupInstead, downloadCompleteBackup, type BackupDeps } from "./backup-now";
import { quizInProgress } from "./quiz-chrome";

const deps = (saved: "saved" | "dismissed", missing: string[] = []) => {
  backupJob.dismiss();
  const d = {
    exportBackup: vi.fn(async (..._args: unknown[]) => ({ name: "lumen-backup.lumen.zip", blob: new Blob(["x"]), missing })),
    save: vi.fn(async (..._args: unknown[]): Promise<"saved" | "dismissed"> => saved),
    recordBackup: vi.fn(),
    confirmed: vi.fn(() => true),
    isLatest: vi.fn(async () => true),
  };
  return { d, typed: d as unknown as BackupDeps };
};

describe("header", () => {
  it("has no Create set button; the palette offers it instead", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    const header = app.slice(app.indexOf('<header className="app-header">'), app.indexOf("</header>"));
    expect(header).not.toMatch(/Create set/);
    expect(readFileSync("src/palette-entries.ts", "utf8")).toMatch(/label: "Create set"/);
  });
  it("save bar Back up uses the shared export, not a Settings detour", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    const bar = app.slice(app.indexOf('className="strip-pill"'), app.indexOf("</StripEnd>", app.indexOf('className="strip-pill"')));
    expect(bar).toMatch(/downloadCompleteBackup/);
    expect(bar).not.toMatch(/go\("settings"\)/);
    expect(readFileSync("src/SettingsPage.tsx", "utf8")).toMatch(/downloadCompleteBackup/);
  });
});

describe("downloadCompleteBackup", () => {
  it("exports, saves under the export name and records the backup", async () => {
    const { d, typed } = deps("saved");
    expect(await downloadCompleteBackup(demo(), typed)).toBe(true);
    expect(d.save).toHaveBeenCalledWith("lumen-backup.lumen.zip", expect.any(Blob));
    expect(d.recordBackup).toHaveBeenCalledOnce();
    expect(backupJob.getState()).toEqual({ phase: "done", message: "Backup downloaded with all media." });
  });
  it("does not record a dismissed save dialog and reports it as cancelled", async () => {
    const { d, typed } = deps("dismissed");
    expect(await downloadCompleteBackup(demo(), typed)).toBe(false);
    expect(d.recordBackup).not.toHaveBeenCalled();
    expect(backupJob.getState()).toMatchObject({ phase: "cancelled", message: expect.stringContaining("No new backup was recorded") });
  });
  it("doesn't count a browser download, which may have been cancelled", async () => {
    const { d, typed } = deps("saved"); d.confirmed.mockReturnValue(false);
    await downloadCompleteBackup(demo(), typed);
    expect(d.recordBackup).toHaveBeenCalledWith([], "unconfirmed");
    expect(backupJob.getState()).toMatchObject({ phase: "done", message: expect.stringMatching(/^Download started\. Lumen can't tell whether the file was kept, so check your Downloads folder\./) });
    expect(JSON.stringify(backupJob.getState())).not.toMatch(/with all media/);
  });
  it("doesn't count a backup from a window that may not have the newest work", async () => {
    const { d, typed } = deps("saved"); d.isLatest.mockResolvedValue(false);
    await downloadCompleteBackup(demo(), typed);
    expect(d.recordBackup).not.toHaveBeenCalled();
    expect(backupJob.getState()).toMatchObject({ message: expect.stringMatching(/another window has saved since.*Reload this window/) });
    expect(JSON.stringify(backupJob.getState())).not.toMatch(/with all media/);
  });
  it("reports missing media", async () => {
    const { typed } = deps("saved", ["a", "b"]);
    await downloadCompleteBackup(demo(), typed);
    expect(backupJob.getState()).toMatchObject({ phase: "done", message: expect.stringContaining("2 files could not be included") });
  });
  it("a write failure says what failed, records nothing and keeps the packed file for Download instead", async () => {
    const { d, typed } = deps("saved");
    d.save.mockRejectedValueOnce(new Error("Permission denied."));
    expect(await downloadCompleteBackup(demo(), typed)).toBe(false);
    expect(d.recordBackup).not.toHaveBeenCalled();
    expect(backupJob.getState()).toMatchObject({ phase: "failed", message: expect.stringContaining("could not be saved: Permission denied.") });
    expect(canDownloadBackupInstead()).toBe(true);
  });
  it("a packing failure is reported as not prepared and offers no Download instead", async () => {
    const { d, typed } = deps("saved");
    d.exportBackup.mockRejectedValueOnce(new Error("Too large."));
    await downloadCompleteBackup(demo(), typed);
    expect(d.save).not.toHaveBeenCalled();
    expect(backupJob.getState()).toMatchObject({ phase: "failed", message: expect.stringContaining("could not be prepared: Too large.") });
    expect(canDownloadBackupInstead()).toBe(false);
  });
  it("cancel while packing saves and records nothing", async () => {
    const { d, typed } = deps("saved");
    d.exportBackup.mockImplementationOnce((async (_w: unknown, _m: unknown, opts: { signal: AbortSignal }) => {
      await new Promise((r) => setTimeout(r, 20));
      opts.signal.throwIfAborted();
      return { name: "x", blob: new Blob(["x"]), missing: [] };
    }) as never);
    const run = downloadCompleteBackup(demo(), typed);
    await new Promise((r) => setTimeout(r, 5));
    backupJob.cancel();
    expect(await run).toBe(false);
    expect(d.save).not.toHaveBeenCalled();
    expect(d.recordBackup).not.toHaveBeenCalled();
    expect(backupJob.getState().phase).toBe("cancelled");
  });
  it("a second press while one runs shares the job and packs once", async () => {
    const { d, typed } = deps("saved");
    const a = downloadCompleteBackup(demo(), typed);
    const b = downloadCompleteBackup(demo(), typed);
    expect(await Promise.all([a, b])).toEqual([true, true]);
    expect(d.exportBackup).toHaveBeenCalledTimes(1);
  });
});

describe("quizInProgress", () => {
  const w = (submitted?: number) => ({ assessmentRuns: [{ id: "r1", submitted }] }) as never;
  it("hides tabs only while a quiz is running", () => {
    expect(quizInProgress(w(), "quiz", "r1")).toBe(true);
    expect(quizInProgress(w(5), "quiz", "r1")).toBe(false); // results
    expect(quizInProgress(w(), "quiz", "")).toBe(false); // setup
    expect(quizInProgress(w(), "quiz", "missing")).toBe(false);
    expect(quizInProgress(w(), "sets", "r1")).toBe(false);
  });
});

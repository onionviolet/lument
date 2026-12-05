import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
const demo = () => ({}) as Record<string, unknown> as never;
import { downloadCompleteBackup, type BackupDeps } from "./backup-now";
import { quizInProgress } from "./quiz-chrome";

const deps = (saved: boolean, missing: string[] = []) => {
  const d = {
    exportBackup: vi.fn(async () => ({ name: "lumen-backup.lumen.zip", blob: new Blob(["x"]), missing })),
    download: vi.fn(async () => saved),
    recordBackup: vi.fn(),
  };
  return { d, typed: d as unknown as BackupDeps };
};

describe("header", () => {
  it("has no Create set button; the palette offers it instead", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    const header = app.slice(app.indexOf('<header className="app-header">'), app.indexOf("</header>"));
    expect(header).not.toMatch(/Create set/);
    expect(readFileSync("src/CommandPalette.tsx", "utf8")).toMatch(/label: "Create set"/);
  });
  it("save bar Back up uses the shared export, not a Settings detour", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    const bar = app.slice(app.indexOf('"save-bar '), app.indexOf("Undo last change", app.indexOf('"save-bar ')));
    expect(bar).toMatch(/downloadCompleteBackup/);
    expect(bar).not.toMatch(/go\("settings"\)/);
    expect(readFileSync("src/SettingsPage.tsx", "utf8")).toMatch(/downloadCompleteBackup/);
  });
});

describe("downloadCompleteBackup", () => {
  it("exports, saves under the export name and records the backup", async () => {
    const { d, typed } = deps(true);
    const notify = vi.fn();
    expect(await downloadCompleteBackup(demo(), notify, typed)).toBe(true);
    expect(d.download).toHaveBeenCalledWith("lumen-backup.lumen.zip", expect.any(Blob));
    expect(d.recordBackup).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenLastCalledWith("Backup downloaded with all media.");
  });
  it("does not record a cancelled save", async () => {
    const { d, typed } = deps(false);
    const notify = vi.fn();
    expect(await downloadCompleteBackup(demo(), notify, typed)).toBe(false);
    expect(d.recordBackup).not.toHaveBeenCalled();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("No new backup was confirmed"));
  });
  it("reports missing media", async () => {
    const { typed } = deps(true, ["a", "b"]);
    const notify = vi.fn();
    await downloadCompleteBackup(demo(), notify, typed);
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("2 media files"));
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

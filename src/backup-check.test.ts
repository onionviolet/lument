import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { exportBackup, readBackup, whyNotRestorable } from "./backup";
import { backupJob, downloadCompleteBackup } from "./backup-now";
import { backupStatus } from "./backup-reminder";
import { sha256 } from "./media";
import { blank, newSet, type Workspace } from "./model";

const picture = new Uint8Array([137, 80, 78, 71, 1, 2]);
const damaged = (): Workspace => ({ ...blank(), sets: [newSet("S")], guideProgress: [{ id: "p", guideId: "gone", revisionId: "x", answers: {}, updated: 1 }] }) as unknown as Workspace;
const deps = () => ({ exportBackup, save: vi.fn(async (_name: string, _blob: Blob) => "saved" as const), recordBackup: vi.fn(), confirmed: () => true, isLatest: async () => true, whyNot: whyNotRestorable });

it("includes pictures that only an AI draft uses, in its text, its original or an earlier version", async () => {
  const hash = await sha256(picture), text = JSON.stringify({ image: "lumen-blob:" + hash }), draft = { id: "a", title: "t", body: "", original: "", versions: [], action: "assessment", status: "generated", created: 1, updated: 1, provider: { id: "p", name: "p", model: "m", adapter: "ollama", locality: "device" }, context: [], request: "", targetIds: [] };
  for (const where of [{ body: text }, { original: text }, { versions: [{ body: text, time: 1 }] }]) {
    const w = { ...blank(), artifacts: [{ ...draft, ...where }] } as unknown as Workspace, get = async () => ({ blob: new Blob([picture]), type: "image/png", size: picture.length });
    const got = await readBackup((await exportBackup(w, get)).blob); expect([...got.blobs.keys()]).toEqual([hash]); expect(got.workspace.artifacts).toEqual(w.artifacts);
    expect((await exportBackup(w, async () => undefined)).missing).toEqual([hash]);
  }
});
it("calls a file that wouldn't restore a rescue copy, and never counts it as a backup", async () => {
  const d = deps(); expect(await downloadCompleteBackup(damaged(), d as never)).toBe(true);
  expect(d.save.mock.calls[0][0]).toMatch(/^lumen-rescue-/); expect(d.recordBackup).toHaveBeenCalledWith([], "rescue"); expect(JSON.stringify(backupJob)).not.toContain("with all media");
  expect(backupStatus(damaged(), 86_400_000, undefined, { at: 86_300_000, missing: 0, files: "", unsure: "rescue", repeat: false }).label).toContain("rescue copy");
});
it("counts one that opens", async () => { const d = deps(); await downloadCompleteBackup({ ...blank(), sets: [newSet("S")] }, d as never); expect(d.save.mock.calls[0][0]).toMatch(/^lumen-backup-/); expect(d.recordBackup).toHaveBeenCalledWith([]); });

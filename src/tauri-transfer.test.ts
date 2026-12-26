import { beforeEach, it, expect, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => native.enabled,
  invoke: native.invoke,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: vi.fn() }));
beforeEach(() => {
  vi.resetModules();
  native.enabled = false;
  native.invoke.mockReset();
  vi.stubGlobal("indexedDB", new IDBFactory());
});
async function setup() {
  const { prepareDesktopWorkspace } = await import("./tauri-desktop");
  native.enabled = true;
  const db = await import("./db");
  const { blank, newSet, newCard } = await import("./model");
  const { exportBackup } = await import("./backup");
  const { externalize } = await import("./media");
  const w = blank(),
    set = newSet("Synthetic migration");
  const card = newCard();
  card.term = "Synthetic";
  card.definition = "Pixel";
  card.termImage =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  set.cards = [card];
  w.sets = [set];
  const backup = await exportBackup(w, async () => undefined);
  const bytes = await backup.blob.arrayBuffer();
  native.invoke.mockImplementation(async (command) =>
    command === "migration_backup" ? bytes : undefined,
  );
  return { prepareDesktopWorkspace, db, w, expected: await externalize(w) };
}
it("transfers an inline-image backup before seeding and verifies saved records and media", async () => {
  const { prepareDesktopWorkspace, db, expected } = await setup();
  await prepareDesktopWorkspace();
  expect(await db.load()).toEqual(expected.workspace);
  for (const [hash, b] of expected.blobs)
    expect(
      new Uint8Array(await (await db.getBlob(hash))!.blob.arrayBuffer()),
    ).toEqual(new Uint8Array(await b.blob.arrayBuffer()));
  expect(native.invoke).toHaveBeenCalledWith("migration_complete");
});
it("refuses a different existing workspace without overwriting it or acknowledging transfer", async () => {
  const { prepareDesktopWorkspace, db, w } = await setup();
  await db.load();
  const other = { ...w, sets: [] };
  await db.save(other);
  await expect(prepareDesktopWorkspace()).rejects.toThrow("already exists");
  expect(await db.load()).toEqual(other);
  expect(native.invoke).not.toHaveBeenCalledWith("migration_complete");
});
it("retries an interrupted acknowledgement without duplicating saved content", async () => {
  const { prepareDesktopWorkspace, db, expected } = await setup();
  const original = native.invoke.getMockImplementation()!;
  let interrupted = false;
  native.invoke.mockImplementation(async (command) => {
    if (command === "migration_complete" && !interrupted) {
      interrupted = true;
      throw new Error("Acknowledgement interrupted");
    }
    return original(command);
  });
  await expect(prepareDesktopWorkspace()).rejects.toThrow(
    "Acknowledgement interrupted",
  );
  const first = await db.load();
  expect(first).toEqual(expected.workspace);
  await prepareDesktopWorkspace();
  expect(await db.load()).toEqual(first);
});
it.each(["another length", "the same length"])("replaces damaged stored media of %s with the backup's own copy", async (kind) => {
  const { prepareDesktopWorkspace, db, expected } = await setup();
  await db.load();
  const hash = [...expected.blobs.keys()][0];
  const store = await db.open();
  await new Promise<void>((resolve, reject) => {
    const tx = store.transaction("blobs", "readwrite");
    tx.objectStore("blobs").put(
      {
        blob: new Blob([kind === "another length" ? "broken" : new Uint8Array(expected.blobs.get(hash)!.size)]),
        type: "image/png",
        size: expected.blobs.get(hash)!.size,
      },
      hash,
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await prepareDesktopWorkspace();
  expect(new Uint8Array(await (await db.getBlob(hash))!.blob.arrayBuffer())).toEqual(new Uint8Array(await expected.blobs.get(hash)!.blob.arrayBuffer()));
  expect(native.invoke).toHaveBeenCalledWith("migration_complete");
});
it("does not seed or change storage when no transfer is staged", async () => {
  const { prepareDesktopWorkspace, db } = await setup();
  native.invoke.mockResolvedValue(null);
  await prepareDesktopWorkspace();
  expect(await db.load()).toBeNull();
});

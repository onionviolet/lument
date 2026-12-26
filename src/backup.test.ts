import { describe, it, expect } from "vitest";
import { demo } from "./demo";
import { newCard, type Workspace } from "./model";
import { crc32, buildZip, readZip } from "./zip";
import { exportBackup, readBackup, inlineMedia } from "./backup";
import { backup } from "./storage";
import { externalize, isRef, refHash, type StoredBlob } from "./media";
import { stable } from "./db";
import { trashSets } from "./trash";

const png = (n: number, k = 7) =>
  "data:image/png;base64," +
  btoa(
    String.fromCharCode(...Array.from({ length: n }, (_, i) => (i * k) & 255)),
  );
async function library() {
  const w = demo();
  const card = {
    ...newCard(),
    term: "a",
    definition: "b",
    termImage: png(400),
  };
  const card2 = {
    ...newCard(),
    term: "c",
    definition: "d",
    definitionImage: png(200, 3),
  };
  w.sets[0] = { ...w.sets[0], cards: [...w.sets[0].cards, card, card2] };
  const r = w.sources[0].revisions[0];
  w.sources[0] = {
    ...w.sources[0],
    revisions: [
      ...w.sources[0].revisions,
      {
        ...r,
        id: "pdf-rev",
        original: "data:application/pdf;base64," + btoa("%PDF synthetic"),
      },
    ],
  };
  return externalize(w);
}
const store = (blobs: Map<string, StoredBlob>) => async (h: string) =>
  blobs.get(h);
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

describe("zip", () => {
  it("computes the standard CRC-32 check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("round-trips entries and extracts them with an independent system tool", async () => {
    const zip = await buildZip([
      { name: "manifest.json", blob: new Blob(['{"ok":true}']) },
      { name: "media/ä.bin", blob: new Blob([new Uint8Array([0, 1, 2, 255])]) },
      { name: "media/中文.txt", blob: new Blob(["请问"]) },
    ]);
    const entries = await readZip(zip);
    expect(await entries.get("media/中文.txt")!.blob.text()).toBe("请问");
    expect(await entries.get("manifest.json")!.blob.text()).toBe('{"ok":true}');
    expect([...(await bytes(entries.get("media/ä.bin")!.blob))]).toEqual([
      0, 1, 2, 255,
    ]);
    // Node modules load untyped: the browser tsconfig has no Node types.
    const node = (m: string) => import(m as string) as Promise<any>;
    const { execFileSync } = await node("node:child_process"),
      { mkdtempSync, readFileSync, rmSync, writeFileSync } = await node("node:fs"),
      { platform, tmpdir } = await node("node:os"),
      { env } = await node("node:process"),
      { join } = await node("node:path");
    const dir = mkdtempSync(join(tmpdir(), "lumen-zip-"));
    try {
      const file = join(dir, "b.zip");
      writeFileSync(file, await bytes(zip));
      // Use Windows' own bsdtar by path: Git Bash puts GNU tar, which cannot read zips, first on PATH.
      if (platform() === "win32")
        execFileSync(join(env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", file, "-C", dir]);
      // macOS's bundled unzip misdecodes UTF-8 entry names. bsdtar honors the ZIP flag.
      else if (platform() === "darwin") execFileSync("bsdtar", ["-xf", file, "-C", dir]);
      else execFileSync("unzip", [file, "-d", dir]);
      expect(readFileSync(join(dir, "manifest.json"), "utf8")).toBe('{"ok":true}');
      expect([...readFileSync(join(dir, "media", "ä.bin"))]).toEqual([0, 1, 2, 255]);
      expect(readFileSync(join(dir, "media", "中文.txt"), "utf8")).toBe("请问");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("backup v2", () => {
  it("restores the workspace and byte-exact media", async () => {
    const { workspace, blobs } = await library();
    const out = await exportBackup(workspace, store(blobs));
    expect(out.missing).toEqual([]);
    const back = await readBackup(out.blob);
    expect(back.version).toBe(2);
    expect(stable(back.workspace)).toBe(stable(workspace));
    expect(back.blobs.size).toBe(blobs.size);
    for (const [h, b] of blobs) {
      expect(await bytes(back.blobs.get(h)!.blob)).toEqual(await bytes(b.blob));
      expect(back.blobs.get(h)!.type).toBe(b.type);
    }
  });
  it("carries a deleted set's images through backup and restore", async () => {
    const { workspace, blobs } = await library();
    const trashed = trashSets(workspace, [workspace.sets[0].id], 5);
    const out = await exportBackup(trashed, store(blobs));
    expect(out.missing).toEqual([]);
    const back = await readBackup(out.blob);
    expect(stable(back.workspace)).toBe(stable(trashed));
    const refs = back.workspace.trash![0].kind === "set" ? back.workspace.trash![0].item.cards.flatMap((c) => [c.termImage, c.definitionImage]).filter(Boolean) : [];
    expect(refs.length).toBe(2);
    for (const ref of refs) expect(back.blobs.has(refHash(ref!))).toBe(true);
  });
  it("records media already missing and still restores the rest", async () => {
    const { workspace, blobs } = await library();
    const [lost] = blobs.keys();
    const partial = new Map([...blobs].filter(([h]) => h !== lost));
    const out = await exportBackup(workspace, store(partial));
    expect(out.missing).toEqual([lost]);
    const back = await readBackup(out.blob);
    expect(back.missing).toEqual([lost]);
    expect(back.blobs.has(lost)).toBe(false);
  });
  it("refuses a damaged media file before anything is returned", async () => {
    const { workspace, blobs } = await library();
    const out = await exportBackup(workspace, store(blobs));
    const raw = await bytes(out.blob);
    const [first] = blobs.values();
    const needle = await bytes(first.blob);
    const at = raw.findIndex((_, i) =>
      needle.every((x, j) => raw[i + j] === x),
    );
    expect(at).toBeGreaterThan(0);
    raw[at + 10] ^= 0xff;
    await expect(readBackup(new Blob([raw]))).rejects.toThrow(/damaged/);
    const truncated = raw.slice(0, raw.length - 30);
    await expect(readBackup(new Blob([truncated]))).rejects.toThrow(
      /not a readable/,
    );
  });
  it("refuses a ref the backup does not account for", async () => {
    const { workspace } = await library();
    const out = await exportBackup(workspace, async () => undefined);
    const entries = await readZip(out.blob);
    const manifest = JSON.parse(
      await entries.get("manifest.json")!.blob.text(),
    );
    manifest.missing = [];
    const forged = await buildZip([
      { name: "manifest.json", blob: new Blob([JSON.stringify(manifest)]) },
    ]);
    await expect(readBackup(forged)).rejects.toThrow(
      /not a valid Lumen v2 backup/,
    );
  });
  it("still restores a v1 JSON backup, moving its media to blobs", async () => {
    const w: Workspace = demo();
    w.sets[0] = {
      ...w.sets[0],
      cards: [
        ...w.sets[0].cards,
        { ...newCard(), term: "x", definition: "y", termImage: png(64) },
      ],
    };
    const back = await readBackup(new Blob([JSON.stringify(backup(w))]));
    expect(back.version).toBe(1);
    const ref = back.workspace.sets[0].cards.at(-1)!.termImage!;
    expect(isRef(ref)).toBe(true);
    expect(back.blobs.has(refHash(ref))).toBe(true);
  });
  it("inlines media for a v1 set export", async () => {
    const { workspace, blobs } = await library();
    const inline = await inlineMedia(workspace, blobs);
    expect(inline.sets[0].cards.at(-2)!.termImage).toBe(png(400));
  });
});

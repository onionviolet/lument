import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { blank } from "./model";
import { readBackup } from "./backup";
import { decodeBase64, guardBackupImport, prepareBackupImport, summarizeCollections } from "./agent-backup-import";

const pkg = process.env.LUMEN_BACKUP_FIXTURE;

describe("agent backup import", () => {
  it("decodes base64 and refuses junk", () => {
    expect([...decodeBase64(btoa("hi"))]).toEqual([104, 105]);
    expect(() => decodeBase64("not base64!")).toThrow(/base64/);
  });
  it("refuses an empty or history-bearing backup", () => {
    expect(() => guardBackupImport(blank())).toThrow(/no question collections/);
    const w = { ...blank(), evidence: [{ id: "x" }] } as never;
    expect(() => guardBackupImport(w)).toThrow(/evidence/);
  });
  it("refuses learner-attested and draft items", () => {
    const item = (meta: object) => ({ id: "q", meta }) as never;
    const w = (meta: object) => ({ ...blank(), questionCollections: [{ id: "c", title: "C", items: [item(meta)], updated: 0 }] }) as never;
    expect(() => guardBackupImport(w({ status: "reviewed", keyOrigin: "learner" }))).toThrow(/learner/);
    expect(() => guardBackupImport(w({ status: "verified", keyOrigin: "agent" }))).toThrow(/learner/);
    expect(() => guardBackupImport(w({ status: "draft", keyOrigin: "agent" }))).toThrow(/queue_question_draft/);
    expect(() => guardBackupImport(w({ status: "reviewed", keyOrigin: "agent" }))).toThrow(/source review/);
  });
  it.runIf(!!pkg)("merges a real reviewed package, then repeats safely", async () => {
    const read = await readBackup(new Blob([fs.readFileSync(pkg!)]));
    const first = prepareBackupImport(blank(), read.workspace);
    expect(first.receipt.collections.length).toBeGreaterThan(0);
    expect(first.receipt.repeated).toBeUndefined();
    const total = summarizeCollections(first.workspace).reduce((n, c) => n + c.itemCount, 0);
    expect(total).toBe(first.receipt.collections.reduce((n, c) => n + c.itemCount, 0));
    const again = prepareBackupImport(first.workspace, read.workspace);
    expect(again.receipt.repeated).toBe(true);
    expect(again.workspace).toBe(first.workspace);
  });
});

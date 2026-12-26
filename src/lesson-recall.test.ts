import { describe, expect, it } from "vitest";
import { blank, type Workspace } from "./model";
import { parseStudyFile, readVaultNote, saveStudyFile, studyFilePlan, editNote, validSavedStudyFile } from "./study-files";
import { nextMorning, noteLinkNames, openReviews, prediction, remember, resolveNote, visiblePreview } from "./lesson-recall";
import { exportBackup, readBackup } from "./backup";

function note(path: string, text: string) {
  const file = new File([text], path.split("/").at(-1)!);
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return readVaultNote(file);
}
const insert = async (w: Workspace, path: string, text: string) => {
  const content = await note(path, text);
  return saveStudyFile(w, content, studyFilePlan(w, content), {});
};

describe("Study yesterday's note", () => {
  it("keeps both guesses on the cited revision across edits and backup recovery", async () => {
    const saved = new Date(2026, 11, 26, 23, 59, 50).getTime(), due = nextMorning(saved);
    expect(due - saved).toBe(10000);
    const body = "\uFEFF---\r\ntags: [one]\r\n---\r\n# Class\r\n[[Next|next]]\r\n";
    const { file, workspace } = await insert(blank(), "Notes/Class.md", body);
    const r = file.revisions[0];
    const first = { id: "one", kind: "prediction" as const, revision: r.id, first: "immediately", saved };
    const once = remember(workspace, file, first);
    const both = remember(once, once.studyFiles![0], { ...first, second: "later", due });
    const changed = await editNote(both.studyFiles![0], body + "Correction.");
    const revised = saveStudyFile(both, changed, studyFilePlan(both, changed), {});
    expect(revised.file.revisions).toHaveLength(2);
    expect(revised.file.revisions[0].body).toBe(body);
    expect(openReviews(revised.workspace, due - 1)).toHaveLength(0);
    const backup = await exportBackup(revised.workspace, async () => undefined);
    const restored = (await readBackup(backup.blob)).workspace;
    expect(openReviews(restored, due)[0]).toMatchObject({ revision: { id: r.id }, entry: { first: "immediately", second: "later" } });
    expect(validSavedStudyFile({ ...file, recall: [{ ...first, revision: "missing" }] })).toBe(false);
    expect(() => remember(revised.workspace, file, first)).toThrow(/changed/);
  });
  it("leaves originals intact, makes repeated imports idempotent and refuses stale edits", async () => {
    const a = await insert(blank(), "Vault/课.md", "## 茶");
    const b = await insert(a.workspace, "Vault/课.md", "## 茶");
    expect(b.workspace).toBe(a.workspace);
    const c = await note("Vault/课.md", "## Changed");
    const stale = studyFilePlan(a.workspace, c);
    const d = await insert(a.workspace, "Vault/课.md", "## Another edit");
    expect(() => saveStudyFile(d.workspace, c, stale, {})).toThrow(/changed/);
    expect(d.file.revisions.map(r => r.body)).toEqual(["## 茶", "## Another edit"]);
    await expect(note("Vault/.obsidian/settings.md", "settings")).rejects.toThrow();
    await expect(note("Vault/../escape.md", "escape")).rejects.toThrow();
    await expect(parseStudyFile("a.md", " ", "a.md")).rejects.toThrow();
  });
  it("resolves aliases only within the same vault and rejects ambiguous titles", async () => {
    const a = await insert(blank(), "Vault/Notes.md", "[[A/Tea|茶]]");
    const b = await insert(a.workspace, "Vault/A/Tea.md", "Warm");
    const c = await insert(b.workspace, "Vault/B/Tea.md", "Hot");
    const d = await insert(c.workspace, "Second/Tea.md", "Cold");
    expect(resolveNote(a.file, "Tea", d.workspace.studyFiles!)).toBeUndefined();
    expect(resolveNote(a.file, "A/Tea#Hot", d.workspace.studyFiles!)).toBe(b.file);
    expect(noteLinkNames("![[picture.png]] [[A/Tea|茶]]")).toEqual(["A/Tea|茶"]);
  });
  it("hides the leading file identity while retaining it for revision matching and export", async () => {
    const header = "\uFEFF<!-- lumen-id: my-lesson -->\r\n";
    const text = "# Station\r\n\r\nKeep <!-- lumen-id: inline --> in the body.";
    const note = await parseStudyFile("station.md", header + text);
    expect(visiblePreview(note.body)).toBe(text);
    expect(note.body).toBe(header + text);
    expect(note.authorId).toBe("my-lesson");
    const lesson = header + "# A\n<!-- lumen:guess -->\nWhen?\n<!-- lumen:source -->\nNow.\n<!-- lumen:tomorrow -->\nNext?\n<!-- lumen:answer -->\nLater.";
    expect(prediction(lesson)?.intro.trim()).toBe("# A");
    expect(visiblePreview(lesson)).not.toContain("lumen-id");
  });
  it("does not include solutions in the import preview", () => {
    const body = "# A\n<!-- lumen:guess -->\nWhen?\n<!-- lumen:source -->\nNow.\n<!-- lumen:tomorrow -->\nNext?\n<!-- lumen:answer -->\nLater.";
    expect(prediction(body)?.answer.trim()).toBe("Later.");
    expect(visiblePreview(body)).not.toContain("Later.");
    expect(prediction(body.replace("lumen:guess", "lumen:source"))).toBeUndefined();
  });
});

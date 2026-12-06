import { afterEach, describe, expect, it, vi } from "vitest";
import { blank } from "./model";
import { dismissFolderFile, folderNoticeLabel, knownFileNames, MAX_DISMISSED, newFolderFiles, readFolderNotices } from "./folder-notice";
import { readNavigation, writeNavigation } from "./course-workspace";

const entries = [
  { name: "old.md", modified: 100 },
  { name: "fresh.sheet.json", modified: 900 },
  { name: "Imported.md", modified: 950 },
  { name: "declined.md", modified: 960 },
  { name: "later.markdown", modified: 1000 },
];

describe("newFolderFiles", () => {
  const w = {
    ...blank(),
    studyFiles: [{ id: "f", name: "imported.md", revisions: [{ name: "imported.md" }] }],
    studyFileProposals: [{ id: "p", name: "declined.md", status: "declined" }],
  } as never;

  it("never floods: files modified before since are not new", () => {
    expect(newFolderFiles(entries, new Set(), { since: 5000, dismissed: [] })).toEqual([]);
    expect(newFolderFiles(entries, new Set(), { since: 100, dismissed: [] }).map((e) => e.name))
      .not.toContain("old.md");
  });

  it("skips known names (including declined proposals) and dismissed names, newest first", () => {
    const known = knownFileNames(w);
    const found = newFolderFiles(entries, known, { since: 500, dismissed: ["later.markdown"] });
    expect(found.map((e) => e.name)).toEqual(["fresh.sheet.json"]);
    expect(newFolderFiles(entries, known, { since: 500, dismissed: [] }).map((e) => e.name))
      .toEqual(["later.markdown", "fresh.sheet.json"]);
  });

  it("returns nothing without a notice entry, for an empty folder, and ignores bad times", () => {
    expect(newFolderFiles(entries, new Set(), undefined)).toEqual([]);
    expect(newFolderFiles([], new Set(), { since: 0, dismissed: [] })).toEqual([]);
    expect(newFolderFiles([{ name: "x.md", modified: NaN }], new Set(), { since: 0, dismissed: [] })).toEqual([]);
  });

  it("matches names case-insensitively and across unicode normalization", () => {
    const known = new Set([...knownFileNames({ ...blank(), studyFiles: [{ id: "f", name: "caf\u00e9.md", revisions: [] }] } as never)]);
    expect(newFolderFiles([{ name: "CAFE\u0301.md", modified: 10 }], known, { since: 0, dismissed: [] })).toEqual([]);
  });

  it("counts source revision names as known", () => {
    const sources = [{ id: "s", revisions: [{ name: "syllabus.md" }] }];
    expect(knownFileNames({ ...blank(), sources } as never).has("syllabus.md")).toBe(true);
  });

  it("dismiss keeps a capped list and ignores repeats", () => {
    let notice = { since: 1, dismissed: [] as string[] };
    notice = dismissFolderFile(notice, "a.md");
    expect(dismissFolderFile(notice, "A.md")).toBe(notice);
    for (let i = 0; i < MAX_DISMISSED + 20; i++) notice = dismissFolderFile(notice, `n${i}.md`);
    expect(notice.dismissed).toHaveLength(MAX_DISMISSED);
    expect(notice.dismissed.at(-1)).toBe(`n${MAX_DISMISSED + 19}.md`);
  });

  it("labels the count with the folder's own name", () => {
    expect(folderNoticeLabel(1, "/Users/x/Class/Week 3")).toBe("1 new file in Week 3");
    expect(folderNoticeLabel(2, "C:\\Class\\Notes\\")).toBe("2 new files in Notes");
  });
});

describe("folderNotice in navigation preferences", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  afterEach(() => store.clear());

  it("round-trips through write and read", () => {
    writeNavigation({ pins: [], tabs: {}, positions: {}, lessonFolders: { c1: "/a" },
      folderNotice: { c1: { since: 123, dismissed: ["a.md"] } } });
    expect(readNavigation().folderNotice).toEqual({ c1: { since: 123, dismissed: ["a.md"] } });
  });

  it("reads old saved navigation without the field", () => {
    store.set("lumen.navigation.v1", JSON.stringify({ pins: ["c"], tabs: {}, positions: {}, lessonFolders: { c: "/a" } }));
    const read = readNavigation();
    expect(read.folderNotice).toBeUndefined();
    expect(read.lessonFolders).toEqual({ c: "/a" });
  });

  it("drops malformed entries and caps names and list length", () => {
    const long = "x".repeat(300);
    const many = Array.from({ length: MAX_DISMISSED + 50 }, (_, i) => `f${i}.md`);
    const cleaned = readFolderNotices({
      ok: { since: 5, dismissed: ["a.md", 7, long, ...many] },
      noSince: { dismissed: [] },
      badSince: { since: "5", dismissed: [] },
      negative: { since: -1, dismissed: [] },
      notObject: 4,
      noList: { since: 9 },
    });
    expect(Object.keys(cleaned).sort()).toEqual(["noList", "ok"]);
    expect(cleaned.ok.dismissed).toHaveLength(MAX_DISMISSED);
    expect(cleaned.ok.dismissed).not.toContain(long);
    expect(cleaned.noList.dismissed).toEqual([]);
    expect(readFolderNotices([1, 2])).toEqual({});
    expect(readFolderNotices(null)).toEqual({});
  });
});

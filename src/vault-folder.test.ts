import { describe, expect, it } from "vitest";
import { REF, sha256 } from "./media";
import type { Source } from "./model";
import { compareFolder } from "./vault-folder";

const bytes = (s: string) => new TextEncoder().encode(s);
const source = async (
  id: string,
  path: string,
  text: string,
): Promise<Source> => ({
  id,
  title: id,
  kind: "Markdown",
  location: path,
  author: "",
  current: "r1",
  missing: false,
  revisions: [
    {
      id: "r1",
      text,
      original: REF + (await sha256(bytes(text))),
      name: path.split("/").pop()!,
      created: 1,
      modified: 1,
    },
  ],
});

describe("compareFolder", () => {
  it("reports new, changed, unchanged and absent files", async () => {
    const sources = [
      await source("a", "Course/a.md", "alpha"),
      await source("b", "Course/b.md", "beta"),
      await source("c", "Course/c.md", "gamma"),
      await source("d", "Other/d.md", "delta"),
    ];
    const result = await compareFolder(
      [
        { path: "Course/a.md", bytes: bytes("alpha") },
        { path: "Course/b.md", bytes: bytes("beta edited") },
        { path: "Course/e.md", bytes: bytes("new") },
      ],
      sources,
    );
    expect(result.entries).toEqual([
      { path: "Course/a.md", status: "unchanged", sourceId: "a" },
      { path: "Course/b.md", status: "changed", sourceId: "b" },
      { path: "Course/e.md", status: "new" },
    ]);
    expect(result.absent).toEqual([{ sourceId: "c", path: "Course/c.md" }]);
  });
  it("does not match a differently named folder", async () => {
    const result = await compareFolder(
      [{ path: "Renamed/a.md", bytes: bytes("alpha") }],
      [await source("a", "Course/a.md", "alpha")],
    );
    expect(result.entries[0].status).toBe("new");
    expect(result.absent).toEqual([]);
  });
});

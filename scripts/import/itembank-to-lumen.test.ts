import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { backup, importItembank } from "./itembank-to-lumen.mjs";
import { validate, merge } from "../../src/storage";
import { blank } from "../../src/model";
import {
  gradeChoice,
  validateBindings,
  validateItem,
} from "../../src/assessment";

const fixture = path.resolve(__dirname, "../fixtures/itembank");
const digest = (dir: string): string =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) =>
      e.isDirectory()
        ? e.name + "/" + digest(path.join(dir, e.name))
        : e.name +
          createHash("sha256")
            .update(fs.readFileSync(path.join(dir, e.name)))
            .digest("hex"),
    )
    .join(";");

describe("Itembank importer", () => {
  const before = digest(fixture);
  const { workspace, report } = importItembank([fixture], {
    validateItem,
    now: 1,
  });
  const items = workspace.questionCollections.flatMap((c: any) => c.items);

  it("produces a backup Lumen validates and can restore into an empty workspace", () => {
    const w = validate(JSON.parse(JSON.stringify(backup(workspace))));
    for (const c of w.questionCollections || []) validateBindings(w, c);
    expect(merge(blank(), w).questionCollections).toHaveLength(1);
  });

  it("maps single-choice and multiple-response items with keys and rationales", () => {
    expect(items.map((q: any) => q.id)).toEqual([
      "itembank-aaaa000000000001",
      "itembank-aaaa000000000002",
      "itembank-aaaa000000000005",
    ]);
    const [q1, q2] = items;
    expect(q1.format).toBe("single-choice");
    expect(gradeChoice(q1, [q1.id + "-A"])).toBe(true);
    expect(q1.options[1].rationale).toMatch(/lunar eclipse/);
    expect(q1.explanation).toMatch(/Key discriminator: Phases repeat/);
    expect(q2.format).toBe("multiple-response");
    expect(gradeChoice(q2, [q2.id + "-A", q2.id + "-B"])).toBe(true);
  });

  it("cites lesson sections verbatim, else the bank's citation record", () => {
    const [q1, , q5] = items;
    expect(q1.source.excerpt).toMatch(/^### Half lit, always/);
    expect(q1.source.title).toBe("Moon phases");
    expect(q5.source.title).toMatch(/citation record/);
    const record = workspace.sources.find((s: any) => s.id === q5.source.id);
    expect(record.location).toMatch(/moon_bank\.md$/);
    expect(record.revisions[0].text).toContain("Itembank ID aaaa000000000005");
    expect(record.revisions[0].text).not.toMatch(/CORRECT/);
  });

  it("imports sources, course graph and learner notes with provenance", () => {
    const titles = workspace.sources.map((s: any) => s.title);
    expect(titles).toContain("Synthetic Moon facts");
    expect(
      workspace.sources.find((s: any) => s.title === "Synthetic Moon facts")
        .location,
    ).toBe("https://example.test/moon");
    const notes = workspace.notes.map((n: any) => [n.title, n.authorship]);
    expect(notes).toContainEqual([
      "Course graph: Synthetic Astronomy 101",
      "AI draft",
    ]);
    expect(notes).toContainEqual([
      "Why don't we get an eclipse every month?",
      "learner",
    ]);
  });

  it("reports everything it skipped with a reason", () => {
    const reasons = report.skipped.map((s: any) => [
      s.what,
      s.number,
      s.reason,
    ]);
    expect(reasons).toContainEqual([
      "question",
      3,
      'item type "short" has no Lumen equivalent yet',
    ]);
    expect(reasons).toContainEqual([
      "question",
      4,
      "CORRECT names option D, which does not exist",
    ]);
    expect(
      report.skipped.find((s: any) =>
        s.reason.startsWith("duplicate Itembank ID"),
      ),
    ).toMatchObject({
      file: "moon_copy_bank.md",
      itembankId: "aaaa000000000001",
    });
    expect(report.skipped.map((s: any) => s.what)).toEqual(
      expect.arrayContaining([
        "glossary terms",
        "course structure",
        "learner history",
      ]),
    );
    expect(report.totals).toMatchObject({ questions: 3, skippedQuestions: 3 });
  });

  it("leaves the Itembank folder untouched", () => {
    expect(digest(fixture)).toBe(before);
  });
});

import { describe, expect, it } from "vitest";
import { handleRequest, type Receipt } from "./agent-requests";
import { importCards } from "./imports";
import { glossaryRows, lessonTitle, readingGlossary } from "./lesson-terms";
import type { SetData } from "./model";
import { setFromLesson, setFromRequest } from "./set-import";

const lesson = [
  "# Lesson 18 · Summer",
  "",
  "Read about [[暑假]].",
  "",
  "## Terms",
  "",
  "暑假 | summer vacation | shǔjià",
  "- 否则 | otherwise | fǒuzé | key=reserved",
  "Half row without a definition",
  "",
  "```text",
  "Fake | Example only",
  "```",
  "",
  "## Sources",
  "Elsewhere | A citation",
].join("\n");

function context(sets: SetData[] = []) {
  return {
    sets: () => sets,
    add: (set: SetData) => void sets.push(set),
    saved: async (id: string) => sets.find((s) => s.id === id),
    done: new Map<string, Receipt>(),
    all: sets,
  };
}

describe("study set validation", () => {
  it("builds a set from JSON cards with fresh card IDs", () => {
    const set = setFromRequest({
      title: " Unit 3 ",
      cards: [
        { term: "做生意", definition: "zuò shēng yi · do business" },
        { term: "市民", definition: "city resident", alternatives: [" shìmín ", ""] },
      ],
    });
    expect(set.title).toBe("Unit 3");
    expect(set.description).toBe("");
    expect(set.cards.map((c) => [c.term, c.definition])).toEqual([
      ["做生意", "zuò shēng yi · do business"],
      ["市民", "city resident"],
    ]);
    expect(set.cards[1].alternatives).toEqual(["shìmín"]);
    expect(new Set(set.cards.map((c) => c.id)).size).toBe(2);
    expect(set.cards[0].authorship).toBe("learner");
  });

  it("refuses the whole set when any row is malformed", () => {
    const good = { term: "a", definition: "b" };
    expect(() => setFromRequest({ title: "x", cards: [good, { term: " ", definition: "b" }] })).toThrow(
      "Row 2 needs a term and definition.",
    );
    expect(() => setFromRequest({ title: "x", cards: [good, { term: "a", definition: "b", extra: 1 }] })).toThrow(
      "Row 2 has unknown fields: extra.",
    );
    expect(() => setFromRequest({ title: "x", cards: [] })).toThrow("No cards found.");
    expect(() => setFromRequest({ title: " ", cards: [good] })).toThrow("needs a title");
    expect(() => setFromRequest({ title: "x", cards: [good], owner: "me" })).toThrow("Unknown set fields");
    expect(() => setFromRequest({ title: "x", cards: Array(20001).fill(good) })).toThrow("20,000");
    expect(() => setFromRequest([good])).toThrow();
  });

  it("keeps pasted-text import on the same row rules", () => {
    expect(importCards("做生意\tdo business\n市民\tcity resident", "\t", false)).toHaveLength(2);
    expect(() => importCards("term,definition\na,\n", ",", true)).toThrow("Row 2 needs a term and definition.");
    expect(() => importCards("term,definition\na,b,c\n", ",", true)).toThrow("Row 2 has extra columns");
  });
});

describe("lesson terms", () => {
  it("returns ordered rows and keeps the hover glossary", () => {
    expect(glossaryRows(lesson)).toEqual([
      { term: "暑假", definition: "summer vacation", aliases: ["shǔjià"] },
      { term: "否则", definition: "otherwise", aliases: ["fǒuzé"] },
    ]);
    expect([...readingGlossary(lesson).keys()]).toEqual(["暑假", "shǔjià", "否则", "fǒuzé"]);
    expect(lessonTitle(lesson, "L18.md")).toBe("Lesson 18 · Summer");
    expect(lessonTitle("No heading", "dir/L19 Notes.md")).toBe("L19 Notes");
  });

  it("makes a set whose aliases are accepted alternatives", () => {
    const set = setFromLesson(lesson, "Lessons/L18.md");
    expect(set.title).toBe("Lesson 18 · Summer");
    expect(set.description).toBe("Terms from Lessons/L18.md");
    expect(set.cards.map((c) => c.alternatives)).toEqual([["shǔjià"], ["fǒuzé"]]);
    expect(() => setFromLesson("# Empty\n\nNo terms.", "e.md")).toThrow("no `## Terms` rows");
  });
});

describe("agent requests", () => {
  it("creates once, confirms from storage, and repeats the receipt for a repeated id", async () => {
    const ctx = context();
    const request = {
      version: 1,
      id: "r-1",
      kind: "create-set",
      set: { title: "Unit 3", cards: [{ term: "a", definition: "b" }] },
    };
    const first = await handleRequest(request, ctx);
    expect(first).toMatchObject({ ok: true, kind: "set-created", title: "Unit 3", cardCount: 1 });
    const again = await handleRequest(request, ctx);
    expect(again).toMatchObject({ ok: true, repeated: true });
    expect(ctx.all).toHaveLength(1);
  });

  it("refuses malformed input without adding anything", async () => {
    const ctx = context();
    const receipt = await handleRequest(
      { version: 1, id: "r-2", kind: "create-set", set: { title: "Bad", cards: [{ term: "a", definition: "" }] } },
      ctx,
    );
    expect(receipt).toEqual({ ok: false, error: "Row 1 needs a term and definition." });
    expect(ctx.all).toHaveLength(0);
    expect((await handleRequest({ version: 2, id: "x", kind: "list-sets" }, ctx)).ok).toBe(false);
  });

  it("reports a set that storage does not confirm", async () => {
    const ctx = { ...context(), saved: async () => undefined };
    const receipt = await handleRequest(
      { version: 1, id: "r-3", kind: "create-set", set: { title: "T", cards: [{ term: "a", definition: "b" }] } },
      ctx,
    );
    expect(receipt.ok).toBe(false);
    expect(ctx.done.size).toBe(0);
  });

  it("lists sets and builds lesson sets", async () => {
    const ctx = context();
    await handleRequest({ version: 1, id: "r-4", kind: "lesson-set", path: "L18.md", markdown: lesson }, ctx);
    const listed = await handleRequest({ version: 1, id: "r-5", kind: "list-sets" }, ctx);
    expect(listed).toMatchObject({ ok: true, kind: "sets", sets: [{ title: "Lesson 18 · Summer", cardCount: 2 }] });
  });
});

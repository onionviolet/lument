// docs/QUESTION-FORMAT.md is what an agent writes questions from, so every JSON
// example in it has to be a valid question that grades as the document says.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHOICE_FORMATS, gradeChoice, validateItem, type ChoiceItem } from "./assessment";
import { expandQuestion } from "./course-package";
import { MARKED } from "./formats";
import type { Source } from "./model";

const doc = readFileSync(new URL("../docs/QUESTION-FORMAT.md", import.meta.url), "utf8");
const examples = [...doc.matchAll(/^```json\r?\n([\s\S]*?)^```/gm)].map((m) => JSON.parse(m[1]));

// One source file holding every excerpt, expanded the way the course builder does it.
const text = examples.map((q) => q.source.excerpt).join("\n\n");
const notes: Source = {
  id: "notes",
  title: "Notes",
  location: "sources/notes.md",
  author: "",
  kind: "Markdown",
  revisions: [{ id: "r1", text, original: text, name: "notes.md", modified: 0, created: 0 }],
  current: "r1",
  missing: false,
};
const expand = (author: unknown) =>
  expandQuestion(author, {
    sources: { notes },
    image: () => "data:image/png;base64,iVBORw0KGgo=",
  });

const textOf = (q: ChoiceItem, id: string) => q.options.find((o) => o.id === id)!.text;
const rotate = <T,>(xs: T[]) => [...xs.slice(1), xs[0]];
// "row=option" keys with the first row moved to a different option.
const misplace = (q: ChoiceItem) => {
  const [row, col] = q.key[0].split("=");
  return [`${row}=${q.options.find((o) => o.id !== col)!.id}`, ...q.key.slice(1)];
};

function responses(q: ChoiceItem): { right: string[]; wrong: string[] } {
  const other = () => q.options.find((o) => !q.key.includes(o.id))!.id;
  switch (q.format) {
    case "single-choice":
      return { right: q.key, wrong: [other()] };
    case "multiple-response":
      return { right: [...q.key].reverse(), wrong: q.key.slice(1) };
    case "category-sort":
    case "options-table":
    case "matching":
      return { right: q.key, wrong: misplace(q) };
    case "build-list":
    case "ordering":
      return { right: q.key, wrong: rotate(q.key) };
    case "tiered-order": {
      const steps = q.key.map((k) => k.split("="));
      const right = steps.sort((a, b) => Number(a[1]) - Number(b[1])).map(([id]) => id);
      return { right, wrong: [...right].reverse() };
    }
    case "fill-blank":
    case "exact-text":
      return { right: [textOf(q, q.key[0])], wrong: ["not the answer"] };
    case "cloze": {
      const right = q.rows!.map((r) => {
        const option = q.key.find((k) => k.startsWith(r.id + "="))!.split("=")[1];
        return `${r.id}=${textOf(q, option)}`;
      });
      return { right, wrong: [`${q.rows![0].id}=not the answer`, ...right.slice(1)] };
    }
    case "answer-reason":
      return { right: q.key, wrong: [q.key[0], "why=" + q.rows!.find((r) => "why=" + r.id !== q.key[1])!.id] };
    case "short-answer":
      return { right: ["My answer", MARKED, ...q.key], wrong: ["My answer", MARKED, ...q.key.slice(1)] };
    case "numeric":
    case "number-line":
      return { right: [q.key[0]], wrong: [String(Number(q.key[0]) + Number(q.key[1]) + 1)] };
    case "hotspot": {
      const [left, top, right, bottom] = q.key.map(Number);
      return { right: [String((left + right) / 2), String((top + bottom) / 2)], wrong: ["1", "1"] };
    }
    case "matrix":
      return { right: q.key.slice(2), wrong: [String(Number(q.key[2]) + 1), ...q.key.slice(3)] };
    case "plot-points":
      return { right: q.key, wrong: [String(Number(q.key[0]) + 1), ...q.key.slice(1)] };
    case "polynomial":
      return { right: [textOf(q, q.key[0])], wrong: [textOf(q, q.key[0]) + " + 1"] };
  }
}

describe("docs/QUESTION-FORMAT.md", () => {
  it("has exactly one example for every format, with unique ids", () => {
    expect(examples.map((q) => q.format).sort()).toEqual([...CHOICE_FORMATS].sort());
    expect(new Set(examples.map((q) => q.id)).size).toBe(examples.length);
  });

  it.each(examples.map((q) => [q.format, q]))("%s example is valid and grades as written", (_format, author) => {
    expect(author.source.id).toBe("notes");
    const q = validateItem(expand(author));
    const { right, wrong } = responses(q);
    expect(gradeChoice(q, right)).toBe(true);
    expect(gradeChoice(q, wrong)).toBe(false);
  });

  it("turns a draft into a practisable question with the documented check", () => {
    const line = /^"check": (\{.*\})\r?$/m.exec(doc)![1];
    expect(expand(examples[0]).meta?.status).toBe("draft");
    expect(expand({ ...examples[0], check: JSON.parse(line) }).meta?.status).toBe("reviewed");
  });
});

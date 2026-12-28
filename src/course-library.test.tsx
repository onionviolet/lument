import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sources } from "./Library";
import { blank } from "./model";

describe("note-first library", () => {
  it("opens notes immediately and keeps sources available as a separate section", () => {
    const w = blank();
    w.notes = [
      {
        id: "note",
        title: "Standalone counting note",
        body: "A short note",
        created: 1,
        updated: 1,
        authorship: "learner",
        reviewed: true,
      },
    ];
    w.sources = [
      {
        id: "source",
        title: "Long source inventory entry",
        location: "notes.txt",
        author: "",
        kind: "Plain text",
        current: "revision",
        revisions: [],
        missing: false,
      },
    ];
    const html = renderToStaticMarkup(
      <Sources
        w={w}
        act={() => undefined}
        open={() => {}}
        notify={() => {}}
        createCards={() => {}}
        createQuestions={() => {}}
        assist={() => {}} sendToBoard={() => {}} goOver={() => {}}
      />,
    );
    expect(html).toContain("Standalone counting note");
    expect(html).toContain("Library sections");
    expect(html).toContain("Sources · 1");
    expect(html).not.toContain("Long source inventory entry");
    expect(html).toContain("Inbox · no course");
    expect(html).toContain("Find a note");
  });
});

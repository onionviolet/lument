import { describe, it, expect } from "vitest";
import { blank } from "./model";
import { backup, validate } from "./storage";
import { pageText } from "./document-contract";

function fixture() {
  const w = blank();
  const pages = [
    { number: 1, text: "Original premise" },
    { number: 2, text: "A later passage: x < y and 你好" },
  ];
  w.sources = [
    {
      id: "source",
      title: "Synthetic PDF",
      location: "synthetic.pdf",
      author: "",
      kind: "PDF",
      current: "revision",
      missing: false,
      revisions: [
        {
          id: "revision",
          name: "synthetic.pdf",
          modified: 1,
          created: 1,
          original: "data:application/pdf;base64,JVBERg==",
          text: pageText(pages),
          extraction: {
            adapter: "pdfjs",
            version: "fixture",
            warnings: ["Synthetic test"],
            pages,
          },
        },
      ],
    },
  ];
  w.notes = [
    {
      id: "note",
      title: "Page note",
      body: "My response",
      sourceId: "source",
      sourceRevision: "revision",
      sourcePage: 2,
      excerpt: pages[1].text,
      created: 1,
      updated: 1,
      authorship: "learner",
      reviewed: true,
    },
  ];
  return w;
}

describe("portable document provenance", () => {
  it("retains exact originals, page text and note page through a backup; older sources remain valid", () => {
    const w = fixture();
    expect(validate(JSON.parse(JSON.stringify(backup(w))))).toEqual(w);
    delete w.sources[0].revisions[0].extraction;
    delete w.notes[0].sourcePage;
    expect(validate(backup(w))).toEqual(w);
  });
  it("refuses malformed page maps or mismatched extraction instead of accepting false citations", () => {
    for (const damage of [
      (w: ReturnType<typeof fixture>) => {
        w.sources[0].revisions[0].extraction!.pages![1].number = 7;
      },
      (w: ReturnType<typeof fixture>) => {
        w.sources[0].revisions[0].extraction!.pages![1].text =
          "Changed passage";
      },
      (w: ReturnType<typeof fixture>) => {
        w.notes[0].sourcePage = -2;
      },
      (w: ReturnType<typeof fixture>) => {
        w.sources[0].revisions[0].extraction!.warnings = [
          4 as unknown as string,
        ];
      },
    ]) {
      const w = fixture();
      damage(w);
      expect(() => validate(backup(w))).toThrow();
    }
  });
  it("never accepts invented DOCX page references", () => {
    const w = fixture();
    w.sources[0].revisions[0].extraction!.adapter = "mammoth";
    expect(() => validate(backup(w))).toThrow();
    delete w.sources[0].revisions[0].extraction!.pages;
    expect(() => validate(backup(w))).toThrow();
    delete w.notes[0].sourcePage;
    expect(validate(backup(w))).toEqual(w);
  });
});

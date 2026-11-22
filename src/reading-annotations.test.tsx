import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Rich } from "./ui";
import { readingGlossary } from "./ReadingAnnotations";
import { acceptArtifact, makeArtifact, parseDraft } from "./ai";
import { blank, type AIProvider, type Source } from "./model";

const provider: AIProvider = {
  id: "fixture",
  name: "Fixture",
  adapter: "ollama",
  locality: "device",
  endpoint: "http://localhost:11434",
  model: "fixture",
  capabilities: ["text", "structured"],
  enabled: true,
  permitted: true,
  contextChars: 8000,
  cost: 0,
  quality: 1,
  latency: 1,
};

describe("reading annotations", () => {
  it("renders authored glossary refs without transforming examples or guessing duplicates", () => {
    const markdown = [
      "A [[Widget]], an [[Alias]], and a [[Repeated]].",
      "",
      "`[[Widget]]`",
      "",
      "## TERMS",
      "",
      "Widget | Original definition | Alias",
      "Repeated | One",
      "Repeated | Two",
      "",
      "```text",
      "Fake | Example only",
      "```",
      "",
      "## Sources",
      "External | A citation",
    ].join("\n");
    expect([...readingGlossary(markdown).keys()]).toEqual(["widget", "alias"]);
    const html = renderToStaticMarkup(<Rich text={markdown} readingTerms />);
    expect(html.match(/role="tooltip"/g)).toHaveLength(2);
    expect(html).toContain("<code>[[Widget]]</code>");
    expect(html).toContain("[[Repeated]]");
  });

  it("only marks a quote that appears once in eligible Markdown text", () => {
    const html = renderToStaticMarkup(
      <Rich
        text={"A singular term. Repeat. Repeat."}
        annotations={[
          { quote: "singular term", detail: "Anchored note" },
          { quote: "Repeat", detail: "Ambiguous note" },
        ]}
      />,
    );
    expect(html).toContain("Anchored note");
    expect(html).not.toContain("Ambiguous note");
  });

  it("requires review and revalidates draft quotes on the exact saved PDF page", () => {
    const source: Source = {
      id: "source",
      title: "Fixture",
      location: "fixture.pdf",
      kind: "PDF",
      author: "",
      missing: false,
      current: "rev",
      revisions: [
        {
          id: "rev",
          name: "fixture.pdf",
          created: 1,
          modified: 1,
          original: "",
          text: "fixture",
          extraction: {
            adapter: "pdfjs",
            version: "fixture",
            warnings: [],
            pages: [
              { number: 1, text: "unique term" },
              { number: 2, text: "unique term and unique term" },
            ],
          },
        },
      ],
    };
    const draft = (sourcePage: number) =>
      makeArtifact(
        provider,
        "annotate",
        [
          {
            kind: "source",
            id: source.id,
            revision: source.current,
            sourcePage,
            text: "unique term",
            title: source.title,
          },
        ],
        "",
        JSON.stringify({
          annotations: [{ quote: "unique term", note: "A useful note." }],
        }),
      );
    const artifact = draft(1);
    const workspace = { ...blank(), sources: [source], artifacts: [artifact] };
    expect(parseDraft(artifact).type).toBe("annotate");
    expect(() => acceptArtifact(workspace, artifact)).toThrow(/review/i);
    const reviewed = { ...artifact, status: "reviewed" as const };
    const accepted = acceptArtifact(workspace, reviewed);
    expect(accepted.notes).toHaveLength(1);
    expect(accepted.notes[0]).toMatchObject({
      excerpt: "unique term",
      sourceRevision: "rev",
      sourcePage: 1,
      reviewed: true,
    });
    expect(() => acceptArtifact(accepted, reviewed)).toThrow(
      /already been accepted/,
    );
    expect(() =>
      acceptArtifact(workspace, { ...draft(2), status: "reviewed" }),
    ).toThrow(/ambiguous/);
  });
});

describe("glossary refs in Chinese text", () => {
  it("marks [[term]] inside a Chinese paragraph with the reading aid on or off", () => {
    const text = "七月的北京放了[[暑假]]。\n\n## Terms\n\n暑假 | summer vacation | shǔjià";
    for (const chineseReading of [false, true]) {
      const html = renderToStaticMarkup(<Rich text={text} readingTerms chineseReading={chineseReading} />);
      expect(html).toMatch(/<button type="button"[^>]*>暑假<\/button>/);
      expect(html).not.toContain("[[暑假]]");
    }
  });
});

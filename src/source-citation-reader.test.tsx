import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sources } from "./Library";
import { demo } from "./demo";
import type { QuestionSource } from "./assessment";

const noop = () => undefined;
function fixture() {
  const w = demo();
  const source = w.sources[0];
  const revision = source.revisions[0];
  revision.text = "Before. The synthetic cited passage. After.";
  const citation: QuestionSource = { id: source.id, revision: revision.id, title: source.title, excerpt: "The synthetic cited passage." };
  const render = (quote = citation) => renderToStaticMarkup(<Sources
    w={w} selected={source.id} initialRevision={quote.revision} initialPage={quote.page}
    quizCitation={quote} onReturnToQuiz={noop} act={noop} open={noop}
    notify={noop} createCards={noop} createQuestions={noop} assist={noop} sendToBoard={() => undefined} goOver={() => undefined} />);
  return { w, source, revision, citation, render };
}

it("keeps a saved exact citation visible in the normal reader and marks its matching text", () => {
  const { render } = fixture();
  const html = render();
  expect(html).toContain('aria-label="Cited passage"');
  expect(html).toContain("<blockquote>The synthetic cited passage.</blockquote>");
  expect(html).toContain("This exact passage is present");
  expect(html).toContain("Cited passage from the saved quiz question.");
  expect(html).toContain("Return to quiz");
  expect(html).toContain("Source details and revisions");
});

it("reports a quote absent from the saved revision without claiming a match", () => {
  const { citation, render } = fixture();
  const html = render({ ...citation, excerpt: "A quote absent from this source." });
  expect(html).toContain("<blockquote>A quote absent from this source.</blockquote>");
  expect(html).toContain("could not be located exactly");
  expect(html).not.toContain("This exact passage is present");
  expect(render({ ...citation, excerpt: "" })).toContain("No excerpt was saved");
});

it("checks only the cited PDF page and preserves the original-view control", () => {
  const { citation, revision, render } = fixture();
  revision.extraction = { adapter: "pdfjs", version: "fixture", warnings: [], pages: [
    { number: 1, text: citation.excerpt },
    { number: 2, text: "Different synthetic page." },
  ] };
  const found = render({ ...citation, page: 1 });
  expect(found).toContain("This exact passage is present");
  expect(found).toContain("Original page");
  const wrongPage = render({ ...citation, page: 2 });
  expect(wrongPage).toContain("could not be located exactly");
  expect(wrongPage).toContain("Different synthetic page.");
});

it("does not carry the citation marker to another source revision", () => {
  const { source, revision, citation, render } = fixture();
  source.revisions.push({ ...revision, id: "different-revision" });
  expect(render({ ...citation, revision: "unavailable" })).not.toContain('aria-label="Cited passage"');
});

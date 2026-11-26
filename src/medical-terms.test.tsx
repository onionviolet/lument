import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MedicalTerms, { termsIn } from "./MedicalTerms";
it("starts term definitions behind a closed native disclosure with assistance notice before its controls", () => {
  let opened = 0;
  const html = renderToStaticMarkup(<MedicalTerms text="Synthetic cyanosis question" onOpen={() => opened++} />);
  expect(html).toContain('<summary>Term help (definitions count as assistance)</summary>');
  expect(html).toContain("Opening this group does not count as help.");
  expect(html).not.toContain("<details open");
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toContain('class="medical-definition"');
  expect(opened).toBe(0);
});
it("keeps matching and source-bound glossary entries intact without inventing content", () => {
  const entries = [{ term: "C++", definition: "Synthetic meaning", sourceId: "s", revision: "r", sourceTitle: "Saved source" }];
  expect(termsIn("Read C++ output", entries)).toEqual(entries);
  expect(renderToStaticMarkup(<MedicalTerms text="Read C++ output" entries={entries} onOpen={() => {}} openSource={() => {}} />)).toContain("C++");
  expect(renderToStaticMarkup(<MedicalTerms text="No matching word" entries={entries} onOpen={() => {}} />)).toBe("");
});

import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { demo } from "./demo";
import StudyDecks from "./StudyDecks";
const noop = () => {};
it("shows direct card entry, labels samples and leaves authoring outside the study list", () => {
  const w = demo();
  w.questionDrafts = [{ id: "held", collectionId: "held", body: "PRIVATE DRAFT CONTENT", updated: 1 }];
  const html = renderToStaticMarkup(<StudyDecks w={w} change={noop} start={noop} resumeSession={noop} openSource={noop} openCourse={noop} manage={noop} add={noop} />);
  expect(html).toContain("Your decks");
  expect(html).toContain("Sample · ");
  expect(html).toContain("Study · Learn →");
  expect(html).not.toContain("PRIVATE DRAFT CONTENT");
  expect(html).not.toContain("Unfinished authoring drafts");
});

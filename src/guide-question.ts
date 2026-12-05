import { newItem, type ChoiceItem } from "./assessment";
import { currentRevision, type StudyGuide } from "./guide";
import { id, type Workspace } from "./model";

// The writer for meta.guideRef: start a question draft from one guide item. The
// draft is a status "draft" single-choice stub holding the guide's prompt, pinned
// to the guide revision it was read in. The learner finishes it in Make questions;
// a draft is never practiced or scored until reviewed.
export function draftQuestionFromGuideItem(w: Workspace, guide: StudyGuide, itemId: string, now = Date.now()): Workspace {
  const rev = currentRevision(guide);
  const block = rev.sheet.questions.find((q) => q.id === itemId);
  if (!block) throw new Error(`Item ${itemId} is not in the current revision of this guide.`);
  if (block.collected) throw new Error("Collected work is never turned into a question.");
  const source = guide.sourceId ? w.sources.find((s) => s.id === guide.sourceId) : undefined;
  const item: ChoiceItem = {
    ...newItem({ id: source?.id ?? "", revision: source?.revisions.at(-1)?.id ?? "", title: rev.sheet.title, excerpt: "" }),
    prompt: block.prompt,
    meta: { status: "draft", guideRef: { guideId: guide.id, revisionId: rev.id, itemId } },
  };
  const collection = { id: id(), title: `${rev.sheet.title}: ${itemId}`, items: [item], updated: now };
  return {
    ...w,
    questionDrafts: [...(w.questionDrafts || []), { id: id(), collectionId: collection.id, body: JSON.stringify(collection), updated: now }],
  };
}

import { answerRun, checkPractice, disclose, startRun, type ChoiceFormat } from "../assessment";
import { originsOf, pool, type Placed } from "../emt";
import { currentRevision, guideLock, itemView, policyFor, progressFor, type ItemStanding, type StudyGuide } from "../guide";
import type { Workspace } from "../model";

export type Linked = Placed & { itemId: string };

const wideFormats: ChoiceFormat[] = ["category-sort", "options-table", "hotspot"];

export function isWideDrill(format?: ChoiceFormat) {
  return format !== undefined && wideFormats.includes(format);
}

export function guideChoices(w: Workspace, guide: StudyGuide): Linked[] {
  if (guideLock(w, guide, Date.now())) return [];
  const revision = currentRevision(guide);
  const policy = policyFor(w, guide);
  const progress = progressFor(w, guide);
  const eligible = new Set(revision.sheet.questions.filter(item => {
    const view = itemView(guide, revision.id, item, policy, progress);
    return !view.collected && !view.disputed;
  }).map(item => item.id));

  return pool(w, { formats: ["single-choice", ...wideFormats] }).flatMap(question => {
    const ref = question.q.meta?.guideRef;
    return ref?.guideId === guide.id && ref.revisionId === revision.id && eligible.has(ref.itemId)
      ? [{ ...question, itemId: ref.itemId }] : [];
  });
}

// The item's own questions are the ways it is asked. Its neighbours' questions are other problems.
export function drillChoices(linked: Linked[], itemIds: string[], spot: string) {
  const index = itemIds.indexOf(spot);
  const from = (id?: string) => id === undefined ? [] : linked.filter(link => link.itemId === id);
  if (index < 0) return { own: [], nearby: [] };
  return { own: from(spot), nearby: [...from(itemIds[index - 1]), ...from(itemIds[index + 1])].slice(0, 5) };
}

export type SpotState = "miss" | "ok" | "part" | "none";

// One reading of an item from both histories: its drill questions and the check on the page.
export function spotState(drills: (boolean | undefined)[], page: ItemStanding = "open"): SpotState {
  if (page === "missed" || drills.includes(false)) return "miss";
  if (page !== "correct" && !drills.includes(true)) return "none";
  return drills.every(result => result === true) ? "ok" : "part";
}

export function beginDrill(w: Workspace, guide: StudyGuide, spot: string, questions: Linked[], revealed: Set<string>) {
  const items = questions.map(entry => entry.q);
  const collection = {
    id: questions.every(entry => entry.collectionId === questions[0].collectionId)
      ? questions[0].collectionId : "course-practice:" + guide.courseId,
    title: guide.title + " · " + spot, items, updated: Date.now(),
  };
  let next = startRun(w, collection, "practice", items, 0, Date.now(), { origins: originsOf(questions) });
  const runId = next.assessmentRuns!.at(-1)!.id;
  for (const q of items) {
    if (revealed.has(q.id)) next = disclose(next, runId, q.id, "reveal");
  }
  return { next, runId };
}

export function checkDrill(w: Workspace, runId: string, questionId: string, picked: string) {
  return checkPractice(answerRun(w, runId, questionId, [picked]), runId, questionId);
}

export type ReadingSpot = { itemId: string; top: number; scroll: number };

export function captureSpot(reader: HTMLElement, item: HTMLElement): ReadingSpot {
  return { itemId: item.id, top: item.getBoundingClientRect().top, scroll: reader.scrollTop };
}

export function returnToSpot(reader: HTMLElement, spot: ReadingSpot) {
  const item = reader.ownerDocument.getElementById(spot.itemId);
  if (item && reader.contains(item)) {
    reader.scrollTop += item.getBoundingClientRect().top - spot.top;
    item.focus({ preventScroll: true });
  } else {
    reader.scrollTop = spot.scroll;
  }
}

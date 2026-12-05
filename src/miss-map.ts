import { partOfItem, type AssessmentRun, type ChoiceItem } from "./assessment";
import { runLines } from "./emt";
import type { Workspace } from "./model";
import { toHash } from "./routes";

// XR4 miss map. For a submitted run, each missed item that carries meta.guideRef
// is grouped by guide, then by the guide style (the section) it sat in on the
// revision the question was made from. Everything else lands in one bucket.
// A rehearsal run also names the exam part each miss came from.
export interface MissEntry {
  itemId: string;
  prompt: string;
  /** The rehearsal part the question was drawn for, when the run records parts. */
  part?: string;
  /** Hash link to the guide block; absent when the guide is no longer in this library. */
  href?: string;
  /** The revision the question was written against, as "revision N" (1 is the first import). */
  revisionUsed?: string;
  /** True when the guide has moved on to a newer revision since. */
  newerRevision?: boolean;
  /** True when the block exists in the revision used. */
  inRevisionUsed?: boolean;
}
export interface MissSection {
  /** Style name from the revision used, or "Unknown section" when that item or revision is gone. */
  label: string;
  entries: MissEntry[];
}
export interface MissGroup {
  guideId: string;
  title: string;
  /** The guide was deleted after the question was made. */
  gone?: boolean;
  sections: MissSection[];
}
export interface MissMap {
  groups: MissGroup[];
  /** Missed items with no guide reference. */
  unlinked: MissEntry[];
  total: number;
}

export function guideBlockHref(courseId: string | undefined, guideId: string, itemId: string): string {
  return toHash(courseId
    ? { page: "courses", courseId, guideId, guideBlock: itemId }
    : { page: "guides", guideId, guideBlock: itemId });
}

const plain = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const brief = (q: ChoiceItem) => plain(q.prompt).slice(0, 140);

export function missMap(w: Workspace, run: AssessmentRun): MissMap {
  const map: MissMap = { groups: [], unlinked: [], total: 0 };
  if (run.submitted === undefined) return map;
  for (const line of runLines(w, run)) {
    if (line.correct || line.pending) continue;
    map.total++;
    const q = line.q;
    const ref = q.meta?.guideRef;
    const part = partOfItem(run, q.id)?.label;
    const base = { itemId: q.id, prompt: brief(q), ...(part ? { part } : {}) };
    if (!ref) {
      map.unlinked.push(base);
      continue;
    }
    const guide = w.guides?.find((g) => g.id === ref.guideId);
    let group = map.groups.find((g) => g.guideId === ref.guideId);
    if (!group) {
      group = { guideId: ref.guideId, title: guide?.title ?? "A guide no longer in this library", ...(guide ? {} : { gone: true }), sections: [] };
      map.groups.push(group);
    }
    const index = guide ? guide.revisions.findIndex((r) => r.id === ref.revisionId) : -1;
    const sheet = index >= 0 ? guide!.revisions[index].sheet : undefined;
    const block = sheet?.questions.find((x) => x.id === ref.itemId);
    const label = block ? sheet!.styles.find((s) => s.id === block.style)?.name ?? "Unknown section" : "Unknown section";
    let section = group.sections.find((s) => s.label === label);
    if (!section) group.sections.push((section = { label, entries: [] }));
    section.entries.push({
      ...base,
      ...(guide ? { href: guideBlockHref(guide.courseId, guide.id, ref.itemId) } : {}),
      revisionUsed: index >= 0 ? `revision ${index + 1}` : "a revision no longer kept",
      ...(guide && guide.current !== ref.revisionId ? { newerRevision: true } : {}),
      inRevisionUsed: !!block,
    });
  }
  return map;
}

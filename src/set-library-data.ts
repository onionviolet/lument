// Pure set-library queries used by the shell: which sets a scope shows,
// what a workspace search finds, and how a set is copied.
import { id, type SetData, type Workspace } from "./model";
import { manualOrder } from "./SetLibrary";
import type { QuestionCollection } from "./assessment";
import type { StudyGuide } from "./guide";

export type SetScope = "all" | "favorite" | "archived" | string;
export type SetSort = "recent" | "title" | "manual" | string;

const has = (text: string, query: string) =>
  text.toLocaleLowerCase().includes(query.toLocaleLowerCase());

// Sets for the library page: scope first (archive, favorites or a folder),
// then the library filter over titles, descriptions, terms, definitions and tags.
export function filterSets(w: Workspace, scope: SetScope, query: string, sort: SetSort): SetData[] {
  return w.sets
    .filter(
      (s) =>
        (scope === "archived" ? s.archived : !s.archived) &&
        (scope === "favorite"
          ? s.favorite
          : scope === "all" || scope === "archived"
            ? true
            : s.folderId === scope) &&
        (!query ||
          has(
            [s.title, s.description, ...s.cards.map((c) => c.term + " " + c.definition + " " + c.tags)].join(" "),
            query,
          )),
    )
    .sort((a, b) =>
      sort === "manual" ? manualOrder(a, b) : sort === "title" ? a.title.localeCompare(b.title) : b.updated - a.updated,
    );
}

/** Most question and guide results one search shows; `more` counts the rest. */
export const SEARCH_GROUP_CAP = 25;

export type QuestionMatch = { collection: QuestionCollection; itemId: string; snippet: string };
// A guide match is the guide itself (title) or one block of its current revision.
export type GuideMatch = { guide: StudyGuide; blockId?: string; blockTitle?: string; snippet: string };

const plain = (text: string) =>
  text.replace(/<[^>]*>/g, "").replace(/[*_`$\\]/g, "").replace(/\s+/g, " ").trim();

// About 140 characters around the first hit, so the match is visible.
function snippetAround(text: string, query: string): string {
  const flat = plain(text);
  const at = flat.toLocaleLowerCase().indexOf(query.trim().toLocaleLowerCase());
  const start = Math.max(0, at - 40);
  const end = Math.min(flat.length, start + 140);
  return (start > 0 ? "..." : "") + flat.slice(start, end) + (end < flat.length ? "..." : "");
}

export type SearchMatches = {
  sets: Workspace["sets"];
  sources: Workspace["sources"];
  notes: Workspace["notes"];
  artifacts: NonNullable<Workspace["artifacts"]>;
  courses: Workspace["courses"];
  questions: QuestionMatch[];
  guides: GuideMatch[];
  /** Questions and guide hits beyond the cap. */
  more: { questions: number; guides: number };
};

function searchQuestions(w: Workspace, query: string): QuestionMatch[] {
  const out: QuestionMatch[] = [];
  for (const c of w.questionCollections || [])
    for (const item of c.items) {
      const text = plain(item.prompt + " " + (item.case?.text ?? ""));
      if (has(text, query)) out.push({ collection: c, itemId: item.id, snippet: snippetAround(text, query) });
    }
  return out;
}

// Guide title, then each block prompt of the guide's current revision.
function searchGuides(w: Workspace, query: string): GuideMatch[] {
  const out: GuideMatch[] = [];
  for (const g of w.guides || []) {
    if (has(g.title, query)) out.push({ guide: g, snippet: g.title });
    const sheet = g.revisions.find((r) => r.id === g.current)?.sheet;
    for (const q of sheet?.questions ?? []) {
      const text = plain(q.prompt);
      if (has(text, query)) out.push({ guide: g, blockId: q.id, blockTitle: q.id, snippet: snippetAround(text, query) });
    }
  }
  return out;
}

// Workspace-wide search across sets (including card notes and explanations),
// current source text, notes, AI artifacts, courses, question stems and guide blocks.
export function searchWorkspace(w: Workspace, query: string): SearchMatches {
  const questions = searchQuestions(w, query);
  const guides = searchGuides(w, query);
  return {
    questions: questions.slice(0, SEARCH_GROUP_CAP),
    guides: guides.slice(0, SEARCH_GROUP_CAP),
    more: {
      questions: Math.max(0, questions.length - SEARCH_GROUP_CAP),
      guides: Math.max(0, guides.length - SEARCH_GROUP_CAP),
    },
    sets: w.sets.filter((s) =>
      has(
        s.title +
          " " +
          s.description +
          " " +
          s.cards
            .map((c) => c.term + " " + c.definition + " " + c.notes + " " + c.explanation + " " + c.tags)
            .join(" "),
        query,
      ),
    ),
    sources: w.sources.filter((s) =>
      has(s.title + " " + s.revisions.find((r) => r.id === s.current)?.text, query),
    ),
    notes: w.notes.filter((n) => has(n.title + " " + n.body + " " + n.excerpt, query)),
    artifacts: (w.artifacts || []).filter((a) => has(a.title + " " + a.body, query)),
    courses: w.courses.filter((c) => has(c.title + " " + c.description, query)),
  };
}

// A copy gets new set and card IDs, restarts card revisions and is never a demo.
export function copySet(s: SetData, now = Date.now()): SetData {
  return {
    ...structuredClone(s),
    id: id(),
    title: s.title + " (copy)",
    cards: s.cards.map((c) => ({ ...structuredClone(c), id: id(), revision: 1 })),
    updated: now,
    demo: false,
  };
}

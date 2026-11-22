// Pure set-library queries used by the shell: which sets a scope shows,
// what a workspace search finds, and how a set is copied.
import { id, type SetData, type Workspace } from "./model";
import { manualOrder } from "./SetLibrary";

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

export type SearchMatches = {
  sets: Workspace["sets"];
  sources: Workspace["sources"];
  notes: Workspace["notes"];
  artifacts: NonNullable<Workspace["artifacts"]>;
  courses: Workspace["courses"];
};

// Workspace-wide search across sets (including card notes and explanations),
// current source text, notes, AI artifacts and courses.
export function searchWorkspace(w: Workspace, query: string): SearchMatches {
  return {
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

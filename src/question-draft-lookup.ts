import type { QuestionDraft } from "./assessment";

export function indexQuestionDrafts(drafts: readonly QuestionDraft[]) {
  return [...drafts].sort((a, b) => b.updated - a.updated).map((draft) => {
    let title = draft.collectionId, count: number | undefined, background = false;
    let itemIds: string[] = [];
    try {
      const body = JSON.parse(draft.body);
      if (typeof body.title === "string" && body.title.trim()) title = body.title;
      if (Array.isArray(body.items)) {
        count = body.items.length;
        itemIds = body.items.map((item: { id?: unknown }) => typeof item?.id === "string" ? item.id : "");
      }
      background = body.id === draft.collectionId && draft.id === "agent-draft:" + encodeURIComponent(draft.collectionId);
    } catch { /* Preserve the saved collection-ID fallback for unreadable drafts. */ }
    return { draft, title, count, background, itemIds };
  });
}
export function findQuestionDrafts(entries: ReturnType<typeof indexQuestionDrafts>, query: string) {
  const text = query.trim();
  const exact = entries.flatMap((entry) => {
    const itemIndex = entry.itemIds.indexOf(text);
    return text && (entry.draft.id === text || entry.draft.collectionId === text || itemIndex >= 0)
      ? [{ ...entry, itemIndex: itemIndex >= 0 ? itemIndex : undefined }] : [];
  });
  if (exact.length) return exact;
  return entries.filter((entry) => entry.title.toLocaleLowerCase().includes(text.toLocaleLowerCase()))
    .map((entry) => ({ ...entry, itemIndex: undefined as number | undefined }));
}
export function questionDraftTarget(drafts: readonly QuestionDraft[], draftId: string, itemId?: string, pageSize = 8) {
  const draft = drafts.find((entry) => entry.id === draftId);
  if (!draft) throw new Error("This unfinished draft is unavailable. It may have been saved or removed.");
  let body;
  try { body = JSON.parse(draft.body); } catch { throw new Error("This draft cannot be opened. Its saved body is unreadable."); }
  if (!Array.isArray(body.items)) throw new Error("This draft cannot be opened. Its saved questions are unavailable.");
  const index = itemId === undefined ? 0 : body.items.findIndex((item: { id?: unknown }) => item.id === itemId);
  if (index < 0) throw new Error("This question is no longer in the unfinished draft. Search its latest receipt identifiers.");
  return { draft, page: Math.floor(index / pageSize), itemId };
}

import type { Card, Workspace } from "./model";
import type { ChoiceItem } from "./assessment";

// Media (card images, uploaded source originals) lives in the `blobs` store,
// keyed by SHA-256. Workspace records hold `lumen-blob:<hex>` references.
export const REF = "lumen-blob:";
export const isRef = (x: unknown): x is string =>
  typeof x === "string" && /^lumen-blob:[0-9a-f]{64}$/.test(x);
export const refHash = (ref: string) => ref.slice(REF.length);
export const isDataUrl = (x: unknown): x is string =>
  typeof x === "string" && /^data:[^,]*;base64,/.test(x);

export interface StoredBlob {
  blob: Blob;
  type: string;
  size: number;
}

export async function sha256(bytes: ArrayBuffer | Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(d)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export function dataUrlBytes(url: string) {
  const comma = url.indexOf(",");
  const type = url.slice(5, url.indexOf(";"));
  const bin = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { type, bytes };
}
export async function bytesToDataUrl(blob: Blob, type = blob.type) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(s)}`;
}

// Every field that may carry media. Session snapshots carry card copies.
type Visit = (value: string | undefined) => string | undefined;
function mapCard(c: Card, f: Visit): Card {
  const termImage = f(c.termImage),
    definitionImage = f(c.definitionImage);
  if (termImage === c.termImage && definitionImage === c.definitionImage)
    return c;
  const next = { ...c, termImage, definitionImage };
  if (next.termImage === undefined) delete next.termImage;
  if (next.definitionImage === undefined) delete next.definitionImage;
  return next;
}
// Question images (`image.src`) live in collections, in the frozen items of runs and
// attempts, and as refs inside authoring-draft JSON.
function mapItem(q: ChoiceItem, f: Visit): ChoiceItem {
  if (!q.image) return q;
  const src = f(q.image.src);
  return src === undefined || src === q.image.src
    ? q
    : { ...q, image: { ...q.image, src } };
}
const DRAFT_REF = /lumen-blob:[0-9a-f]{64}/g;
// Returns a workspace with media fields mapped; untouched objects keep identity.
export function mapMedia(w: Workspace, f: Visit): Workspace {
  const same = <T>(a: T[], b: T[]) => a.every((x, i) => x === b[i]);
  const sets = w.sets.map((s) => {
    const cards = s.cards.map((c) => mapCard(c, f));
    return same(cards, s.cards) ? s : { ...s, cards };
  });
  const sessions = w.sessions.map((s) => {
    const questions = s.questions.map((q) => {
      const card = mapCard(q.card, f);
      return card === q.card ? q : { ...q, card };
    });
    return same(questions, s.questions) ? s : { ...s, questions };
  });
  function mapSource(s: Workspace["sources"][number]) {
    const revisions = s.revisions.map((r) => {
      // Only uploaded originals are media; pasted sources keep their exact text.
      if (!isDataUrl(r.original) && !isRef(r.original)) return r;
      const original = f(r.original) ?? "";
      return original === r.original ? r : { ...r, original };
    });
    return same(revisions, s.revisions) ? s : { ...s, revisions };
  }
  const sources = w.sources.map(mapSource);
  const readings = w.readingImports?.map((draft) => {
    if (draft.status !== "pending") return draft;
    const source = mapSource(draft.source);
    return source === draft.source ? draft : { ...draft, source };
  });
  const collections = w.questionCollections?.map((c) => {
    const items = c.items.map((q) => mapItem(q, f));
    return same(items, c.items) ? c : { ...c, items };
  });
  const runs = w.assessmentRuns?.map((r) => {
    const items = r.items.map((q) => mapItem(q, f));
    return same(items, r.items) ? r : { ...r, items };
  });
  const attempts = w.questionAttempts?.map((a) => {
    const snapshot = mapItem(a.snapshot, f);
    return snapshot === a.snapshot ? a : { ...a, snapshot };
  });
  // Deleted sets keep their media until they leave Recently deleted.
  const trash = w.trash?.map((t) => {
    if (t.kind !== "set") return t;
    const cards = t.item.cards.map((c) => mapCard(c, f));
    return same(cards, t.item.cards) ? t : { ...t, item: { ...t.item, cards } };
  });
  const drafts = w.questionDrafts?.map((d) => {
    const body = d.body.replace(DRAFT_REF, (m) => f(m) ?? m);
    return body === d.body ? d : { ...d, body };
  });
  const same2 = <T>(a: T[] | undefined, b: T[] | undefined) =>
    !a || !b || same(a, b);
  // AI drafts are text that may refer to pictures, also in their original and earlier versions.
  const inText = (text: string) => text.replace(DRAFT_REF, (m) => f(m) ?? m);
  const artifacts = w.artifacts?.map((a) => {
    const body = inText(a.body), original = a.original && inText(a.original), versions = a.versions?.map((v) => { const text = inText(v.body); return text === v.body ? v : { ...v, body: text }; });
    return body === a.body && original === a.original && same2(versions, a.versions) ? a : { ...a, body, original, versions };
  });
  const boards = w.boards?.map((b) => {
    const cards = b.cards.map((c) => {
      if (!c.picture) return c;
      const src = f(c.picture.src);
      return src === undefined || src === c.picture.src ? c : { ...c, picture: { ...c.picture, src } };
    });
    return same(cards, b.cards) ? b : { ...b, cards };
  });
  return same(sets, w.sets) &&
    same2(boards, w.boards) &&
    same(sessions, w.sessions) &&
    same(sources, w.sources) &&
    same2(collections, w.questionCollections) &&
    same2(runs, w.assessmentRuns) &&
    same2(attempts, w.questionAttempts) &&
    same2(drafts, w.questionDrafts) &&
    same2(artifacts, w.artifacts) &&
    same2(trash, w.trash) &&
    same2(readings, w.readingImports)
    ? w
    : {
        ...w,
        sets,
        sessions,
        sources,
        ...(boards ? { boards } : {}),
        ...(collections ? { questionCollections: collections } : {}),
        ...(runs ? { assessmentRuns: runs } : {}),
        ...(attempts ? { questionAttempts: attempts } : {}),
        ...(drafts ? { questionDrafts: drafts } : {}),
        ...(artifacts ? { artifacts } : {}),
        ...(trash ? { trash } : {}),
        ...(readings ? { readingImports: readings } : {}),
      };
}
export function mediaRefs(w: Workspace) {
  const refs = new Set<string>();
  mapMedia(w, (v) => {
    if (isRef(v)) refs.add(v);
    return v;
  });
  return refs;
}
// Replace data URLs with refs, collecting the blobs to store.
export async function externalize(w: Workspace) {
  const found = new Set<string>();
  mapMedia(w, (v) => {
    if (isDataUrl(v)) found.add(v);
    return v;
  });
  const blobs = new Map<string, StoredBlob>(),
    refOf = new Map<string, string>();
  for (const url of found) {
    const { type, bytes } = dataUrlBytes(url);
    const hash = await sha256(bytes);
    blobs.set(hash, {
      blob: new Blob([bytes], { type }),
      type,
      size: bytes.length,
    });
    refOf.set(url, REF + hash);
  }
  return {
    workspace: found.size ? mapMedia(w, (v) => (v && refOf.get(v)) || v) : w,
    blobs,
  };
}
export async function blobToRef(blob: Blob) {
  const hash = await sha256(await blob.arrayBuffer());
  return {
    ref: REF + hash,
    stored: { blob, type: blob.type, size: blob.size },
  };
}

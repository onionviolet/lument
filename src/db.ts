import type { ReadingImport } from "./reading-intake";
import type { StudyFileProposal } from "./study-files";
import type { SetData, Workspace } from "./model";
import type { QuestionCollection, QuestionDraft } from "./assessment";
import {
  externalize,
  blobToRef,
  dataUrlBytes,
  isDataUrl,
  type StoredBlob,
} from "./media";

// Schema v2 storage. Each object is its own record, media lives in `blobs`, and a
// save writes only records whose object identity changed since the last save.
// The v1 database is read once for migration and never rewritten apart from a
// guard that stops old-build tabs from saving into it. See docs/SCHEMA-V2-DESIGN.md.
export const V1_DB = "lumen-learning";
export const V2_DB = "lumen-learning-v2";
const STORES = ["meta", "blobs", "objects", "history", "reviews"] as const;
type Store = (typeof STORES)[number];
type Field = Exclude<keyof Workspace, "schema" | "preferences" | "ai">;
const KINDS: {
  field: Field;
  store: Store;
  prefix: string;
  key: (x: any) => string;
  optional?: boolean;
}[] = [
  { field: "sets", store: "objects", prefix: "set", key: (x) => x.id },
  { field: "folders", store: "objects", prefix: "folder", key: (x) => x.id },
  { field: "sources", store: "objects", prefix: "source", key: (x) => x.id },
  { field: "notes", store: "objects", prefix: "note", key: (x) => x.id },
  { field: "fileCourses", store: "objects", prefix: "file-course", key: (x) => x.id, optional: true },
  { field: "studyFiles", store: "objects", prefix: "study-file", key: (x) => x.id, optional: true },
  { field: "studyFileProposals", store: "objects", prefix: "study-file-proposal", key: (x) => x.id, optional: true },
  { field: "courses", store: "objects", prefix: "course", key: (x) => x.id },
  { field: "readingImports", store: "objects", prefix: "reading-import", key: (x) => x.id, optional: true },
  { field: "trash", store: "objects", prefix: "trash", key: (x) => x.id, optional: true },
  {
    field: "questionCollections",
    store: "objects",
    prefix: "collection",
    key: (x) => x.id,
    optional: true,
  },
  {
    field: "questionDrafts",
    store: "objects",
    prefix: "draft",
    key: (x) => x.id,
    optional: true,
  },
  {
    field: "artifacts",
    store: "objects",
    prefix: "artifact",
    key: (x) => x.id,
    optional: true,
  },
  { field: "guides", store: "objects", prefix: "guide", key: (x) => x.id, optional: true },
  { field: "guideProgress", store: "objects", prefix: "guide-progress", key: (x) => x.id, optional: true },
  { field: "coursePolicies", store: "objects", prefix: "course-policy", key: (x) => x.id, optional: true },
  { field: "examProfiles", store: "objects", prefix: "exam-profile", key: (x) => x.id, optional: true },
  { field: "sessions", store: "history", prefix: "session", key: (x) => x.id },
  { field: "guideAttempts", store: "history", prefix: "gattempt", key: (x) => x.id, optional: true },
  {
    field: "assessmentRuns",
    store: "history",
    prefix: "run",
    key: (x) => x.id,
    optional: true,
  },
  {
    field: "questionAttempts",
    store: "history",
    prefix: "qattempt",
    key: (x) => x.id,
    optional: true,
  },
  {
    field: "questionMarks",
    store: "history",
    prefix: "qmark",
    key: (x) => x.id,
    optional: true,
  },
  { field: "evidence", store: "history", prefix: "evidence", key: (x) => x.id },
  {
    field: "reviews",
    store: "reviews",
    prefix: "review",
    key: (x) => `${x.cardId}:${x.revision}`,
  },
];

let db: IDBDatabase | undefined;
let generation = 0;
let lastSaved: Workspace | null = null;
let mode: "v2" | "v1" = "v2";
let notice = "";
// A message about the storage upgrade for the app to show once.
export const storageNotice = () => notice;

const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
function done(tx: IDBTransaction, failure?: () => unknown) {
  return new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onabort = () =>
      no(failure?.() || tx.error || new Error("Storage write aborted."));
    tx.onerror = () => {};
  });
}
export async function open() {
  if (db) return db;
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(V2_DB, 1);
    r.onupgradeneeded = () => {
      for (const s of STORES) r.result.createObjectStore(s);
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close();
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () =>
      reject(new Error("Close other Lumen tabs to finish opening storage."));
  });
  return db;
}

// ---- v1 (read for migration, and the fallback path if migration fails) ----
let v1db: IDBDatabase | undefined;
let v1generation = 0;
async function openV1(create: boolean) {
  if (v1db) return v1db;
  return new Promise<IDBDatabase | undefined>((resolve, reject) => {
    const r = indexedDB.open(V1_DB, 1);
    r.onupgradeneeded = (e) => {
      // Opening must not create an empty v1 database just to look for one.
      if (e.oldVersion === 0 && !create) r.transaction!.abort();
      else r.result.createObjectStore("workspace");
    };
    r.onsuccess = () => {
      v1db = r.result;
      v1db.onversionchange = () => v1db?.close();
      resolve(v1db);
    };
    r.onerror = (e) => {
      if (!create) {
        e.preventDefault();
        resolve(undefined);
      } else reject(r.error);
    };
  });
}
async function readV1() {
  const d = await openV1(false);
  if (!d) return null;
  const tx = d.transaction("workspace", "readonly"),
    s = tx.objectStore("workspace");
  const data = s.get("data"),
    g = s.get("generation"),
    moved = s.get("movedTo");
  await done(tx);
  return {
    data: (data.result as Workspace | undefined) || null,
    generation: (g.result as number) || 0,
    moved: !!moved.result,
  };
}
async function saveV1(w: Workspace) {
  const d = await openV1(true);
  const tx = d!.transaction("workspace", "readwrite"),
    store = tx.objectStore("workspace");
  const g = store.get("generation");
  g.onsuccess = () => {
    if ((g.result || 0) !== v1generation) return tx.abort();
    store.put(w, "data");
    store.put(v1generation + 1, "generation");
  };
  await done(
    tx,
    () =>
      new Error(
        "Another tab changed this workspace. Export your draft before reloading.",
      ),
  );
  v1generation++;
}
// Old builds compare this key before every save; a value they never wrote makes
// their next save abort instead of diverging from v2.
const MOVED_GENERATION = -2;
async function guardV1() {
  const d = await openV1(false);
  if (!d) return;
  const tx = d.transaction("workspace", "readwrite"),
    store = tx.objectStore("workspace");
  store.put(MOVED_GENERATION, "generation");
  store.put(V2_DB, "movedTo");
  await done(tx);
}

// ---- v2 read ----
async function readAll(d: IDBDatabase) {
  const tx = d.transaction(STORES, "readonly");
  const pairs = (s: Store) =>
    Promise.all([
      req(tx.objectStore(s).getAllKeys()),
      req(tx.objectStore(s).getAll()),
    ]);
  const [meta, objects, history, reviews] = await Promise.all([
    pairs("meta"),
    pairs("objects"),
    pairs("history"),
    pairs("reviews"),
  ]);
  await done(tx);
  const m = new Map(meta[0].map((k, i) => [k as string, meta[1][i]]));
  if (m.get("generation") === undefined) return null;
  const records = new Map<string, unknown>();
  for (const [keys, values] of [objects, history, reviews])
    keys.forEach((k, i) => records.set(k as string, values[i]));
  const w: any = { schema: 1, preferences: m.get("preferences") };
  if (m.has("ai")) w.ai = m.get("ai");
  for (const k of KINDS) {
    const order = m.get("order:" + k.field) as string[] | undefined;
    if (!order) {
      if (!k.optional) w[k.field] = [];
      continue;
    }
    w[k.field] = order.map((key) => {
      const v = records.get(k.prefix + ":" + key);
      if (v === undefined)
        throw new Error(`Stored ${k.field} record ${key} is missing.`);
      return v;
    });
  }
  return { w: w as Workspace, generation: m.get("generation") as number };
}

// ---- v2 write ----
interface Plan {
  puts: [Store, string, unknown][];
  deletes: [Store, string][];
  meta: [string, unknown][];
  metaDeletes: string[];
}
function diff(prev: Workspace | null, next: Workspace): Plan {
  const plan: Plan = { puts: [], deletes: [], meta: [], metaDeletes: [] };
  if (!prev || prev.preferences !== next.preferences)
    plan.meta.push(["preferences", next.preferences]);
  if (!prev || prev.ai !== next.ai) {
    if (next.ai === undefined) plan.metaDeletes.push("ai");
    else plan.meta.push(["ai", next.ai]);
  }
  for (const k of KINDS) {
    const a = (prev?.[k.field] as any[] | undefined) || undefined,
      b = next[k.field] as any[] | undefined;
    if (prev && a === b) continue;
    const before = new Map((a || []).map((x) => [k.key(x), x]));
    const keys = (b || []).map(k.key);
    if (new Set(keys).size !== keys.length)
      throw new Error(`Duplicate ${k.field} keys cannot be stored separately.`);
    (b || []).forEach((x, i) => {
      if (before.get(keys[i]) !== x)
        plan.puts.push([k.store, k.prefix + ":" + keys[i], x]);
    });
    const now = new Set(keys);
    for (const key of before.keys())
      if (!now.has(key)) plan.deletes.push([k.store, k.prefix + ":" + key]);
    const oldKeys = (a || []).map(k.key);
    if (b === undefined) {
      if (a !== undefined || !prev) plan.metaDeletes.push("order:" + k.field);
    } else if (
      !prev ||
      a === undefined ||
      keys.join("\u0000") !== oldKeys.join("\u0000")
    )
      plan.meta.push(["order:" + k.field, keys]);
  }
  return plan;
}
// Records that may carry media are externalized before they are written.
async function externalizePuts(plan: Plan) {
  const pick = (prefix: string) =>
    plan.puts.filter(([, key]) => key.startsWith(prefix + ":"));
  const sets = pick("set"),
    sessions = pick("session"),
    sources = pick("source"),
    trash = pick("trash");
  if (!sets.length && !sessions.length && !sources.length && !trash.length)
    return new Map<string, StoredBlob>();
  const partial = {
    sets: sets.map((p) => p[2]),
    sessions: sessions.map((p) => p[2]),
    sources: sources.map((p) => p[2]),
    trash: trash.map((p) => p[2]),
  } as unknown as Workspace;
  const { workspace, blobs } = await externalize(partial);
  sets.forEach((p, i) => (p[2] = workspace.sets[i]));
  trash.forEach((p, i) => (p[2] = workspace.trash![i]));
  sessions.forEach((p, i) => (p[2] = workspace.sessions[i]));
  sources.forEach((p, i) => (p[2] = workspace.sources[i]));
  return blobs;
}
const STALE =
  "Another tab changed this workspace. Export your draft before reloading.";
async function commit(plan: Plan, blobs: Map<string, StoredBlob>) {
  const d = await open();
  const tx = d.transaction(STORES, "readwrite");
  const meta = tx.objectStore("meta");
  let stale = false;
  const g = meta.get("generation");
  g.onsuccess = () => {
    if ((g.result ?? 0) !== generation) {
      stale = true;
      return tx.abort();
    }
    const blobStore = tx.objectStore("blobs");
    for (const [hash, b] of blobs) {
      const has = blobStore.count(hash);
      has.onsuccess = () => {
        if (!has.result) blobStore.put(b, hash);
      };
    }
    for (const [s, key, v] of plan.puts) tx.objectStore(s).put(v, key);
    for (const [s, key] of plan.deletes) tx.objectStore(s).delete(key);
    for (const [key, v] of plan.meta) meta.put(v, key);
    for (const key of plan.metaDeletes) meta.delete(key);
    meta.put(2, "schema");
    meta.put(generation + 1, "generation");
  };
  await done(tx, () => (stale ? new Error(STALE) : undefined));
  generation++;
}

// Key-order-insensitive serialization, for comparing a reread copy with its source.
export const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  );
// ---- public API (same shape as v1) ----
// One stored set, read without touching the save path's generation or diff base.
export async function readSet(id: string): Promise<SetData | undefined> {
  const tx = (await open()).transaction("objects", "readonly");
  const value = await req(tx.objectStore("objects").get("set:" + id));
  return value as SetData | undefined;
}
// Targeted readback must not reset the save path's generation or diff base.
export async function readQuestionRecords(targets: readonly { kind: "draft" | "collection"; id: string }[]) {
  const tx = (await open()).transaction("objects", "readonly");
  const finished = done(tx);
  const values = await Promise.all(targets.map(async (target) => {
    const value = await req<QuestionDraft | QuestionCollection | undefined>(tx.objectStore("objects").get(target.kind + ":" + target.id));
    return value ? { kind: target.kind, id: target.id, value } : undefined;
  }));
  await finished;
  return values.filter((value): value is NonNullable<typeof value> => value !== undefined);
}
export async function readReadingImport(id: string): Promise<ReadingImport | undefined> {
  const tx = (await open()).transaction("objects", "readonly");
  return req(tx.objectStore("objects").get("reading-import:" + id));
}
export async function readStudyFileProposal(id: string): Promise<StudyFileProposal | undefined> {
  const tx = (await open()).transaction("objects", "readonly");
  return req(tx.objectStore("objects").get("study-file-proposal:" + id));
}

export async function load(): Promise<Workspace | null> {
  const d = await open();
  const stored = await readAll(d);
  if (stored) {
    generation = stored.generation;
    lastSaved = stored.w;
    mode = "v2";
    return stored.w;
  }
  const v1 = await readV1();
  if (!v1?.data) return null;
  if (v1.moved) {
    // v2 was emptied after a migration; never silently resurrect the frozen v1 copy.
    return null;
  }
  return migrate(v1.data, v1.generation);
}
async function migrate(data: Workspace, v1gen: number) {
  try {
    const { workspace, blobs } = await externalize(data);
    const plan = diff(null, workspace);
    plan.meta.push([
      "migration",
      { from: 1, v1Generation: v1gen, at: Date.now(), blobs: blobs.size },
    ]);
    generation = 0;
    await commit(plan, blobs);
    const check = await readAll(await open());
    if (!check || stable(check.w) !== stable(workspace))
      throw new Error("The upgraded copy did not match the original.");
    for (const hash of blobs.keys())
      if (!(await getBlob(hash)))
        throw new Error("An upgraded media file is missing.");
    await guardV1();
    lastSaved = check.w;
    notice = `Storage upgraded. ${blobs.size} media files now load only when shown. The previous copy is kept unchanged.`;
    return check.w;
  } catch (e) {
    if ((e as Error).message === STALE) {
      // Another tab migrated first; use its result.
      const stored = await readAll(await open());
      if (stored) {
        generation = stored.generation;
        lastSaved = stored.w;
        return stored.w;
      }
    }
    await resetV2();
    mode = "v1";
    v1generation = v1gen;
    notice = `Storage upgrade failed (${(e as Error).message}). Lumen kept using the previous storage; nothing was lost.`;
    return data;
  }
}
async function resetV2() {
  db?.close();
  db = undefined;
  generation = 0;
  await new Promise<void>((ok) => {
    const r = indexedDB.deleteDatabase(V2_DB);
    r.onsuccess = r.onerror = r.onblocked = () => ok();
  });
}
let saveChain = Promise.resolve();
export function save(w: Workspace): Promise<void> {
  // Build each diff only after the preceding save has committed. Otherwise a
  // quick second save (including an undo) can use an obsolete diff base while
  // the first save is still externalizing media or writing its transaction.
  const pending = saveChain.then(() => saveWorkspace(w));
  saveChain = pending.catch(() => {});
  return pending;
}
async function saveWorkspace(w: Workspace) {
  if (mode === "v1") return saveV1(w);
  if (!db)
    throw new Error("Storage is unavailable. Your draft stays in this tab.");
  const plan = diff(lastSaved, w);
  const blobs = await externalizePuts(plan);
  await commit(plan, blobs);
  lastSaved = w;
}
// First run seeds a workspace. If another tab seeded first, its save wins and
// this tab adopts the stored workspace instead of showing an empty one (F33).
export async function loadOrSeed(seed: () => Workspace) {
  const stored = await load();
  if (stored) return stored;
  const state = seed();
  try {
    await save(state);
    return state;
  } catch (e) {
    const winner = await load();
    if (winner) return winner;
    throw e;
  }
}

// ---- media ----
export async function getBlob(hash: string) {
  const d = await open();
  const tx = d.transaction("blobs", "readonly");
  const r = await req(tx.objectStore("blobs").get(hash));
  return r as StoredBlob | undefined;
}
// Content-addressed, so storing ahead of the record that refers to it is safe.
export async function putBlobs(blobs: Map<string, StoredBlob>) {
  if (!blobs.size) return;
  const d = await open();
  const tx = d.transaction("blobs", "readwrite"),
    s = tx.objectStore("blobs");
  for (const [hash, b] of blobs) {
    const has = s.count(hash);
    has.onsuccess = () => {
      if (!has.result) s.put(b, hash);
    };
  }
  await done(tx);
}
export async function listBlobs() {
  const d = await open();
  const tx = d.transaction("blobs", "readonly"),
    s = tx.objectStore("blobs");
  const [keys, values] = await Promise.all([
    req(s.getAllKeys()),
    req(s.getAll()),
  ]);
  return keys.map((k, i) => ({
    hash: k as string,
    size: (values[i] as StoredBlob).size,
    type: (values[i] as StoredBlob).type,
  }));
}
export async function deleteBlobs(hashes: string[]) {
  const d = await open();
  const tx = d.transaction("blobs", "readwrite");
  for (const h of hashes) tx.objectStore("blobs").delete(h);
  await done(tx);
}
export const storageMode = () => mode;
// Store media as it enters the workspace, so the in-memory copy holds only a ref.
// In the v1 fallback the data URL stays inline, as before.
export async function storeMedia(value: Blob | string) {
  if (typeof value === "string" && !isDataUrl(value)) return value;
  if (mode === "v1")
    return typeof value === "string"
      ? value
      : await new Promise<string>((ok, no) => {
          const r = new FileReader();
          r.onload = () => ok(String(r.result));
          r.onerror = () => no(r.error);
          r.readAsDataURL(value);
        });
  const blob =
    typeof value === "string"
      ? (({ type, bytes }) => new Blob([bytes], { type }))(dataUrlBytes(value))
      : value;
  const { ref, stored } = await blobToRef(blob);
  await putBlobs(new Map([[ref.slice(11), stored]]));
  return ref;
}

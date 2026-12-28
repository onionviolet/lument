import type { ReadingImport } from "./reading-intake";
import type { StudyFileProposal } from "./study-files";
import type { SetData, Workspace } from "./model";
import { READS_ONLY, readsOnly } from "./owner";
import { readZip } from "./zip";
import type { QuestionCollection, QuestionDraft } from "./assessment";
import {
  externalize,
  blobToRef,
  dataUrlBytes,
  isDataUrl,
  mediaRefs,
  refHash,
  sha256,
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
  { field: "boards", store: "objects", prefix: "board", key: (x) => x.id, optional: true },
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

/** How each list tells its records apart. */
export const RECORD_KEYS: ReadonlyMap<string, (x: any) => string> = new Map(KINDS.map((k) => [k.field, k.key]));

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
  let absent = false;
  return new Promise<IDBDatabase | undefined>((resolve, reject) => {
    const r = indexedDB.open(V1_DB, 1);
    r.onupgradeneeded = (e) => {
      // Opening must not create an empty v1 database just to look for one.
      if (e.oldVersion === 0 && !create) { absent = true; r.transaction!.abort(); }
      else r.result.createObjectStore("workspace");
    };
    r.onsuccess = () => {
      v1db = r.result;
      v1db.onversionchange = () => v1db?.close();
      resolve(v1db);
    };
    r.onerror = (e) => {
      // Any other failure means there may be a library here that can't be read right now.
      if (absent) {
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
  let stale = false;
  g.onsuccess = () => {
    if ((g.result || 0) !== v1generation) { stale = true; return tx.abort(); }
    store.put(w, "data");
    store.put(v1generation + 1, "generation");
  };
  await done(tx, () => (stale ? new Error(STALE) : undefined));
  v1generation++;
}
/** Whether the old storage still takes saves. A finished move closed it, and `movedTo` says so. */
async function v1Open() {
  const d = await openV1(false);
  if (!d) return false;
  const tx = d.transaction("workspace", "readonly"), s = tx.objectStore("workspace"), moved = s.get("movedTo"), data = s.count("data");
  await done(tx);
  return !moved.result && data.result > 0;
}
/** A move that was cut off at its very end left two copies that are the same, pictures included. Closing the old one is all that was missing. */
async function finishMove(older: Workspace, was: number, newer: Workspace) {
  if (readsOnly()) return false;
  const { workspace, blobs } = await externalize(older);
  if (stable(workspace) !== stable(newer)) return false;
  for (const [hash, want] of blobs) if ((await getBlob(hash))?.size !== want.size) return false;
  const tx = (await openV1(false))!.transaction("workspace", "readwrite"), s = tx.objectStore("workspace"), g = s.get("generation");
  // Only if nobody has saved there since it was read. The library in it stays.
  g.onsuccess = () => { if ((g.result || 0) !== was) return tx.abort(); s.put(-2, "generation"); s.put(V2_DB, "movedTo"); };
  return done(tx).then(() => true, () => false);
}
/** Two copies of the library, neither of which is known to be the whole one. Nothing here writes to either. */
export interface TwoCopies { older: Workspace; newer: Workspace }
export const TWO_COPIES = "This device has two copies of your library. Lumen opened neither and changed nothing.";
/**
 * Both copies, when an earlier version of Lumen was cut off while it moved the library to the new storage. Which one
 * is whole can't be told, so nobody guesses: Lumen opens neither and offers a file of each.
 */
export async function twoCopies(): Promise<TwoCopies | undefined> {
  // The quick look comes first, since a moved library stops here on every start. Old storage that can't be read right
  // now is looked at again next time. Nothing clears it meanwhile.
  if (!(await v1Open().catch(() => false))) return undefined;
  const newer = await readAll(await open()), older = newer && await readV1();
  if (!newer || !older?.data || older.moved || await finishMove(older.data, older.generation, newer.w)) return undefined;
  return { older: older.data, newer: newer.w };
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
    // The name each record is stored under, so a missing ID and the word "undefined" count as the same.
    const name = (x: any) => String(k.key(x)), before = new Map((a || []).map((x) => [name(x), x]));
    const keys = (b || []).map(name);
    if (new Set(keys).size !== keys.length)
      throw new Error(`Duplicate ${k.field} keys cannot be stored separately.`);
    (b || []).forEach((x, i) => {
      if (before.get(keys[i]) !== x)
        plan.puts.push([k.store, k.prefix + ":" + keys[i], x]);
    });
    const now = new Set(keys);
    for (const key of before.keys())
      if (!now.has(key)) plan.deletes.push([k.store, k.prefix + ":" + key]);
    const oldKeys = (a || []).map(name);
    if (b === undefined) {
      if (a !== undefined || !prev) plan.metaDeletes.push("order:" + k.field);
    } else if (
      !prev ||
      a === undefined ||
      JSON.stringify(keys) !== JSON.stringify(oldKeys)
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
export const STALE =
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
        if (!has.result) blobStore.add(b, hash);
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

/**
 * Opens the library where it is. A library that never left the old storage stays there and is saved there: this version
 * moves nothing, because a move that is cut off leaves two copies.
 */
export async function load(): Promise<Workspace | null> {
  const use = (stored: { w: Workspace; generation: number }) => {
    mode = "v2";
    generation = stored.generation;
    lastSaved = stored.w;
    return stored.w;
  };
  const stored = await readAll(await open());
  if (stored) {
    if (await twoCopies()) throw new Error(TWO_COPIES);
    return use(stored);
  }
  const old = await readV1();
  if (!old?.data) return null;
  if (old.moved) {
    // An earlier version may have finished a move since the first look. Otherwise the new storage was emptied after one;
    // never silently resurrect the closed copy.
    const now = await readAll(await open());
    return now ? use(now) : null;
  }
  mode = "v1";
  v1generation = old.generation;
  return old.data;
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
  if (readsOnly()) throw new Error(READS_ONLY);
  if (mode === "v1") return saveV1(w);
  if (!db)
    throw new Error("Storage is unavailable. Your draft stays in this tab.");
  const plan = diff(lastSaved, w);
  const blobs = await externalizePuts(plan);
  await putBlobs(blobs, 0); // Stored and read back before anything refers to them.
  await commit(plan, blobs);
  lastSaved = w;
}
// First run seeds a workspace. If another tab seeded first, its save wins and
// this tab adopts the stored workspace instead of showing an empty one (F33).
export async function loadOrSeed(seed: () => Workspace) {
  const stored = await load();
  if (stored) return stored;
  const state = seed();
  if (readsOnly()) return state;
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
async function storedBlob(hash: string) {
  const d = await open();
  const tx = d.transaction("blobs", "readonly");
  const r = await req(tx.objectStore("blobs").get(hash));
  return r as StoredBlob | undefined;
}
// The picture store only grows. Nothing here replaces or deletes a stored picture or PDF, right or wrong. When a
// record turns out damaged, a good copy is added beside it under one of these names and is used from there.
const COPIES = 6;
const beside = (hash: string) => Array.from({ length: COPIES }, (_, i) => `good:${hash}${i ? ":" + i : ""}`);
/** Where each file was found whole this session, so it isn't read and checked twice. */
const found = new Map<string, { key: string; size: number }>();
/** After a copy can't be stored, repairs only show for a minute. A full disk would fail every one of them. */
let resting = 0;
let unsaved: ((why: string) => void) | undefined;
/** Called when a repair shows but could not be stored. The old records stay as they were. */
export const onRepairUnsaved = (say: ((why: string) => void) | undefined) => { unsaved = say; };
let checking: Promise<unknown> = Promise.resolve();
/** A stored file, or nothing when no whole copy of it can be read. */
export async function getBlob(hash: string) {
  // One at a time: a screen of pictures saved the old way would otherwise read the same backup once for each.
  if (!found.has(hash)) {
    const next = checking.then(() => checkedBlob(hash));
    checking = next.catch(() => {});
    return next;
  }
  const { key, size } = found.get(hash)!, record = await storedBlob(key);
  return record && { ...record, size };
}
const read = (b: Blob | undefined) => b?.arrayBuffer().catch(() => undefined) ?? Promise.resolve(undefined);
async function checkedBlob(hash: string): Promise<StoredBlob | undefined> {
  if (await copyOf(hash)) return getBlob(hash);
  const main = await storedBlob(hash), bytes = await read(main?.blob);
  if (main && bytes && (await sha256(bytes)) === hash) {
    found.set(hash, { key: hash, size: bytes.byteLength });
    return { ...main, size: bytes.byteLength };
  }
  // Saved on a Mac by an earlier version: a whole backup sits where one file should be. It is this file's own record, or another's.
  let inside = bytes && await readZip(new Blob([bytes])).catch(() => undefined), own = inside && await fromZip(inside, hash).catch(() => undefined);
  if (!own && !nowhere.has(hash)) {
    inside = await backupWith(hash);
    own = inside && await fromZip(inside, hash).catch(() => undefined);
    if (!own) nowhere.add(hash);
  }
  if (!inside || !own) return main && bytes && bytes.byteLength === main.size ? main : undefined;
  const type = main?.type || (await mediaTypes(inside)).get(hash) || "";
  // A window that only reads shows the repaired file and stores nothing.
  if (Date.now() >= resting && !readsOnly())
    try {
      await copyOut(inside, hash, type);
    } catch (e) {
      resting = Date.now() + 60_000;
      unsaved?.((e as Error).message);
    }
  return { type, blob: new Blob([own], { type }), size: own.byteLength };
}
/** Looked for in every old backup this session, and not there. */
const nowhere = new Set<string>();
/** An old backup, sitting in some other file's record, that lists this file. Only the end of each is read, where a zip names its files. */
async function backupWith(hash: string): Promise<Zip | undefined> {
  const keys = await req((await open()).transaction("blobs", "readonly").objectStore("blobs").getAllKeys());
  for (const key of keys) {
    const { blob } = (await storedBlob(String(key))) ?? {};
    if (!blob || !startsLikeZip(await read(blob.slice(0, 4)))) continue;
    const end = new TextDecoder("latin1").decode(await read(blob.slice(-1_048_576)));
    // Without a zip's closing mark this wasn't the end, so the whole is read.
    if (end.includes("PK\x05\x06") && !end.includes("media/" + hash)) continue;
    const bytes = await read(blob), zip = bytes && await readZip(new Blob([bytes])).catch(() => undefined);
    if (zip && await fromZip(zip, hash).catch(() => undefined)) return zip;
  }
  return undefined;
}
const startsLikeZip = (head: ArrayBuffer | undefined) => head?.byteLength === 4 && new DataView(head).getUint32(0) === 0x504b0304;
/** Gives every file in an old backup a checked copy of its own, used or not. */
async function copyOut(inside: Zip, hash: string, type: string) {
  const types = await mediaTypes(inside), names: string[] = [];
  for (const name of inside.keys()) {
    const other = /^media\/([0-9a-f]{64})$/.exec(name)?.[1];
    if (other && other !== hash && !(await copyOf(other)) && !(await wholeMain(other))) names.push(other);
  }
  names.unshift(hash);
  await roomFor(names.reduce((n, h) => n + inside.get("media/" + h)!.blob.size, 0));
  for (const h of names) {
    const content = await fromZip(inside, h);
    if (content) await addCopy(h, content, types.get(h) ?? (h === hash ? type : ""));
  }
}
type Zip = Awaited<ReturnType<typeof readZip>>;
async function fromZip(zip: Zip, hash: string) {
  const content = await zip.get("media/" + hash)?.blob.arrayBuffer();
  return content && (await sha256(content)) === hash ? content : undefined;
}
async function mediaTypes(zip: Zip) {
  const list = await zip.get("manifest.json")?.blob.text().then((t) => JSON.parse(t).media).catch(() => undefined);
  return new Map<string, string>(Array.isArray(list) ? list.flatMap((m) => m && typeof m.hash === "string" && typeof m.type === "string" ? [[m.hash, m.type] as const] : []) : []);
}
/** Whether the record under this name really holds the file. */
async function wholeAt(key: string, hash: string) {
  const bytes = await read((await storedBlob(key))?.blob);
  if (!bytes || (await sha256(bytes)) !== hash) return false;
  found.set(hash, { key, size: bytes.byteLength });
  return true;
}
/** Whether a good copy was added beside the record. The names are filled in order. */
async function copyOf(hash: string) {
  if (found.has(hash)) return true;
  for (const key of beside(hash)) {
    if (!(await storedBlob(key))) return false;
    if (await wholeAt(key, hash)) return true;
  }
  return false;
}
/** Whether the file's own record holds it. One that starts like a zip counts as not: reading each would read the same backup again for every picture. */
async function wholeMain(hash: string) {
  const head = await read((await storedBlob(hash))?.blob.slice(0, 4));
  return !!head && !startsLikeZip(head) && wholeAt(hash, hash);
}
const holds = async (hash: string) => await copyOf(hash) || await wholeAt(hash, hash);
/** Adds a file under the first free name, reads it back and compares. Throws unless it is all there. */
async function addCopy(hash: string, content: ArrayBuffer, type: string) {
  for (const key of [hash, ...beside(hash)]) {
    const tx = (await open()).transaction("blobs", "readwrite"), blobs = tx.objectStore("blobs"), finished = done(tx);
    finished.catch(() => {});
    const taken = !!(await req(blobs.count(key)));
    if (!taken) blobs.add({ type, size: content.byteLength, blob: new Blob([content], { type }) }, key);
    await finished;
    // Taken: what is there may be damaged, or another window may have just stored this file.
    if (taken && key === hash ? await wholeMain(hash) : await wholeAt(key, hash)) return;
    if (!taken) break; // Stored, and not what was stored. Trying again now would likely do the same.
  }
  throw new Error("A file did not store completely. Try again.");
}
/** Space a repair or a restore leaves alone, so that the Mac and Lumen's own saves keep working. */
const SPARE = 500 * 1024 * 1024;
/** Throws, before anything is written, when files of this size might not fit. */
async function roomFor(bytes: number, spare = SPARE) {
  if (!bytes) return;
  const ask = typeof window === "undefined" ? undefined : window.lumenDesktop?.freeSpace, mb = (n: number) => Math.max(1, Math.round(n / 1048576));
  const free = await ask?.().catch(() => undefined);
  if (typeof free === "number") {
    if (free < bytes + spare)
      throw new Error(`There is not enough disk space. This needs ${mb(bytes)} MB${spare ? " and leaves 500 MB spare" : ""}, and the disk has ${mb(free)} MB free. Nothing was stored.`);
    return;
  }
  const e = await globalThis.navigator?.storage?.estimate?.().catch(() => undefined);
  if (e?.quota !== undefined && e.usage !== undefined && e.quota - e.usage < bytes)
    throw new Error(`This browser has too little space for Lumen. This needs ${mb(bytes)} MB, and ${mb(e.quota - e.usage)} MB is left. Nothing was stored.`);
}
// Content-addressed, so storing ahead of the record that refers to it is safe.
// WebKit saves the file a slice was cut from, not the slice, and hands all of it back after a restart. So each
// one is stored from its own bytes, one at a time to keep a large restore out of memory.
export async function putBlobs(blobs: Map<string, StoredBlob>, spare = SPARE) {
  if (readsOnly() && blobs.size) throw new Error(READS_ONLY);
  const missing: [string, StoredBlob][] = [];
  for (const [hash, b] of blobs) if (!(await holds(hash))) missing.push([hash, b]);
  await roomFor(missing.reduce((n, [, b]) => n + b.blob.size, 0), spare);
  for (const [hash, b] of missing) await addCopy(hash, await b.blob.arrayBuffer(), b.type);
}
export async function listBlobs() {
  const d = await open();
  const tx = d.transaction("blobs", "readonly"),
    s = tx.objectStore("blobs");
  const [keys, values] = await Promise.all([
    req(s.getAllKeys()),
    req(s.getAll()),
  ]);
  const files = new Map<string, { hash: string; size: number; type: string }>();
  // A file and the copies beside it are listed once, with the space they take together.
  keys.forEach((k, i) => {
    const hash = String(k).replace(/^good:([^:]*).*$/, "$1"), { size = 0, type } = values[i] as StoredBlob, seen = files.get(hash);
    files.set(hash, { hash, size: (seen?.size ?? 0) + size, type: seen?.type || type });
  });
  return [...files.values()];
}
export const storageMode = () => mode;
/** Whether no other window has saved since this one last loaded or saved. When that can't be read, the answer is no. */
export async function isLatest() {
  if (mode === "v1") return true;
  try {
    return ((await req((await open()).transaction("meta", "readonly").objectStore("meta").get("generation"))) ?? 0) === generation;
  } catch {
    return false;
  }
}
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
  await putBlobs(new Map([[ref.slice(11), stored]]), 0);
  return ref;
}

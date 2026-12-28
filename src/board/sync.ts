// Keeps boards in step with your other computers through a folder a service such as iCloud Drive already copies.
// Each device writes only its own file for a board and reads the others', so no file ever has two writers.
// Every file also says which edits its device had seen. That is how two edits made apart are told from one made after the other.
import { isRef, refHash, sha256, type StoredBlob } from "../media";
import { changeCards, mergeBoards, noticeStamps, same, validBoard, type Board, type Card } from "./model";
import { freePlace } from "./place";
import { nameOf } from "./questions";

export interface Copy { board: string; device: string; size: number; modified: number }
/** The desktop shell's side. It knows where the folder is; the page only ever names a board, a device or a picture. */
export interface SharedFolder {
  get: () => Promise<string | null>;
  choose: () => Promise<string | null>;
  clear: () => Promise<void>;
  list: () => Promise<Copy[]>;
  read: (board: string, device: string) => Promise<ArrayBuffer>;
  write: (board: string, device: string, bytes: Uint8Array) => Promise<void>;
  picture: (name: string) => Promise<ArrayBuffer>;
  putPicture: (name: string, bytes: ArrayBuffer) => Promise<void>;
}
/** The newest edit seen from each device. */
export type Seen = Record<string, string>;
export interface Arrived { board: Board; seen: Seen }

const deviceOf = (stamp: string) => stamp.slice(19);
const latest = (into: Seen, stamp: string) => { const d = deviceOf(stamp); if (stamp > (into[d] ?? "")) into[d] = stamp; };
export function seenIn(board: Board, before: Seen = {}): Seen {
  const seen = { ...before };
  for (const at of [board.at, ...board.cards.map((c) => c.at)]) for (const s of Object.values(at)) latest(seen, s);
  return seen;
}
const bothSeen = (a: Seen, b: Seen) => { const next = { ...a }; for (const s of Object.values(b)) latest(next, s); return next; };

/** Joins a board from another device with this one. When both wrote in the same note or draft apart from each other, both texts stay. */
export function join(mine: Arrived, theirs: Arrived, device: string): Arrived {
  const a = seenIn(mine.board, mine.seen), b = seenIn(theirs.board, theirs.seen), others = new Map(theirs.board.cards.map((c) => [c.id, c]));
  let board = mergeBoards(mine.board, theirs.board);
  for (const c of mine.board.cards) {
    const o = others.get(c.id);
    if (!o || (c.kind !== "draft" && c.kind !== "note") || c.gone || o.gone || same(c.text, o.text)) continue;
    const [lost, winner] = (o.at.text ?? "") > (c.at.text ?? "") ? [c, b] : [o, a], when = lost.at.text;
    if (!when || !lost.text?.trim() || (winner[deviceOf(when)] ?? "") >= when) continue;
    // Both devices give the rescued text the same name, so it is there once.
    const id = `${c.id}~${nameOf(when)}`;
    if (board.cards.some((x) => x.id === id)) continue;
    const taken = board.cards.filter((x) => !x.gone).map((x) => ({ ...x.place, h: x.place.h || 260 })), home = lost.place;
    const place = { ...freePlace(taken, { x: home.x + home.w + 60, y: home.y, w: home.w, h: 260 }), h: 0 };
    board = changeCards(board, [{ id, kind: c.kind, set: { place, by: "you", title: `${lost.title || (c.kind === "draft" ? "Draft" : "Note")} (written on the other computer)`.slice(0, 1000), text: lost.text, from: [{ card: c.id }], ...(lost.draft ? { draft: lost.draft } : {}) } }], device);
  }
  return { board, seen: bothSeen(a, b) };
}

// ---- The file ----
const pictures = (board: Board) => [...new Set(board.cards.flatMap((c: Card) => (c.picture ? [c.picture.src] : [])))];
const inOrder = (board: Board): Board => ({ ...board, cards: [...board.cards].sort((x, y) => (x.id < y.id ? -1 : 1)) });
const STAMP = /^\d{13}-[0-9a-z]{4}-[0-9a-z]{4,16}$/;
interface File_ { lumen: "board"; version: 1; board: Board; seen: Seen; pictures: Record<string, string> }
export function readFile(text: string, id: string): File_ {
  const v = JSON.parse(text) as File_;
  if (v?.lumen !== "board" || v.version !== 1 || v.board?.id !== id || !validBoard(v.board, isRef)) throw new Error("This copy was made by a newer Lumen, or it is damaged.");
  const ok = (o: unknown): o is Record<string, string> => !!o && typeof o === "object" && Object.values(o).every((x) => typeof x === "string");
  if (!ok(v.seen) || !Object.entries(v.seen).every(([d, s]) => STAMP.test(s) && deviceOf(s) === d) || !ok(v.pictures) || !Object.values(v.pictures).every((t) => /^image\/[a-z0-9.+-]+$/.test(t))) throw new Error("This copy is damaged.");
  return v;
}

export interface Store {
  boards: () => Board[];
  seen: (board: string) => Seen;
  keepSeen: (board: string, seen: Seen) => void;
  /** Puts what arrived into the library and returns the boards as they are after that. */
  take: (arrived: Arrived[]) => Board[];
  picture: (name: string) => Promise<StoredBlob | undefined>;
  putPictures: (all: Map<string, StoredBlob>) => Promise<void>;
}
export interface Pass { devices: number; took: number; wrote: number; problem?: string }

export class FolderSync {
  private known = new Map<string, string>();
  private wrote = new Map<string, string>();
  private sent = new Set<string>();
  constructor(private folder: SharedFolder, private device: string, private store: Store) {}

  async pass(): Promise<Pass> {
    const copies = await this.folder.list(), arrived: Arrived[] = [], marks: [string, string][] = [];
    let problem: string | undefined;
    for (const c of copies) {
      const key = c.board + "/" + c.device, mark = c.size + ":" + c.modified;
      // Our own file is read once, in case this library was put back from an older backup.
      if (this.known.get(key) === mark || (c.device === this.device && this.wrote.has(c.board))) continue;
      try {
        const file = readFile(new TextDecoder().decode(await this.folder.read(c.board, c.device)), c.board);
        await this.fetchPictures(file);
        arrived.push({ board: file.board, seen: file.seen });
        marks.push([key, mark]);
      } catch (e) { problem = `A board from another computer could not be read yet. ${(e as Error)?.message ?? e}`; }
    }
    for (const a of arrived) noticeStamps(a.board);
    const boards = arrived.length ? this.store.take(arrived) : this.store.boards();
    for (const [key, mark] of marks) this.known.set(key, mark);
    let wrote = 0;
    for (const board of boards) {
      const inFolder = copies.some((c) => c.board === board.id);
      // A picture that isn't in the library's own store yet waits for the next save.
      if ((board.gone && !inFolder) || !/^[a-z0-9-]{1,80}$/.test(board.id) || !pictures(board).every(isRef)) continue;
      const seen = seenIn(board, this.store.seen(board.id)), types: Record<string, string> = {}, body = JSON.stringify(inOrder(board));
      if (this.wrote.get(board.id) === body) continue;
      try {
        for (const src of pictures(board)) {
          const name = refHash(src), kept = await this.store.picture(name);
          if (!kept) throw new Error("A picture on it is missing here.");
          types[name] = kept.type;
          if (this.sent.has(name)) continue;
          await this.folder.putPicture(name, await kept.blob.arrayBuffer());
          this.sent.add(name);
        }
        const file: File_ = { lumen: "board", version: 1, board: inOrder(board), seen, pictures: types };
        await this.folder.write(board.id, this.device, new TextEncoder().encode(JSON.stringify(file)));
        this.store.keepSeen(board.id, seen);
        this.wrote.set(board.id, body);
        wrote++;
      } catch (e) { problem = `“${board.title}” could not be shared. ${(e as Error)?.message ?? e}`; }
    }
    return { devices: new Set(copies.map((c) => c.device).filter((d) => d !== this.device)).size, took: arrived.length, wrote, ...(problem ? { problem } : {}) };
  }

  /** A board is taken only once all of its pictures have arrived too. */
  private async fetchPictures(file: File_) {
    const found = new Map<string, StoredBlob>();
    for (const src of pictures(file.board)) {
      const name = refHash(src);
      if (await this.store.picture(name)) continue;
      let bytes: ArrayBuffer;
      try { bytes = await this.folder.picture(name); } catch { throw new Error("A picture on it hasn't arrived yet."); }
      if ((await sha256(bytes)) !== name) throw new Error("A picture on it arrived incomplete.");
      const type = file.pictures[name] ?? "image/png";
      found.set(name, { blob: new Blob([bytes], { type }), type, size: bytes.byteLength });
    }
    if (found.size) await this.store.putPictures(found);
  }
}

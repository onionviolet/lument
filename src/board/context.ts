import { createContext, useContext } from "react";
import type { Workspace } from "../model";
import type { Helper, Verb } from "./agents";
import type { Board, Card, CardChange, From, Place, WordData } from "./model";

/** Something the learner pointed at: a card, or exact words in it. */
export interface Point { card: string; quote?: string; before?: string; after?: string }
/** A helper at work. Its place on the board is held while it writes. */
export interface Waiting { id: string; place: Place; from: From[]; helper: Helper; verb: Verb; said: string; soFar: string; error?: string; points: Point[] }
export interface Round { id: string; cards: string[]; at: number; right: number; missed: number; answered: boolean; runId?: string }

export interface Actions {
  change(says: string, changes: CardChange[] | ((b: Board) => Board), join?: string): void;
  answer(card: Card, response: string[]): boolean;
  reveal(card: Card): void;
  keep(card: Card): void;
  remove(ids: string[]): void;
  send(verb: Verb, said: string, points: Point[], helpers?: Helper[]): void;
  retry(id: string): void;
  dismiss(id: string): void;
  point(points: Point[]): void;
  edit(id: string | null): void;
  /** Done writing in a note. An empty one goes away. */
  leaveNote(id: string, text: string): void;
  addWord(word: WordData, from?: From): void;
  addReading(text: string, title: string, near?: Card): void;
  newVersion(card: Card): void;
  readPicture(card: Card): void;
  /** A printed page has its words now, so marks on them can be drawn. */
  drew(): void;
  next(): void;
}
/** Things a card shows that change often. Kept apart from the actions, so a long reading is not drawn again for them. */
export interface Live { w: Workspace; board: Board; editing: string | null; round: Round | null; canAsk: boolean; helpers: Helper[]; reading: ReadonlySet<string>; canReadPictures: boolean }

export const ActionsContext = createContext<Actions>(null!);
export const LiveContext = createContext<Live>(null!);
export const useActions = () => useContext(ActionsContext);
export const useLive = () => useContext(LiveContext);

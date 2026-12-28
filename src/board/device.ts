// What belongs to this device alone: its name in time stamps, where each board was last looked at, the helpers picked.
import type { Helper } from "./agents";
import type { WordData } from "./model";
const read = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* kept for this visit only */ } };

let name = "";
export function deviceId(): string {
  if (name) return name;
  const saved = read<unknown>("lumen.board.device", "");
  if (typeof saved === "string" && /^[0-9a-z]{8}$/.test(saved)) return (name = saved);
  name = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => "0123456789abcdefghijklmnopqrstuvwxyz"[n % 36]).join("");
  write("lumen.board.device", name);
  return name;
}
export interface View { x: number; y: number; zoom: number }
export const lastView = (board: string) => { const v = read<View | null>("lumen.board.view." + board, null); return v && [v.x, v.y, v.zoom].every(Number.isFinite) && v.zoom > 0 ? v : undefined; };
export const keepView = (board: string, view: View) => write("lumen.board.view." + board, view);
/** Which readings show their printed pages here instead of their text. */
export const pageView = (card: string) => read<string[]>("lumen.board.pages", []).includes(card);
export const keepPageView = (card: string, on: boolean) => write("lumen.board.pages", [...read<string[]>("lumen.board.pages", []).filter((c) => c !== card), ...(on ? [card] : [])].slice(-500));
export const lastBoard = () => read<string>("lumen.board.last", "");
export const keepLastBoard = (id: string) => write("lumen.board.last", id);
export const pickedHelpers = () => read<Helper[]>("lumen.board.helpers", []);
export const keepPicked = (h: Helper[]) => write("lumen.board.helpers", h);
export const lookedUp = (board: string) => read<WordData[]>("lumen.board.looked." + board, []);
export const keepLookedUp = (board: string, words: WordData[]) => write("lumen.board.looked." + board, words.slice(-200));
/** The newest edit seen from each device, per board. Losing it only means a text may be kept twice. */
export const seenOn = (board: string) => read<Record<string, string>>("lumen.board.seen." + board, {});
export const keepSeen = (board: string, seen: Record<string, string>) => write("lumen.board.seen." + board, seen);

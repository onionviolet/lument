// Your boards on Today. Each tile is a small map of the board as it lies, with what waits on it.
import { useState } from "react";
import { Plus } from "lucide-react";
import type { Workspace } from "../model";
import { lastBoard } from "./device";
import { pathOf } from "./strokes";
import { withInk, type Board, type Card } from "./model";
import { around, roughly } from "./place";
import { round } from "./questions";

const MOST = 4;
const changed = (b: Board) => Math.max(...[b.at, ...b.cards.map((c) => c.at)].flatMap((at) => Object.values(at)).map((s) => Number(s.slice(0, 13))), 0);
/** The one last opened comes first, then the ones changed last. */
export function boardsInOrder(w: Workspace, last = lastBoard()): Board[] {
  const when = new Map((w.boards ?? []).filter((b) => !b.gone).map((b) => [b, changed(b)]));
  return [...when.keys()].sort((a, b) => Number(b.id === last) - Number(a.id === last) || when.get(b)! - when.get(a)!);
}
function SmallMap({ cards, ink }: { cards: Card[]; ink: ReadonlyMap<string, Card[]> }) {
  const spots = cards.map((c) => ({ id: c.id, kind: c.kind, p: roughly(c) })), all = around(spots.map((s) => s.p));
  if (!all) return <svg aria-hidden viewBox="0 0 300 150" />;
  // A board that is nearly empty isn't blown up to fill the tile.
  const w = Math.max(all.w, 900), h = Math.max(all.h, w / 2), pad = w * 0.04;
  return <svg aria-hidden viewBox={`${all.x - (w - all.w) / 2 - pad} ${all.y - pad} ${w + pad * 2} ${h + pad * 2}`} preserveAspectRatio="xMidYMin slice">
    {spots.map(({ id, kind, p }) => <rect key={id} data-kind={kind} x={p.x} y={p.y} width={p.w} height={p.h} rx={10} />)}
    {cards.flatMap((c) => (ink.get(c.id) ?? []).map((s) => <path key={s.id} d={pathOf(s.ink!.points)} transform={`translate(${c.place.x + s.place.x} ${c.place.y + s.place.y})`} />))}
  </svg>;
}
/** `whole` is the page for boards itself: every board, and no heading of its own. */
export function BoardTiles({ w, enabled, open, whole = false }: { w: Workspace; enabled: boolean; open: (where?: string) => void; whole?: boolean }) {
  const boards = boardsInOrder(w), [all, setAll] = useState(whole);
  if (whole && !boards.length) return null;
  return <section className="today-boards" aria-label={whole ? "Your boards" : undefined} aria-labelledby={whole ? undefined : "today-boards"}>
    {!whole && <header><h2 id="today-boards">Boards</h2><button className="quiet small" disabled={!enabled} onClick={() => open("new")}><Plus size={14} aria-hidden /> New board</button></header>}
    {boards.length ? <ul role="list">{boards.slice(0, all ? undefined : MOST).map((b) => {
      const { cards, ink } = withInk(b), due = round(w, b).length, n = cards.length;
      return <li key={b.id}><button className="board-tile" disabled={!enabled} onClick={() => open(b.id)}>
        <SmallMap cards={cards} ink={ink} /><span>{b.title}</span><small>{due ? `${due} to go over` : `${n} ${n === 1 ? "card" : "cards"}`}</small></button></li>;
    })}</ul> : <p className="muted">A board holds something you read and what you think about it, side by side.</p>}
    {!whole && boards.length > MOST && <button className="quiet small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${boards.length - MOST} more`}</button>}
  </section>;
}

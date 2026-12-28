// The one place to act on what you pointed at. It sits beside the words, and typing starts it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useViewport } from "@xyflow/react";
import { X } from "lucide-react";
import { allowed, HELPERS, nameOfHelper, request, VERBS, type Helper, type Pointed, type Verb } from "./agents";
import { useActions, useLive, type Point } from "./context";
import type { Card } from "./model";

export interface ComposerProps {
  points: Point[]; cards: Card[]; at: { x: number; y: number; h: number; /** A whole card, and how much of it has to stay in view. */ least?: number };
  pointed: (points: Point[]) => Pointed[];
  chosen: Helper[]; choose: (helpers: Helper[]) => void;
  /** Hide the words and ask for them later. Missing when the selection can't be hidden. */
  hide?: () => void; word?: () => void; note: (text: string) => void;
  aiOff: "app" | "board" | "none" | undefined; setUp: () => void;
  onText: (typed: boolean) => void;
}
export function Composer({ points, cards, at, pointed, chosen, choose, hide, word, note, aiOff, setUp, onText }: ComposerProps) {
  const actions = useActions(), { board, helpers } = useLive(), view = useViewport();
  const [text, setText] = useState(""), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const kinds = points.map((p) => cards.find((c) => c.id === p.card)?.kind), said = text.trim(), quoted = points.some((p) => p.quote), draft = kinds.length === 1 && kinds[0] === "draft";
  useEffect(() => onText(!!said), [!!said]);
  useLayoutEffect(() => { const el = field.current; if (el) { el.style.height = "0"; el.style.height = Math.min(180, el.scrollHeight) + "px"; } }, [text]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // The board starts beside the panel and under the bars, and this box is placed in the window.
    const edge = document.querySelector(".bd-canvas")!.getBoundingClientRect();
    const { width, height } = el.getBoundingClientRect(), x = edge.left + at.x * view.zoom + view.x, top = edge.top + at.y * view.zoom + view.y, bottom = top + at.h * view.zoom, below = bottom + 10;
    el.style.left = Math.max(edge.left + 12, Math.min(innerWidth - width - 12, x)) + "px";
    // Below the words, or above them when there is no room. Over a card's lower part, as low as it goes, when it can't be below the card.
    const lowest = innerHeight - height - 76, y = at.least === undefined ? below : Math.min(below, lowest), fits = y <= lowest && y >= top + (at.least ?? at.h) * view.zoom;
    el.style.top = Math.max(edge.top + 8, Math.min(lowest, !fits && top - height - 10 > edge.top + 8 ? top - height - 10 : y)) + "px";
  });
  const can = (verb: Verb) => !aiOff && allowed(verb, board.ai);
  const mine = kinds.length === 1 && kinds[0] === "note";
  const verbs: Verb[] = said ? (["ask", "check"] as Verb[]) : draft ? (quoted ? ["hint"] : ["comment"]) : mine ? ["check"] : quoted ? ["hint", "explain", "test"] : ["test", "explain"];
  const usable = verbs.filter(can);
  const first: Verb | "note" | undefined = said ? (usable.length ? usable[0] : "note") : undefined;
  const go = (verb: Verb) => { actions.send(verb, said, points, chosen); setText(""); };
  const keep = () => { note(said); setText(""); };
  const shownVerb = usable[0] ?? "ask", sent = open && !aiOff ? request(shownVerb, pointed(points), said, board.ai) : null;
  return <div ref={box} className="bd-composer" role="dialog" aria-label="What to do with this" onPointerDown={(e) => e.stopPropagation()}>
    {(points.length > 1 || !points[0].quote) && <div className="bd-chips">{points.map((p, i) => <span key={i} className="bd-chip"><span lang={/\p{Script=Han}/u.test(p.quote ?? "") ? "zh" : undefined}>{p.quote ? `“${p.quote.length > 40 ? p.quote.slice(0, 38) + "…" : p.quote}”` : chipFor(cards.find((c) => c.id === p.card))}</span>
      <button aria-label="Leave this out" onClick={() => actions.point(points.filter((_, k) => k !== i))}><X size={12} aria-hidden /></button></span>)}</div>}
    <textarea ref={field} rows={1} value={text} aria-label="Say what you want" placeholder={aiOff ? "Write a note about it" : board.ai === "feedback" ? "Say what you think" : "Say what you want, or what you think"} onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.stopPropagation(); if (text) setText(""); else actions.point([]); }
        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !said) return;
        e.preventDefault();
        if (e.metaKey || e.ctrlKey || first === "note" || !first) keep(); else go(first);
      }} />
    <div className="bd-row">
      {!said && hide && <button className="bd-small" onClick={hide} data-tip="Hides these words in their sentence and asks you for them later">Hide it</button>}
      {!said && word && <button className="bd-small" onClick={word}>Word card</button>}
      {usable.map((v) => <button key={v} className={"bd-small" + (first === v ? " bd-go" : "")} onClick={() => go(v)}>{VERBS[v].label}{first === v && <kbd>↵</kbd>}</button>)}
      {said && <button className={"bd-small" + (first === "note" ? " bd-go" : "")} onClick={keep}>Keep as note <kbd>{first === "note" ? "↵" : "⌘↵"}</kbd></button>}
      {!said && !hide && !word && !usable.length && <span className="bd-quiet">Type to keep a note here</span>}
    </div>
    {aiOff === "app" || aiOff === "none" ? <button className="bd-link" onClick={setUp}>{aiOff === "app" ? "AI is off" : "No AI app found"}</button> : aiOff === "board" ? null : <div className="bd-row bd-asking">
      {helpers.length > 1 ? HELPERS.filter((h) => helpers.includes(h)).map((h) => <button key={h} className="bd-helper" aria-pressed={chosen.includes(h)} data-tip="Pick more than one to see their answers side by side"
        onClick={() => { const next = chosen.includes(h) ? chosen.filter((x) => x !== h) : [...chosen, h]; if (next.length) choose(next); }}>{nameOfHelper[h]}</button>) : <span className="bd-quiet">{chosen.map((h) => nameOfHelper[h]).join()}</span>}
      <span className="bd-push" /><button className="bd-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "What gets sent"}</button>
    </div>}
    {sent && <div className="bd-sent"><p>This goes to {chosen.map((h) => nameOfHelper[h]).join(" and ")}, through the app you signed in to:</p><pre>{sent.words}</pre><p>With Lumen's instructions for “{VERBS[shownVerb].label}”:</p><pre>{sent.rules}</pre></div>}
  </div>;
}
const chipFor = (card?: Card) => !card ? "Gone" : card.title || { reading: "This reading", note: "This note", question: "This question", word: card.word?.text ?? "Word", picture: "This picture", draft: "This draft", answer: "This answer", label: "This heading", sketch: "This sketch", ink: "This line" }[card.kind];

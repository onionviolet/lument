// One small card for the Chinese word under the pointer, anywhere on the board: a reading, an answer or a picture.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Plus, Star, Volume2 } from "lucide-react";
import { useOnViewportChange } from "@xyflow/react";
import type { ChineseDictionary } from "../chinese-dictionary";
import { speakChinese, toggleUnsure, useUnsureWords } from "../reader-marks";
import { findLike, quoteAt } from "./anchor";
import { useActions } from "./context";
import { characterAt, drawn, mark, rangeAt } from "./dom";
import type { Card, From, WordData } from "./model";
import { textOnScreen } from "./Threads";
import { asWord, notesIn, shortMeaning, wordAt, type FoundWord } from "./words";

interface Seen { word: FoundWord; box: { left: number; top: number; right: number; bottom: number }; from?: From; range?: Range; key: string }
const typing = () => { const el = document.activeElement as HTMLElement | null; return !!el?.closest("input, textarea, select, [contenteditable]"); };

export function WordHover({ area, cards, dictionary, onLooked, taken, quiet }: { area: RefObject<HTMLElement | null>; cards: Card[]; dictionary?: ChineseDictionary; onLooked: (word: WordData) => void; taken: ReadonlySet<string>; quiet: boolean }) {
  const actions = useActions(), unsure = useUnsureWords();
  const [seen, setSeen] = useState<Seen | null>(null), [pinned, setPinned] = useState(false), [recalled, setRecalled] = useState("");
  const box = useRef<HTMLDivElement>(null), latest = useRef({ seen, pinned, cards, dictionary, quiet, recalled, unsure });
  latest.current = { seen, pinned, cards, dictionary, quiet, recalled, unsure };
  const close = () => { setSeen(null); setPinned(false); setRecalled(""); };
  useOnViewportChange({ onStart: () => { if (latest.current.seen) close(); } });
  useEffect(() => { if (quiet) close(); }, [quiet]);

  function find(x: number, y: number, target: Element): Seen | undefined {
    const { cards, dictionary } = latest.current, frame = target.closest<HTMLElement>("[data-card-picture]");
    if (frame) {
      const card = cards.find((c) => c.id === frame.dataset.cardPicture), r = frame.getBoundingClientRect(), px = (x - r.left) / r.width, py = (y - r.top) / r.height;
      for (const line of card?.picture?.lines ?? []) {
        const i = line.marks.findIndex(({ box: [l, t, w, h] }) => px >= l && px <= l + w && py >= t && py <= t + h);
        if (i < 0) continue;
        let at = 0;
        const starts = line.marks.map((m) => { const s = line.text.indexOf(m.text, at); if (s >= 0) at = s + m.text.length; return s; });
        const word = wordAt(line.text, starts[i], dictionary);
        if (!word) return undefined;
        const boxes = line.marks.filter((_, k) => starts[k] >= word.start && starts[k] < word.end).map((m) => m.box);
        const l = Math.min(...boxes.map((b) => b[0])), t = Math.min(...boxes.map((b) => b[1])), rr = Math.max(...boxes.map((b) => b[0] + b[2])), b = Math.max(...boxes.map((b) => b[1] + b[3]));
        return { word, key: `${card!.id} ${line.text} ${word.start}`, from: { card: card!.id }, box: { left: r.left + l * r.width, top: r.top + t * r.height, right: r.left + rr * r.width, bottom: r.top + b * r.height } };
      }
      return undefined;
    }
    const page = target.closest<HTMLElement>(".bd-page"), el = page ?? target.closest<HTMLElement>("[data-card-text]"), at = el && characterAt(x, y);
    if (!el || !at || !el.contains(at.node) || !/[\p{Script=Han}\u2e80-\u2fdf]/u.test(at.node.data[at.offset] ?? "")) return undefined;
    const d = drawn(el), piece = d.pieces.find((p) => p.node === at.node);
    if (!piece) return undefined;
    if (page) {
      // On a printed page a sentence is cut into lines, so the word is looked up in the reading's own text.
      const id = page.closest<HTMLElement>("[data-card-pages]")!.dataset.cardPages!, own = textOnScreen(id), text = own ? drawn(own).text : "", i = piece.start + at.offset;
      const spot = findLike(text, quoteAt(d.text, i, i + 1)), word = spot && wordAt(text, spot.start, dictionary);
      if (!word) return undefined;
      const from = i - (spot.start - word.start), whole = findLike(d.text.slice(from, from + word.text.length), { quote: word.text }), range = whole ? rangeAt(d, from, from + word.text.length) : rangeAt(d, i, i + 1), r = range?.getClientRects()[0];
      return r && { word, range, key: `${id} ${word.start}`, from: { card: id, ...quoteAt(text, word.start, word.end) }, box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
    }
    const id = el.dataset.cardText!, word = wordAt(d.text, piece.start + at.offset, dictionary, notesIn(cards.find((c) => c.id === id)?.text ?? ""));
    const range = word && rangeAt(d, word.start, word.end), r = range?.getClientRects()[0];
    if (!word || !r) return undefined;
    return { word, range, key: `${id} ${word.start}`, from: { card: id, ...quoteAt(d.text, word.start, word.end) }, box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
  }
  useEffect(() => {
    const root = area.current;
    if (!root) return;
    let frame = 0, leave: ReturnType<typeof setTimeout> | undefined, down = false;
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || down || latest.current.pinned || latest.current.quiet) return;
      cancelAnimationFrame(frame);
      const { clientX: x, clientY: y } = e, target = e.target as Element;
      frame = requestAnimationFrame(() => {
        if (box.current?.contains(target)) return clearTimeout(leave);
        const next = find(x, y, target);
        if (next) { clearTimeout(leave); leave = undefined; if (next.key !== latest.current.seen?.key) { setSeen(next); setRecalled(""); } }
        // A short wait lets the pointer cross to the card.
        else if (latest.current.seen && !leave) leave = setTimeout(() => { leave = undefined; if (!latest.current.pinned) close(); }, 220);
      });
    };
    const press = (e: PointerEvent) => { if (box.current?.contains(e.target as Node)) return; down = true; if (latest.current.pinned) close(); };
    const release = (e: PointerEvent) => {
      down = false;
      if (box.current?.contains(e.target as Node) || latest.current.quiet) return;
      // Dragging over words selects them. A plain click holds the word's card open.
      if (!getSelection()?.isCollapsed) return close();
      const next = root.contains(e.target as Node) ? find(e.clientX, e.clientY, e.target as Element) : undefined;
      if (next && (e.target as Element).closest("[data-card-text], [data-card-pages], [data-card-picture]") && !typing()) { setSeen(next); setPinned(true); }
    };
    const key = (e: KeyboardEvent) => {
      const { seen, unsure, recalled } = latest.current;
      if (!seen || e.metaKey || e.ctrlKey || e.altKey || typing()) return;
      const k = e.key.toLowerCase(), hidden = unsure.has(seen.word.text) && recalled !== seen.word.text;
      if (k === " " && hidden) setRecalled(seen.word.text);
      else if (k === "s") { toggleUnsure(seen.word.text); setRecalled(seen.word.text); }
      else if (k === "l") speakChinese(seen.word.text);
      else if (k === "b") add();
      else if (k === "escape") close();
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    root.addEventListener("pointermove", move); window.addEventListener("pointerdown", press, true); window.addEventListener("pointerup", release); window.addEventListener("keydown", key, true);
    return () => { cancelAnimationFrame(frame); clearTimeout(leave); root.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", press, true); window.removeEventListener("pointerup", release); window.removeEventListener("keydown", key, true); };
  }, []);
  const add = () => { const s = latest.current.seen; if (s) { actions.addWord(asWord(s.word), s.from); close(); } };
  // Staying on a word for a moment counts as looking it up. Passing over it doesn't.
  useEffect(() => { if (!seen) return; const t = setTimeout(() => onLooked(asWord(seen.word)), 900); return () => clearTimeout(t); }, [seen?.key]);
  useLayoutEffect(() => {
    mark("bd-hover", seen?.range ? [seen.range] : []);
    const el = box.current;
    if (!seen || !el) return;
    const edge = document.querySelector(".bd-canvas")!.getBoundingClientRect(), { width, height } = el.getBoundingClientRect(), above = seen.box.top - height - 8;
    el.style.left = Math.max(edge.left + 8, Math.min(innerWidth - width - 8, seen.box.left - 12)) + "px";
    el.style.top = (above >= edge.top + 4 ? above : seen.box.bottom + 8) + "px";
  });
  if (!seen) return null;
  const { word } = seen, starred = unsure.has(word.text), hidden = starred && recalled !== word.text;
  return <div ref={box} className="bd-hover-card" data-pinned={pinned || undefined} role="dialog" aria-label={word.text}>
    <p className="bd-hover-word"><b lang="zh">{word.text}</b>{!hidden && <span>{word.reading}</span>}</p>
    {hidden ? <button className="bd-hover-recall" onClick={() => setRecalled(word.text)}>You starred this one. Say what it means, then press Space</button> : <>
      {word.senses.length ? <ul>{word.senses.slice(0, pinned ? 4 : 2).map((s, i) => <li key={i}>{shortMeaning(s.text, pinned ? 8 : 3)}{word.from === "dictionary" && s.reading.replace(/\s/g, "").toLowerCase() !== word.reading.replace(/\s/g, "").toLowerCase() && <i> {s.reading}</i>}</li>)}</ul> : <p>No entry for this word</p>}
      {word.parts.length > 1 && word.parts.some((p) => p.meaning) && <p className="bd-hover-parts" lang="zh">{word.parts.map((p, i) => <span key={i}><b>{p.text}</b> <span lang="en">{p.meaning}</span></span>)}</p>}
    </>}
    <div className="bd-hover-keys">
      <button aria-pressed={starred} onClick={() => toggleUnsure(word.text)}><Star size={13} aria-hidden fill={starred ? "currentColor" : "none"} /> {starred ? "Starred" : "Star"} <kbd>S</kbd></button>
      <button onClick={() => speakChinese(word.text)}><Volume2 size={13} aria-hidden /> Listen <kbd>L</kbd></button>
      {taken.has(word.text) ? <span>On the board</span> : <button onClick={add}><Plus size={13} aria-hidden /> Board <kbd>B</kbd></button>}
    </div>
  </div>;
}
